package main

// Talyvor Connect, part 1 (B40.6): an OAuth 2.1 authorization server so an outside assistant —
// Claude, ChatGPT, Le Chat, Cursor — can act for a signed-in person at https://app.talyvor.com/mcp.
//
// The person signs in through the existing OIDC session; this file adds only what the MCP
// authorization spec asks of the server side: RFC 8414 metadata, RFC 9728 protected-resource
// metadata, clients by Client ID Metadata Document (CIMD, preferred) or by RFC 7591 dynamic
// registration (the fallback), PKCE S256 only, the RFC 9207 iss parameter, short-lived access
// tokens with rotating refresh tokens, and RFC 7009 revocation. No client secret is issued or accepted:
// PKCE is the proof of possession, and a CIMD client whose document says so may also sign its token
// requests with its own key (private_key_jwt, RFC 7523: ChatGPT's preference, B52.2).
//
// A grant names the person (sub, email), the workspace and the client; B40.7's tools (mcp.go) read
// it through oauthGrantFrom.
//
// Clients, codes, grants and tokens are written through to Postgres when BFF_DATABASE_URL is set
// (B52.1, oauth_store.go), so a restart signs nobody out; consents and drafts stay in memory.

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	oauthAccessTTL  = time.Hour
	oauthRefreshTTL = 30 * 24 * time.Hour
	oauthCodeTTL    = 2 * time.Minute
	oauthConsentTTL = 10 * time.Minute
	// oauthGrantMaxAge is a connection's absolute lifetime: refreshing cannot extend it past this.
	oauthGrantMaxAge = 90 * 24 * time.Hour
	// A registered client nobody has consented to is forgotten after oauthUnusedClientTTL, so junk
	// registrations cannot hold the cap for long; consent keeps it for oauthClientTTL.
	oauthUnusedClientTTL = time.Hour
	oauthClientTTL       = 90 * 24 * time.Hour
	oauthCIMDTTL         = 10 * time.Minute
	// oauthCIMDTimeout keeps a slow metadata host inside Claude's 10-second limit on our answer.
	oauthCIMDTimeout = 5 * time.Second
	oauthMaxClients  = 10000
	oauthMaxBody     = 64 << 10
)

// oauthScopes are the things an assistant may ask for, in the words the consent screen shows.
var oauthScopes = []struct{ name, words string }{
	{"wallets:read", "See your wallets and bills"},
	{"invoices:draft", "Draft invoices and payees"},
	{"payments:prepare", "Prepare payments for you to approve"},
	{"payments:send", "Pay from your agents within the limits you set"},
	{"agents:write", "Create and pause your agents, lower their limits and ask you to raise them"},
}

func oauthScopeNames() []string {
	out := make([]string, len(oauthScopes))
	for i, s := range oauthScopes {
		out[i] = s.name
	}
	return out
}

type oauthClient struct {
	id           string
	name         string
	redirectURIs []string
	// authMethods are the token-endpoint auth methods its CIMD document allows, of none and private_key_jwt;
	// empty means none (every DCR client). jwksURI holds the keys a private_key_jwt assertion is checked against.
	authMethods []string
	jwksURI     string
	expires     time.Time
	// refetch is when a CIMD client's document is read again (memory only: a client loaded at boot is read at once).
	// The row outlives it, so the token endpoint has the last good copy when the document can't be fetched.
	refetch time.Time
}

func (c oauthClient) allows(method string) bool {
	if len(c.authMethods) == 0 {
		return method == "none"
	}
	return slices.Contains(c.authMethods, method)
}

func (c oauthClient) expiresAt() time.Time { return c.expires }

// oauthWho is the person and workspace a grant acts for, copied from their session at consent, with the session's
// Lens credential: the MCP tools (mcp.go) call Lens with it, re-minted by provisioning as a session's is (tenant.go).
type oauthWho struct {
	sub, email, workspaceID string
	lensToken               string
	lensTokenExp            time.Time
	synthetic               bool
	// signedInAt is the consenting session's sign-in time, which the grant's re-mints keep (B50.62). A grant read back
	// from the table has none (oauth_store.go stores none) and re-mints with its Created instead, never later than consent.
	signedInAt time.Time
}

type oauthConsent struct {
	client                            oauthClient
	redirectURI, state, challenge, sc string
	sub                               string // the session that saw the screen is the only one that may answer it
	expires                           time.Time
}

func (c oauthConsent) expiresAt() time.Time { return c.expires }

type oauthCode struct {
	clientID, clientName, redirectURI, challenge, scope string
	resource                                            string // the audience its tokens are bound to
	who                                                 oauthWho
	expires                                             time.Time
}

func (c oauthCode) expiresAt() time.Time { return c.expires }

// oauthGrant is one assistant connected for one person: every token it is given points at it, and
// revoking any of them deletes it.
type oauthGrant struct {
	ID         string
	ClientID   string
	ClientName string
	Scope      string
	Resource   string // the token's audience: /mcp answers only a grant issued for it
	Who        oauthWho
	Created    time.Time
	LastUsed   time.Time
	expires    time.Time
	endsAt     time.Time       // Created + oauthGrantMaxAge, whatever refreshes happen
	calls      []assistantCall // B17.357: the audit trail without a database, newest first, the latest connectedCallsShown
}

func (g oauthGrant) expiresAt() time.Time { return g.expires }

