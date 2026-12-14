package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
)

// signin_sites.go — B68.89: Sign in with Talyvor on the web (Lens B68.58, cmd/lens/sign_in_handler.go).
//
//	POST   /api/public/signin/wait         {"request_id", "wait"} → Lens POST /signin/requests/{requestID}/wait {"wait"}
//	GET    /api/signin-sites               → Lens GET    /v1/workspaces/{ws}/signin-sites  {sites, real_sites}
//	POST   /api/signin-sites               → Lens POST   /v1/workspaces/{ws}/signin-sites  {name, logo_url, redirect_uris}
//	DELETE /api/signin-sites/{siteID}      → Lens DELETE /v1/workspaces/{ws}/signin-sites/{siteID}
//
// The wait is the page a site sends the browser to (/sign-in-with-talyvor), polling while the person approves on their
// phone. It takes no session: whoever holds the request and its wait token is the browser that asked, and Lens is called
// with no credential. Lens puts both only in the page's fragment, so the page sends them here in the body, never in an
// address, and this file puts the request id into Lens's path itself. Neither is logged.
//
// The sites are the business account's owner's: their own session, the workspace the session's, and Lens decides who
// may (keyOwnerOnly, a business account only, and test addresses only while real sites are off).

var (
	signInRequestID = regexp.MustCompile(`^sir_[A-Za-z0-9_-]{16,64}$`)
	signInWaitToken = regexp.MustCompile(`^siw_[A-Za-z0-9_-]{16,128}$`)
)

// signInBodyMax bounds a site's registration: Lens takes 16 KiB.
const signInBodyMax = 16 << 10

// publicSignInWait — POST /api/public/signin/wait: waiting, refused or expired, or approved with redirect_to, once.
func (a *app) publicSignInWait(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		RequestID string `json:"request_id"`
		Wait      string `json:"wait"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&in); err != nil ||
		!signInRequestID.MatchString(in.RequestID) || !signInWaitToken.MatchString(in.Wait) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no such sign-in"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensSignInWaitBody: none
	body, _ := json.Marshal(map[string]string{"wait": in.Wait})
	a.lensRelay(w, r, "", http.MethodPost, "/signin/requests/"+url.PathEscape(in.RequestID)+"/wait", body, "sign-in wait")
}

// handleSignInSites — GET lists the business's sites, POST registers one.
func (a *app) handleSignInSites(w http.ResponseWriter, r *http.Request, t tenant) {
	switch r.Method {
	case http.MethodGet:
		a.agentBankRelay(w, r, t, http.MethodGet, "/signin-sites", nil)
	case http.MethodPost:
		var in struct {
			Name         string   `json:"name"`
			LogoURL      string   `json:"logo_url"`
			RedirectURIs []string `json:"redirect_uris"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, signInBodyMax)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "give the site's name, its logo's address and the addresses to return to"})
			return
		}
		// UPSTREAM-BINDS-ONLY lensSignInSiteBody: none
		body, _ := json.Marshal(map[string]any{"name": in.Name, "logo_url": in.LogoURL, "redirect_uris": in.RedirectURIs})
		a.agentBankRelay(w, r, t, http.MethodPost, "/signin-sites", body)
	default:
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost)
	}
}

// handleSignInSite — DELETE /api/signin-sites/{siteID}: removes the site at once; its codes and tokens stop.
func (a *app) handleSignInSite(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodDelete {
		methodNotAllowed(w, http.MethodDelete)
		return
	}
	id, ok := pathID(w, "siteID", r.PathValue("siteID"))
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodDelete, "/signin-sites/"+url.PathEscape(id), nil)
}
