package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"time"
)

// B68.108 — a Marketplace listing shared in a chat, its card and Hire (Lens B68.62, cmd/lens/market_chat_share_handler.go):
//
//	POST /api/marketplace/shares             {listing_id}                       → POST /v1/workspaces/{ws}/marketplace/shares
//	GET  /api/marketplace/shares/{ref}                                          → GET  /v1/workspaces/{ws}/marketplace/shares/{ref}
//	POST /api/marketplace/shares/{ref}/use   {version, model, input, variables, max_price_usd_micros} → POST /v1/workspaces/{ws}/marketplace/shares/{ref}/use
//
// The person's own session only (requireChatPerson): a chat is the person's own, so a role session is 403 and never
// reaches Lens. The workspace is the SESSION's, never the body's or the reference's. A body carrying anything beyond
// its route's fields is refused here; one that carries exactly them goes to Lens as it was sent, and Lens's answer (its
// 400, 402, 403, 404 and 409 included) comes back as it is. A reference that is not one Lens could have given out is
// 404 here. Every answer is no-store. Neither the reference nor the use's input is logged: only the route's pattern.
//
// Hire is the marketplace's use, exactly as POST /api/marketplace/listings/{id}/use: on the same short-lived session
// key (Lens runs the listing through its own proxy with the caller's credential), sent once and never retried, with no
// price or anything else added here. The ceiling the card showed (max_price_usd_micros, Lens B32.23) goes as it was
// sent: Lens refuses a use that would cost more, so a seller who raised the price after the card was drawn is not paid
// the new one. A negative ceiling is refused here.

// marketShareRef is the shape of a reference Lens gives out (internal/market/chat_shares.go chatShareRef).
var marketShareRef = regexp.MustCompile(`^mls_[0-9a-f]{32}$`)

// Lens's own cap on a share, and the listing use's cap on a use.
const (
	marketShareMax    = 4 << 10
	marketShareUseMax = 256 << 10
)

// marketShare — POST /api/marketplace/shares: a reference to the listing to put in a chat, and its card.
func (a *app) marketShare(w http.ResponseWriter, r *http.Request, t tenant) {
	raw, ok := chatWebPairingBody(w, r, marketShareMax)
	if !ok {
		return
	}
	var in struct {
		ListingID string `json:"listing_id"`
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if dec.Decode(&in) != nil || dec.More() || in.ListingID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "send the listing to share, and nothing else"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensMarketShareBody: none
	body, _ := json.Marshal(in)
	a.chatRelay(w, r, t, http.MethodPost, lensWorkspacePath(t, "/marketplace/shares"), "lens marketplace/shares", body)
}

// marketShareCard — GET /api/marketplace/shares/{ref}: the card a reference draws, from Lens's record of the listing.
func (a *app) marketShareCard(w http.ResponseWriter, r *http.Request, t tenant) {
	if ref, ok := marketShareRefOf(w, r); ok {
		a.chatRelay(w, r, t, http.MethodGet, lensWorkspacePath(t, "/marketplace/shares/"+ref), "lens marketplace/shares/{ref}", nil)
	}
}

// marketShareUse — POST /api/marketplace/shares/{ref}/use: Hire from the card, the marketplace's use for this workspace.
func (a *app) marketShareUse(w http.ResponseWriter, r *http.Request, t tenant) {
	raw, ok := chatWebPairingBody(w, r, marketShareUseMax)
	if !ok {
		return
	}
	var in struct {
		Version   int               `json:"version,omitempty"`
		Model     string            `json:"model,omitempty"`
		Input     string            `json:"input,omitempty"`
		Variables map[string]string `json:"variables,omitempty"`
		// The most this use may cost, in µUSD. None sent is no ceiling; 0 is only a use that costs nothing.
		MaxPriceUSDMicros *int64 `json:"max_price_usd_micros,omitempty"`
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if dec.Decode(&in) != nil || dec.More() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "send the version, model, input, variables and max_price_usd_micros to hire with, and nothing else"})
		return
	}
	if in.MaxPriceUSDMicros != nil && *in.MaxPriceUSDMicros < 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "max_price_usd_micros cannot be negative"})
		return
	}
	ref, ok := marketShareRefOf(w, r)
	if !ok {
		return
	}
	key, err := a.sessionKeyFor(r.Context(), t)
	if err != nil {
		log.Printf("bff: marketplace share use credential: %v", err)
		var refused mintRefused
		if errors.As(err, &refused) {
			writeJSON(w, http.StatusBadGateway, map[string]string{
				"error": "lens refused the credential a listing runs on",
				"code":  chatCredentialRefusedCode,
			})
			return
		}
		writeUpstreamFailure(w, "lens", err)
		return
	}
	// UPSTREAM-BINDS-ONLY lensMarketShareUseBody: none
	body, _ := json.Marshal(in)
	// As the listing's own use: the server's 30-second write deadline would drop the answer to a long run on the floor
	// after Lens had run — and billed — it.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(marketUseTimeout + 10*time.Second))
	ctx, cancel := context.WithTimeout(r.Context(), marketUseTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.cfg.lensBaseURL+lensWorkspacePath(t, "/marketplace/shares/"+ref+"/use"), bytes.NewReader(body))
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.Header.Set("Authorization", "Bearer "+key) // server-side only
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	resp, err := marketUseClient.Do(req)
	if err != nil {
		log.Printf("bff: marketplace POST lens marketplace/shares/{ref}/use: lens unreachable")
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode < 200 || (resp.StatusCode >= 500 && resp.StatusCode != http.StatusServiceUnavailable) {
		log.Printf("bff: marketplace POST lens marketplace/shares/{ref}/use: lens answered %d", resp.StatusCode)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(resp.StatusCode)
	// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's JSON sent as application/json, and every response carries nosniff (setSecurityHeaders)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 1<<20))
}

// marketShareRefOf is the route's reference, or a 404 for one Lens could never have given out.
func marketShareRefOf(w http.ResponseWriter, r *http.Request) (string, bool) {
	ref := r.PathValue("ref")
	if !marketShareRef.MatchString(ref) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no such shared listing"})
		return "", false
	}
	return ref, true
}

// marketShareNoStore marks every answer of next no-store, its refusals before the session is read included.
func marketShareNoStore(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next(w, r)
	}
}
