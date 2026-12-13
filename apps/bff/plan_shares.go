package main

// plan_shares.go — B69.29: share a plan by link (talyvor-chat CHAT-DESIGN.md section 10, screen 16), on Lens B69.4.
//
//	GET    /api/plans/{id}/shares      → GET    /v1/workspaces/{ws}/plans/{id}/shares   {"share": the live link, or null}
//	POST   /api/plans/{id}/shares      → POST   /v1/workspaces/{ws}/plans/{id}/shares   {"prices", "who"}: switches it on,
//	                                                                                     or changes what it shows (same token)
//	DELETE /api/plans/{id}/shares      → DELETE /v1/workspaces/{ws}/plans/{id}/shares   switches it off: the token is dead
//	GET    /api/public/plans/{token}   → GET    /v1/public/plan-shares/{token}          NO SESSION
//	GET    /plan/{token}               the page a person outside Talyvor opens: the app, 404 once the link is off
//
// The owner's three pass with the session's workspace token; Lens decides who may share (the owner or an admin, never an
// agent's key). The public two carry nothing of the BFF's to Lens — no credential, no identity, no cookie — and set
// none: the token, checked for shape before any dial, is the whole credential. The public read is passed on as the
// fields the page draws and no others, so a field Lens ever added (a reference, a booking code, a payment, a traveller)
// could still not reach the page. Both answer noindex and no-store.

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"time"
)

// publicPlanMaxBytes bounds the public read: a plan is a title, its days and a few dozen items.
const publicPlanMaxBytes = 256 << 10

// publicPlan is everything the page outside Talyvor may show (Lens economy.PublicPlan), and the only fields passed on.
type publicPlan struct {
	Title string   `json:"title"`
	Days  []string `json:"days"`
	Items []struct {
		Day        string `json:"day,omitempty"`
		Kind       string `json:"kind"`
		Title      string `json:"title"`
		PictureURL string `json:"picture_url,omitempty"`
		Chosen     bool   `json:"chosen"`
		Price      *struct {
			AmountMinor int64  `json:"amount_minor"`
			Currency    string `json:"currency"`
		} `json:"price,omitempty"`
	} `json:"items"`
	Totals []struct {
		Currency        string `json:"currency"`
		TotalMinor      int64  `json:"total_minor"`
		EachPersonMinor int64  `json:"each_person_minor"`
	} `json:"totals,omitempty"`
	SharedBy  string    `json:"shared_by,omitempty"`
	SharedAt  time.Time `json:"shared_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// handlePlanShares — GET, POST and DELETE /api/plans/{id}/shares.
func (a *app) handlePlanShares(w http.ResponseWriter, r *http.Request, t tenant) {
	suffix, ok := planSuffix(w, r, "/shares")
	if !ok {
		return
	}
	switch r.Method {
	case http.MethodGet, http.MethodDelete:
		a.agentBankRelay(w, r, t, r.Method, suffix, nil)
	case http.MethodPost:
		var in struct {
			Prices *bool `json:"prices"`
			Who    *bool `json:"who"`
		}
		dec := json.NewDecoder(io.LimitReader(r.Body, 1<<10))
		dec.DisallowUnknownFields()
		if dec.Decode(&in) != nil || in.Prices == nil || in.Who == nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": `a share says what the page shows: {"prices": true | false, "who": true | false}`})
			return
		}
		// UPSTREAM-BINDS-ONLY lensPlanShareBody: none
		body, _ := json.Marshal(map[string]bool{"prices": *in.Prices, "who": *in.Who})
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
	default:
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost+", "+http.MethodDelete)
	}
}

// publicPlanShare — GET /api/public/plans/{token}, for anyone holding the link.
func (a *app) publicPlanShare() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			methodNotAllowed(w, http.MethodGet)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Robots-Tag", "noindex")
		token := r.PathValue("token")
		if !boardToken(token) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "plan not found"})
			return
		}
		code, plan, err := a.readPlanShare(r, token)
		switch {
		case err != nil:
			writeUpstreamFailure(w, "lens", err)
		case code == http.StatusOK && plan != nil:
			writeJSON(w, http.StatusOK, plan)
		case code == http.StatusNotFound:
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "plan not found"})
		case code == http.StatusTooManyRequests:
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many reads of this page just now"})
		default:
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		}
	}
}

// readPlanShare asks Lens for a shared plan with no credential, and keeps only what the page may show. A failure to
// dial is logged by its cause only: the URL holds the token.
func (a *app) readPlanShare(r *http.Request, token string) (int, *publicPlan, error) {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, a.cfg.lensBaseURL+"/v1/public/plan-shares/"+url.PathEscape(token), nil)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := a.client.Do(req)
	if err != nil {
		cause := err
		var ue *url.Error
		if errors.As(err, &ue) {
			cause = ue.Err
		}
		log.Printf("bff: public plan share: %v", cause)
		return 0, nil, cause
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return resp.StatusCode, nil, nil
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, publicPlanMaxBytes+1))
	if err != nil || len(raw) > publicPlanMaxBytes {
		return http.StatusBadGateway, nil, nil
	}
	var plan publicPlan
	if json.NewDecoder(bytes.NewReader(raw)).Decode(&plan) != nil {
		return http.StatusBadGateway, nil, nil
	}
	return http.StatusOK, &plan, nil
}

// planPage — GET /plan/{token}: the app, whose page reads the plan. A link Lens no longer holds — switched off, or never
// made — is answered 404 with the same page, which says only that there is nothing here.
func (a *app) planPage() http.Handler {
	spa := a.spaHandler()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			methodNotAllowed(w, http.MethodGet+", "+http.MethodHead)
			return
		}
		w.Header().Set("X-Robots-Tag", "noindex")
		gone := !boardToken(r.PathValue("token"))
		if !gone {
			if code, _, err := a.readPlanShare(r, r.PathValue("token")); err == nil {
				gone = code == http.StatusNotFound
			}
		}
		if !gone {
			spa.ServeHTTP(w, r)
			return
		}
		a.serveAppNotFound(w, r)
	})
}