// oauthToken is an access or refresh token, kept by its SHA-256 only. A refresh token is marked used
// when it is rotated; presenting it again is replay, and revokes the grant.
type oauthToken struct {
	grantID string
	used    bool
	expires time.Time
}

func (t oauthToken) expiresAt() time.Time { return t.expires }

type oauthServer struct {
	clients  *ttlMap[oauthClient]
	consents *ttlMap[oauthConsent]
	codes    *ttlMap[oauthCode]
	grants   *ttlMap[oauthGrant]
	access   *ttlMap[oauthToken]
	refresh  *ttlMap[oauthToken]
	jtis     *ttlMap[oauthToken]     // client assertions already used, until they expire (RFC 7523 §3)
	drafts   *ttlMap[assistantDraft] // B40.35: payees and mandates an assistant left for the person to confirm (mcp_drafts.go)
	db       *oauthDB                // nil: memory only (oauth_store.go)
	hits     connectHits             // B52.3's rate limits (connect_limits.go)
	ceilings sync.Map                // B52.6: workspace id → connectCeiling (mcp_agents.go)
	// revocations is what Lens is told when a connection ends (B54.21, connect_revocations.go).
	revocations connectRevocations
}

func newOAuthServer() *oauthServer {
	return &oauthServer{clients: newTTLMap[oauthClient](), consents: newTTLMap[oauthConsent](),
		codes: newTTLMap[oauthCode](), grants: newTTLMap[oauthGrant](),
		access: newTTLMap[oauthToken](), refresh: newTTLMap[oauthToken](), jtis: newTTLMap[oauthToken](), drafts: newTTLMap[assistantDraft]()}
}

func tokenKey(tok string) string {
	sum := sha256.Sum256([]byte(tok))
	return hex.EncodeToString(sum[:])
}

// oauthOn answers 404 where there is nobody to sign in: disabled mode has no sessions to grant from.
func (a *app) oauthOn(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if a.cfg.authMode != authModeOIDC || a.auth == nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "sign-in for assistants needs BFF_AUTH_MODE=oidc"})
			return
		}
		next(w, r)
	}
}

// oauthMachinePath names the endpoints an assistant's server calls without a browser: they have no
// Origin to send, and each authenticates its caller itself (PKCE verifier, refresh token, bearer).
func oauthMachinePath(path string) bool {
	switch path {
	case "/oauth/register", "/oauth/token", "/oauth/revoke", "/mcp":
		return true
	}
	return false
}

func (a *app) mcpResource() string { return a.cfg.publicBaseURL + "/mcp" }

func (a *app) handleProtectedResourceMetadata(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"resource":                 a.mcpResource(),
		"authorization_servers":    []string{a.cfg.publicBaseURL},
		"scopes_supported":         oauthScopeNames(),
		"bearer_methods_supported": []string{"header"},
		"resource_name":            "Talyvor",
	})
}

func (a *app) handleAuthServerMetadata(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	base := a.cfg.publicBaseURL
	writeJSON(w, http.StatusOK, map[string]any{
		"issuer":                                           base,
		"authorization_endpoint":                           base + "/oauth/authorize",
		"token_endpoint":                                   base + "/oauth/token",
		"registration_endpoint":                            base + "/oauth/register",
		"revocation_endpoint":                              base + "/oauth/revoke",
		"scopes_supported":                                 oauthScopeNames(),
		"response_types_supported":                         []string{"code"},
		"grant_types_supported":                            []string{"authorization_code", "refresh_token"},
		"code_challenge_methods_supported":                 []string{"S256"},
		"token_endpoint_auth_methods_supported":            []string{"none", "private_key_jwt"},
		"token_endpoint_auth_signing_alg_values_supported": oauthAssertionAlgs,
		"revocation_endpoint_auth_methods_supported":       []string{"none"},
		"authorization_response_iss_parameter_supported":   true,
		"client_id_metadata_document_supported":            true,
	})
}

// validRedirectURI accepts https anywhere, http only on loopback (Claude Code, Cursor's local
// callback), and an app's own scheme (cursor://…); never a scheme a browser would run or read.
func validRedirectURI(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Fragment != "" || u.User != nil || len(raw) > 2000 {
		return false
	}
	switch strings.ToLower(u.Scheme) {
	case "https":
		return u.Host != ""
	case "http":
		return isLoopbackHost(u.Hostname())
	case "", "javascript", "data", "file", "vbscript", "blob", "about", "ftp", "ws", "wss":
		return false
	}
	return true
}

// defaultRedirectOrigins are the assistants open registration serves until BFF_CONNECT_REDIRECT_ORIGINS
// names others: Claude's and ChatGPT's callbacks.
const defaultRedirectOrigins = "https://claude.ai,https://chatgpt.com"

func redirectOrigins() string {
	if list := os.Getenv("BFF_CONNECT_REDIRECT_ORIGINS"); strings.TrimSpace(list) != "" {
		return list
	}
	return defaultRedirectOrigins
}

// redirectAllowListed is B54.11's check at registration: loopback, or a scheme://host on the list. Anyone can
// register, so a client returning anywhere else must be added to the list first.
func redirectAllowListed(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	if strings.EqualFold(u.Scheme, "http") && isLoopbackHost(u.Hostname()) {
		return true
	}
	origin := strings.ToLower(u.Scheme + "://" + u.Host)
	for _, o := range strings.Split(redirectOrigins(), ",") {
		if strings.ToLower(strings.TrimSpace(o)) == origin {
			return true
		}
	}
	return false
}

// redirectRegistered is the redirect_uri check: exact, except that a registered http loopback address on
// 127.0.0.1 or localhost matches the same address on any port (RFC 8252 §7.3), as Claude Code's is.
func redirectRegistered(registered []string, raw string) bool {
	if slices.Contains(registered, raw) {
		return true
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "http" || (u.Hostname() != "127.0.0.1" && u.Hostname() != "localhost") || u.User != nil || u.Fragment != "" {
		return false
	}
	for _, reg := range registered {
		r, err := url.Parse(reg)
		if err == nil && r.Scheme == "http" && r.Hostname() == u.Hostname() && r.User == nil &&
			r.EscapedPath() == u.EscapedPath() && r.RawQuery == u.RawQuery && r.Fragment == "" {
			return true
		}
	}
	return false
}

func oauthError(w http.ResponseWriter, status int, code, desc string) {
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, status, map[string]string{"error": code, "error_description": desc})
}

// handleOAuthRegister is RFC 7591 dynamic registration, the fallback for clients without a CIMD.
// Every client is registered public (token_endpoint_auth_method none) whatever it asked for; the
// answer says so and the client uses what it is answered.
func (a *app) handleOAuthRegister(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	var req struct {
		RedirectURIs []string `json:"redirect_uris"`
		ClientName   string   `json:"client_name"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, oauthMaxBody)).Decode(&req); err != nil {
		oauthError(w, http.StatusBadRequest, "invalid_client_metadata", "the body is not a JSON client registration")
		return
	}
	if len(req.RedirectURIs) == 0 || len(req.RedirectURIs) > 10 {
		oauthError(w, http.StatusBadRequest, "invalid_redirect_uri", "give between one and ten redirect_uris")
		return
	}
	for _, u := range req.RedirectURIs {
		if !validRedirectURI(u) {
			oauthError(w, http.StatusBadRequest, "invalid_redirect_uri", fmt.Sprintf("%q is not https, a loopback http address or an app's own scheme", u))
			return
		}
		if !redirectAllowListed(u) {
			oauthError(w, http.StatusBadRequest, "invalid_redirect_uri", fmt.Sprintf("%q is not a loopback address or one of the assistants Talyvor knows", u))
			return
		}
	}
	name := strings.TrimSpace(req.ClientName)
	if len(name) > 100 {
		name = name[:100]
	}
	if name == "" {
		name = "An assistant"
	}
	if a.oauth.clients.size() >= oauthMaxClients {
		oauthError(w, http.StatusServiceUnavailable, "temporarily_unavailable", "too many clients are registered right now; try again later")
		return
	}
	id, err := randomToken()
	if err != nil {
		oauthError(w, http.StatusInternalServerError, "server_error", "entropy unavailable")
		return
	}
	id = "tlv_oc_" + id
	now := time.Now()
	c := oauthClient{id: id, name: name, redirectURIs: req.RedirectURIs, expires: now.Add(oauthUnusedClientTTL)}
	// B52.3: registrations that never completed a sign-in leave the table too, not only the process's memory.
	if err := a.oauth.db.sweep(r.Context()); err != nil {
		log.Printf("bff: oauth register: sweep: %v", err)
	}
	if err := a.oauth.db.saveClient(r.Context(), c); err != nil {
		log.Printf("bff: oauth register: %v", err)
		oauthError(w, http.StatusInternalServerError, "server_error", "the client could not be saved")
		return
	}
	a.oauth.clients.put(id, c)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, map[string]any{
		"client_id":                  id,
		"client_id_issued_at":        now.Unix(),
		"client_name":                name,
		"redirect_uris":              req.RedirectURIs,
		"grant_types":                []string{"authorization_code", "refresh_token"},
		"response_types":             []string{"code"},
		"token_endpoint_auth_method": "none",
	})
}

// cimdClientIDPattern is an https address on a host name, never an IP address (B43.29): the last label starts with
// a letter, so 169.254.169.254, 2130706433 and [::1] are refused before anything is fetched.
var cimdClientIDPattern = regexp.MustCompile(`^https://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(:[0-9]{1,5})?/[^#\s]*$`)

// isCIMDClientID is the CIMD test: a client_id that is an https URL with a path is the address of
// the client's own metadata document.
func isCIMDClientID(id string) bool {
	if !cimdClientIDPattern.MatchString(id) {
		return false
	}
	u, err := url.Parse(id)
	return err == nil && u.Scheme == "https" && u.Host != "" && u.Path != "" && u.Path != "/" &&
		u.Fragment == "" && u.User == nil && !strings.Contains(u.Path, "/./") && !strings.Contains(u.Path, "/../")
}

// errCIMDUnreadable is a CIMD document that could not be fetched or read, as opposed to one that was read and refused.
var errCIMDUnreadable = errors.New("the client's metadata document could not be read")

// oauthClientFor finds a registered client, or fetches and checks a CIMD client's document.
func (a *app) oauthClientFor(ctx context.Context, id string) (oauthClient, error) {
	if id == "" {
		return oauthClient{}, errors.New("client_id is missing")
	}
	stored, ok := a.oauth.clients.get(id)
	if ok && (!isCIMDClientID(id) || time.Now().Before(stored.refetch)) {
		return stored, nil
	}
	if !isCIMDClientID(id) {
		return oauthClient{}, errors.New("this client_id is not registered here")
	}
	ctx, cancel := context.WithTimeout(ctx, oauthCIMDTimeout)
	defer cancel()
	// CIMD is exactly this: fetching the address the client names. connectorOut refuses private and
	// loopback addresses at dial time; https only, no redirects, 5 s and 64 KiB at most.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, id, nil)
	if err != nil {
		return oauthClient{}, err
	}
	req.Header.Set("Accept", "application/json")
	hc := &http.Client{Transport: a.connectorOut, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := hc.Do(req)
	if err != nil {
		return oauthClient{}, fmt.Errorf("%w: %w", errCIMDUnreadable, err)
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= 500 {
		return oauthClient{}, fmt.Errorf("%w: it answered %d", errCIMDUnreadable, res.StatusCode)
	}
	if res.StatusCode != http.StatusOK {
		return oauthClient{}, fmt.Errorf("the client's metadata document answered %d", res.StatusCode)
	}
	var doc struct {
		ClientID     string   `json:"client_id"`
		ClientName   string   `json:"client_name"`
		RedirectURIs []string `json:"redirect_uris"`
		AuthMethod   string   `json:"token_endpoint_auth_method"`
		AuthMethods  []string `json:"token_endpoint_auth_methods_supported"`
		JWKSURI      string   `json:"jwks_uri"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, oauthMaxBody)).Decode(&doc); err != nil {
		return oauthClient{}, fmt.Errorf("%w: it is not JSON", errCIMDUnreadable)
	}
	if doc.ClientID != id {
		return oauthClient{}, errors.New("the client's metadata document names a different client_id")
	}
	// The preferred method and the full list both count: ChatGPT prefers private_key_jwt and also lists none.
	// shortcut: keys only by jwks_uri, never an inline jwks; add it when a client publishes one.
	var methods []string
	for _, m := range append([]string{doc.AuthMethod}, doc.AuthMethods...) {
		if m == "" && len(doc.AuthMethods) == 0 {
			m = "none"
		}
		if (m == "none" || m == "private_key_jwt" && isCIMDClientID(doc.JWKSURI)) && !slices.Contains(methods, m) {
			methods = append(methods, m)
		}
	}
	if len(methods) == 0 {
		return oauthClient{}, errors.New("the client's metadata document allows neither none nor private_key_jwt (with an https jwks_uri) at the token endpoint")
	}
	if len(doc.RedirectURIs) == 0 || len(doc.RedirectURIs) > 10 || !allSatisfy(doc.RedirectURIs, validRedirectURI) {
		return oauthClient{}, errors.New("the client's metadata document has no usable redirect_uris")
	}
	name := strings.TrimSpace(doc.ClientName)
	if name == "" || len(name) > 100 {
		name = req.URL.Host
	}
	c := oauthClient{id: id, name: name, redirectURIs: doc.RedirectURIs, authMethods: methods, jwksURI: doc.JWKSURI,
		expires: time.Now().Add(oauthCIMDTTL), refetch: time.Now().Add(oauthCIMDTTL)}
	if stored.expires.After(c.expires) {
		c.expires = stored.expires // a consented client keeps its row
	}
	if a.oauth.clients.size() < oauthMaxClients {
		// Only a cache: a document not kept is fetched again.
		if err := a.oauth.db.saveClient(ctx, c); err != nil {
			log.Printf("bff: oauth cimd client not cached: %v", err)
		} else {
			a.oauth.clients.put(id, c)
		}
	}
	return c, nil
}

func allSatisfy(xs []string, f func(string) bool) bool {
	for _, x := range xs {
		if !f(x) {
			return false
		}
	}
	return true
}

// redirectWith sends the browser back to the client with params and the RFC 9207 iss.
func (a *app) redirectWith(w http.ResponseWriter, r *http.Request, redirectURI string, params url.Values) {
	params.Set("iss", a.cfg.publicBaseURL)
	sep := "?"
	if strings.Contains(redirectURI, "?") {
		sep = "&"
	}
	http.Redirect(w, r, redirectURI+sep+params.Encode(), http.StatusFound)
}

func (a *app) handleOAuthAuthorize(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		a.oauthAuthorizeAsk(w, r)
	case http.MethodPost:
		a.oauthAuthorizeAnswer(w, r)
	default:
		methodNotAllowed(w, "GET, POST")
	}
}

func (a *app) oauthAuthorizeAsk(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	// Until the client and its redirect_uri check out, an error is shown here and never redirected.
	client, err := a.oauthClientFor(r.Context(), q.Get("client_id"))
	if err != nil {
		writeConnectPage(w, http.StatusBadRequest, connectPage{Problem: "This assistant could not be recognised: " + err.Error() + "."})
		return
	}
	redirectURI := q.Get("redirect_uri")
	if redirectURI == "" && len(client.redirectURIs) == 1 {
		redirectURI = client.redirectURIs[0]
	}
	if !redirectRegistered(client.redirectURIs, redirectURI) {
		writeConnectPage(w, http.StatusBadRequest, connectPage{Problem: "This assistant asked to return to an address it did not register."})
		return
	}
	state := q.Get("state")
	// Shown here, never redirected: anyone can register a redirect_uri, and an error sent there before the
	// person has said yes would make this an open redirect (RFC 9700 §4.11.2).
	fail := func(code, desc string) {
		writeConnectPage(w, http.StatusBadRequest, connectPage{Problem: "This assistant's request was not valid (" + code + ": " + desc + "). Try connecting again from the assistant."})
	}
	if q.Get("response_type") != "code" {
		fail("unsupported_response_type", "only response_type=code")
		return
	}
	challenge := q.Get("code_challenge")
	if q.Get("code_challenge_method") != "S256" || len(challenge) < 43 || len(challenge) > 128 {
		fail("invalid_request", "PKCE with code_challenge_method=S256 is required")
		return
	}
	if res := q.Get("resource"); res != "" && res != a.mcpResource() {
		fail("invalid_target", "the only resource here is "+a.mcpResource())
		return
	}
	scope := oauthScopeNames()
	if raw := strings.Fields(q.Get("scope")); len(raw) > 0 {
		scope = nil
		for _, s := range raw {
			if !slices.Contains(oauthScopeNames(), s) {
				fail("invalid_scope", fmt.Sprintf("unknown scope %q", s))
				return
			}
			if !slices.Contains(scope, s) {
				scope = append(scope, s)
			}
		}
	}

	s, ok := a.auth.sessionFrom(r)
	if !ok {
		http.Redirect(w, r, "/signin?return_to="+url.QueryEscape(r.URL.RequestURI()), http.StatusFound)
		return
	}
	id, err := randomToken()
	if err != nil {
		writeConnectPage(w, http.StatusInternalServerError, connectPage{Problem: "Something went wrong on our side. Try again."})
		return
	}
	a.oauth.consents.put(id, oauthConsent{client: client, redirectURI: redirectURI, state: state, challenge: challenge,
		sc: strings.Join(scope, " "), sub: s.sub, expires: time.Now().Add(oauthConsentTTL)})

	page := connectPage{Client: client.name, Email: s.email, Consent: id, ReturnTo: redirectHost(redirectURI)}
	for _, sc := range oauthScopes {
		if slices.Contains(scope, sc.name) {
			page.Scopes = append(page.Scopes, sc.words)
		}
	}
	// The answer redirects to the client, and a form's redirect is held to form-action too.
	w.Header().Set("Content-Security-Policy", strings.Replace(contentSecurityPolicy,
		"form-action 'self'", "form-action 'self' "+cspSourceOf(redirectURI), 1))
	writeConnectPage(w, http.StatusOK, page)
}

// redirectHost is where the person goes back to, in the words the consent screen shows.
func redirectHost(raw string) string {
	u, _ := url.Parse(raw)
	if u.Host != "" {
		return u.Host
	}
	return u.Scheme + " (an app on this device)"
}

// cspSourceOf is the CSP source expression that admits a redirect to raw: its origin, or its scheme.
func cspSourceOf(raw string) string {
	u, _ := url.Parse(raw)
	if u.Scheme == "https" || u.Scheme == "http" {
		return u.Scheme + "://" + u.Host
	}
	return u.Scheme + ":"
}

func (a *app) oauthAuthorizeAnswer(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, oauthMaxBody)
	if err := r.ParseForm(); err != nil {
		writeConnectPage(w, http.StatusBadRequest, connectPage{Problem: "That answer could not be read. Start again from your assistant."})
		return
	}
	sid, s, ok := a.auth.sessionAndIDFrom(r)
	c, found := a.oauth.consents.take(r.PostForm.Get("consent"))
	if !ok || !found || c.sub != s.sub {
		writeConnectPage(w, http.StatusBadRequest, connectPage{Problem: "This request has expired or was already answered. Start again from your assistant."})
		return
	}
	if r.PostForm.Get("decision") != "allow" {
		a.redirectWith(w, r, c.redirectURI, url.Values{"error": {"access_denied"}, "error_description": {"the person said no"}, "state": {c.state}})
		return
	}
	code, err := randomToken()
	if err != nil {
		writeConnectPage(w, http.StatusInternalServerError, connectPage{Problem: "Something went wrong on our side. Try again."})
		return
	}
	oc := oauthCode{clientID: c.client.id, clientName: c.client.name, redirectURI: c.redirectURI,
		challenge: c.challenge, scope: c.sc, resource: a.mcpResource(), who: oauthWho{sub: s.sub, email: s.email, workspaceID: s.workspaceID,
			lensToken: s.lensToken, lensTokenExp: s.lensTokenExp, synthetic: s.synthetic, signedInAt: s.signedInAt},
		expires: time.Now().Add(oauthCodeTTL)}
	// B54.14: the session is asked for again under the person's lock, so a sign out everywhere since the check above
	// leaves no code.
	saved, err := a.oauth.db.saveCode(r.Context(), tokenKey(code), oc, func() bool { _, still := a.auth.session(sid); return still })
	if err != nil {
		log.Printf("bff: oauth code not saved: %v", err)
		writeConnectPage(w, http.StatusInternalServerError, connectPage{Problem: "Something went wrong on our side. Try again."})
		return
	}
	if !saved {
		writeConnectPage(w, http.StatusBadRequest, connectPage{Problem: "This request has expired or was already answered. Start again from your assistant."})
		return
	}
	a.oauth.codes.put(tokenKey(code), oc)
	if cl, ok := a.oauth.clients.update(c.client.id, func(cl oauthClient) oauthClient { cl.expires = time.Now().Add(oauthClientTTL); return cl }); ok {
		if err := a.oauth.db.saveClient(r.Context(), cl); err != nil {
			log.Printf("bff: oauth client lifetime not saved: %v", err)
		}
	}
	log.Printf("bff: oauth consent given by sub=%s to client %q", s.sub, c.client.name)
	a.redirectWith(w, r, c.redirectURI, url.Values{"code": {code}, "state": {c.state}})
}

// oauthClientID is the client a token request names, in the body or as Basic auth's user.
func oauthClientID(r *http.Request) string {
	if id := r.PostForm.Get("client_id"); id != "" {
		return id
	}
	if u, _, ok := r.BasicAuth(); ok {
		if id, err := url.QueryUnescape(u); err == nil {
			return id
		}
	}
	return ""
}

func (a *app) handleOAuthToken(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, oauthMaxBody)
	if err := r.ParseForm(); err != nil {
		oauthError(w, http.StatusBadRequest, "invalid_request", "the body is not a form")
		return
	}
	f := r.PostForm
	if res := f.Get("resource"); res != "" && res != a.mcpResource() {
		oauthError(w, http.StatusBadRequest, "invalid_target", "the only resource here is "+a.mcpResource())
		return
	}
	clientID, err := a.oauthClientAuth(r.Context(), f, oauthClientID(r))
	if err != nil {
		oauthError(w, http.StatusUnauthorized, "invalid_client", err.Error())
		return
	}
	switch f.Get("grant_type") {
	case "authorization_code":
		key := tokenKey(f.Get("code"))
		c, ok := a.oauth.codes.take(key)
		if ok {
			spent, err := a.oauth.db.takeCode(r.Context(), key)
			if err != nil {
				log.Printf("bff: oauth code not spent: %v", err)
				oauthError(w, http.StatusInternalServerError, "server_error", "try again")
				return
			}
			ok = spent
		}
		if !ok || c.clientID != clientID || c.redirectURI != f.Get("redirect_uri") || c.resource != a.mcpResource() {
			oauthError(w, http.StatusBadRequest, "invalid_grant", "the code is unknown, used, expired, or was issued to another client or redirect_uri")
			return
		}
		sum := sha256.Sum256([]byte(f.Get("code_verifier")))
		if subtle.ConstantTimeCompare([]byte(base64.RawURLEncoding.EncodeToString(sum[:])), []byte(c.challenge)) != 1 {
			oauthError(w, http.StatusBadRequest, "invalid_grant", "code_verifier does not match the code_challenge")
			return
		}
		gid, err := randomToken()
		if err != nil {
			oauthError(w, http.StatusInternalServerError, "server_error", "entropy unavailable")
			return
		}
		now := time.Now()
		g := oauthGrant{ID: gid, ClientID: c.clientID, ClientName: c.clientName, Scope: c.scope, Resource: c.resource, Who: c.who,
			Created: now, LastUsed: now, expires: now.Add(oauthRefreshTTL), endsAt: now.Add(oauthGrantMaxAge)}
		kept, err := a.oauth.db.insertGrant(r.Context(), g, c.expires.Add(-oauthCodeTTL))
		if err != nil {
			log.Printf("bff: oauth grant not saved: %v", err)
			oauthError(w, http.StatusInternalServerError, "server_error", "try again")
			return
		}
		if !kept {
			oauthError(w, http.StatusBadRequest, "invalid_grant", "the person signed out everywhere after allowing this; ask them to allow it again")
			return
		}
		a.oauth.grants.put(gid, g)
		if err := a.oauth.db.sweep(r.Context()); err != nil {
			log.Printf("bff: oauth sweep: %v", err)
		}
		a.issueTokens(w, r, g)
	case "refresh_token":
		// Read and marked used under one lock, so two refreshes at once cannot both rotate it.
		var prev oauthToken
		key := tokenKey(f.Get("refresh_token"))
		// B52.3: per connection, not per client_id, which every Claude user shares; checked before the token is spent.
		if seen, known := a.oauth.refresh.get(key); known && !a.allow(w, limitTokenGrant, seen.grantID) {
			return
		}
		t, ok := a.oauth.refresh.update(key, func(t oauthToken) oauthToken { prev = t; t.used = true; return t })
		if ok {
			// The table's mark is the one a restart keeps, so it is set before anything is answered.
			wasUsed, err := a.oauth.db.useRefresh(r.Context(), key)
			if err != nil {
				log.Printf("bff: oauth refresh not marked used: %v", err)
				oauthError(w, http.StatusInternalServerError, "server_error", "try again")
				return
			}
			prev.used = prev.used || wasUsed
		}
		g, live := a.oauth.grants.get(t.grantID)
		if !ok || !live || g.ClientID != clientID {
			oauthError(w, http.StatusBadRequest, "invalid_grant", "the refresh token is unknown, expired, revoked or another client's")
			return
		}
		if prev.used {
			// A rotated token came back: someone holds a copy. End the grant for everyone.
			if err := a.revokeGrant(r.Context(), g); err != nil {
				log.Printf("bff: oauth replayed grant not deleted from the table: %v", err)
				a.oauth.grants.delete(g.ID) // ended here at least: a replay never leaves the connection usable
			}
			log.Printf("bff: oauth refresh token replayed for client %q (sub=%s) — the grant is revoked", g.ClientName, g.Who.sub)
			oauthError(w, http.StatusBadRequest, "invalid_grant", "this refresh token was already used; the connection is revoked")
			return
		}
		g, _ = a.oauth.grants.update(g.ID, func(g oauthGrant) oauthGrant {
			g.expires = time.Now().Add(oauthRefreshTTL)
			if g.expires.After(g.endsAt) {
				g.expires = g.endsAt
			}
			return g
		})
		if kept, err := a.oauth.db.touchGrant(r.Context(), g); err != nil || !kept {
			if err != nil {
				log.Printf("bff: oauth grant not saved: %v", err)
				oauthError(w, http.StatusInternalServerError, "server_error", "try again")
				return
			}
			a.oauth.grants.delete(g.ID) // revoked in the table while this request ran
			oauthError(w, http.StatusBadRequest, "invalid_grant", "the refresh token is unknown, expired, revoked or another client's")
			return
		}
		a.issueTokens(w, r, g)
	default:
		oauthError(w, http.StatusBadRequest, "unsupported_grant_type", "grant_type must be authorization_code or refresh_token")
	}
}

func (a *app) issueTokens(w http.ResponseWriter, r *http.Request, g oauthGrant) {
	at, err1 := randomToken()
	rt, err2 := randomToken()
	if err1 != nil || err2 != nil {
		oauthError(w, http.StatusInternalServerError, "server_error", "entropy unavailable")
		return
	}
	at, rt = "tlv_oat_"+at, "tlv_ort_"+rt
	now := time.Now()
	access, refresh := oauthToken{grantID: g.ID, expires: now.Add(oauthAccessTTL)}, oauthToken{grantID: g.ID, expires: now.Add(oauthRefreshTTL)}
	err := a.oauth.db.saveToken(r.Context(), tokenKey(at), false, access)
	if err == nil {
		err = a.oauth.db.saveToken(r.Context(), tokenKey(rt), true, refresh)
	}
	if err != nil {
		log.Printf("bff: oauth tokens not saved: %v", err)
		oauthError(w, http.StatusInternalServerError, "server_error", "try again")
		return
	}
	a.oauth.access.put(tokenKey(at), access)
	a.oauth.refresh.put(tokenKey(rt), refresh)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	writeJSON(w, http.StatusOK, map[string]any{
		"access_token": at, "token_type": "Bearer", "expires_in": int(oauthAccessTTL.Seconds()),
		"refresh_token": rt, "scope": g.Scope,
	})
}

// handleOAuthRevoke is RFC 7009: either token ends the whole grant. An unknown token is answered 200
// too, so the endpoint tells a caller nothing about tokens it does not hold.
func (a *app) handleOAuthRevoke(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, oauthMaxBody)
	if err := r.ParseForm(); err != nil {
		oauthError(w, http.StatusBadRequest, "invalid_request", "the body is not a form")
		return
	}
	key := tokenKey(r.PostForm.Get("token"))
	t, ok := a.oauth.access.get(key)
	if !ok {
		t, ok = a.oauth.refresh.get(key)
	}
	if ok {
		// Holding a public client's token is all the proof revoking it needs.
		if g, live := a.oauth.grants.get(t.grantID); live {
			if err := a.revokeGrant(r.Context(), g); err != nil {
				log.Printf("bff: oauth revoke: %v", err)
				oauthError(w, http.StatusServiceUnavailable, "temporarily_unavailable", "try again")
				return
			}
			log.Printf("bff: oauth grant revoked by client %q (sub=%s)", g.ClientName, g.Who.sub)
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
}

// revokeGrant ends a connection in the table first, so a failure leaves it whole rather than back after a restart,
// and then tells Lens, so the assistant's Connect tokens stop paying too (B54.21).
func (a *app) revokeGrant(ctx context.Context, g oauthGrant) error {
	ended := connectRevocation{userID: g.Who.workspaceID, clientID: g.ClientID}
	if err := a.oauth.db.deleteGrant(ctx, g.ID, ended); err != nil {
		return err
	}
	a.oauth.grants.delete(g.ID)
	a.connectionsEnded(ended)
	return nil
}

// oauthGrantFrom reads the request's bearer token. Refused, it has already answered 401 with the
// WWW-Authenticate header that sends an MCP client to the protected-resource metadata.
func (a *app) oauthGrantFrom(w http.ResponseWriter, r *http.Request) (oauthGrant, bool) {
	raw, hasBearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if hasBearer {
		if t, ok := a.oauth.access.get(tokenKey(strings.TrimSpace(raw))); ok {
			// A grant written before B52.2 has no resource: it was issued here, when /mcp was the only one.
			if g, live := a.oauth.grants.update(t.grantID, func(g oauthGrant) oauthGrant { g.LastUsed = time.Now(); return g }); live &&
				(g.Resource == a.mcpResource() || g.Resource == "") {
				kept, err := a.oauth.db.touchGrant(r.Context(), g)
				if err != nil {
					log.Printf("bff: oauth last use not saved: %v", err) // only Settings' "last used" is behind
				}
				if kept || err != nil {
					return g, true
				}
				a.oauth.grants.delete(g.ID) // revoked in the table while this request ran
			}
		}
	}
	challenge := fmt.Sprintf(`Bearer resource_metadata="%s/.well-known/oauth-protected-resource/mcp", scope="%s"`,
		a.cfg.publicBaseURL, strings.Join(oauthScopeNames(), " "))
	if hasBearer {
		challenge += `, error="invalid_token", error_description="the access token is unknown, expired or revoked"`
	}
	w.Header().Set("WWW-Authenticate", challenge)
	writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "not connected: sign in to Talyvor from your assistant to use this"})
	return oauthGrant{}, false
}

// ─── the consent screen ────────────────────────────────────────────────────────────────────────

type connectPage struct {
	Client, Email, Consent, ReturnTo, Problem string
	Scopes                                    []string
}

func writeConnectPage(w http.ResponseWriter, status int, p connectPage) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	data := struct {
		connectPage
		LogoDark, LogoLight template.HTML
	}{p, template.HTML(logoDark), template.HTML(logoLight)} // nosemgrep: go.lang.security.audit.xss.template-html-does-not-escape.unsafe-template-type -- both are SVG files embedded at build time, never caller text
	if err := connectPageTmpl.Execute(w, data); err != nil {
		log.Printf("bff: connect page render: %v", err)
	}
}

// B57.45 — Pocket's w-connect+consent-claude: the auth card the denied page draws (auth.go), the kit's small logo on
// top, the dialog's heading, lead line, list and faint line, and one row of actions with Cancel first.
var connectPageTmpl = template.Must(template.New("connect").Parse(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#F3F4F6">
<title>{{if .Problem}}Could not connect{{else}}Connect {{.Client}}{{end}} | Talyvor</title>
<style>
  :root { color-scheme: light dark;
          --pk-page: #FFFFFF; --pk-cloud: #F3F4F6; --pk-cloud-2: #ECEEF2; --pk-ink: #111216; --pk-ink-2: #4A5061;
          --pk-ink-3: #646B7B; --pk-primary: #111216; --pk-on-primary: #FFFFFF;
          --pk-shadow-lg: 0 2px 6px rgba(17,18,22,.08), 0 24px 60px rgba(17,18,22,.14); }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         font: 15px/1.45 "Figtree", "Helvetica Neue", Arial, sans-serif; -webkit-font-smoothing: antialiased;
         background: var(--pk-cloud); color: var(--pk-ink); }
  main { box-sizing: border-box; width: calc(100% - 2.5rem); max-width: 30rem; padding: 24px;
         display: grid; gap: 14px;
         background: var(--pk-page); border-radius: 24px; box-shadow: var(--pk-shadow-lg); }
  .logo-dark { display: none; }
  .logo-dark svg, .logo-light svg { display: block; width: 144px; height: auto; }
  h1 { font-family: "Bricolage Grotesque", "Figtree", "Helvetica Neue", Arial, sans-serif;
       font-size: 22px; line-height: 1.2; font-weight: 750; letter-spacing: -0.015em; margin: 10px 0 0;
       overflow-wrap: anywhere; }
  p { margin: 0; }
  .lead { color: var(--pk-ink-2); }
  .faint { color: var(--pk-ink-3); font-size: 14px; }
  ul { margin: 0; padding-left: 20px; display: grid; gap: 8px; color: var(--pk-ink-2); }
  strong { font-weight: 650; color: var(--pk-ink); overflow-wrap: anywhere; }
  form { display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap; margin: 0; }
  .btn { appearance: none; border: 0; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
         height: 44px; padding: 0 20px; border-radius: 999px; font: 650 15px/1 "Figtree", "Helvetica Neue", Arial, sans-serif; }
  .btn.primary { background: var(--pk-primary); color: var(--pk-on-primary); }
  .btn.secondary { background: var(--pk-cloud-2); color: var(--pk-ink); }
  .btn:focus-visible { outline: 2px solid var(--pk-ink); outline-offset: 2px; }
  /* last, so the dark scheme wins the cascade */
  @media (prefers-color-scheme: dark) {
    :root { --pk-page: #0F1013; --pk-cloud: #181A1F; --pk-cloud-2: #20232A; --pk-ink: #F2F3F5; --pk-ink-2: #A6ACB9;
            --pk-ink-3: #8A90A0; --pk-primary: #F2F3F5; --pk-on-primary: #111216;
            --pk-shadow-lg: 0 2px 6px rgba(0,0,0,.5), 0 24px 60px rgba(0,0,0,.55); }
    .logo-light { display: none; }
    .logo-dark { display: block; }
  }
</style>
<main>
  <div class="logo-light">{{.LogoLight}}</div>
  <div class="logo-dark">{{.LogoDark}}</div>
  {{if .Problem}}
  <h1>Could not connect</h1>
  <p>{{.Problem}}</p>
  {{else}}
  <h1>Connect {{.Client}} to Talyvor</h1>
  <p class="lead">{{.Client}} is asking to use your Talyvor workspace as <strong>{{.Email}}</strong>. It will be able to:</p>
  <ul>{{range .Scopes}}<li>{{.}}</li>{{end}}</ul>
  <p class="faint">It can never pay anything by itself: every payment it prepares waits for you to approve it, unless a permission you signed covers it.</p>
  <p class="faint">After you choose, you go back to <strong>{{.ReturnTo}}</strong>.</p>
  <form method="post" action="/oauth/authorize">
    <input type="hidden" name="consent" value="{{.Consent}}">
    <button class="btn secondary" type="submit" name="decision" value="deny">Cancel</button>
    <button class="btn primary" type="submit" name="decision" value="allow">Allow</button>
  </form>
  {{end}}
</main>
</html>
`))
