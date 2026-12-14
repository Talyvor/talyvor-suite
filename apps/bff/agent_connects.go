package main

import (
	"bytes"
	"encoding/json"
	"net/http"
)

// B68.107 — the phone's Connect an agent (talyvor-mobile B68.61, screen 10) to Lens B68.60
// (cmd/lens/agent_connect_handler.go):
//
//	POST /api/agent-connects/read {"code"}              → POST /v1/workspaces/{ws}/agent-connects/read
//	POST /api/agent-connects      {"code", "assertion"} → POST /v1/workspaces/{ws}/agent-connects
//
// The person's own session only (requireChatPerson): connecting an agent mints it a key through its builder, so a role
// session is 403 and never reaches Lens. The workspace is the SESSION's, never the body's. A body carrying anything
// beyond its route's fields is refused here; one that carries exactly them goes to Lens byte for byte, and Lens's
// answer (its 400, 403, 404, 409 and 410 included) comes back as it is. Every answer is no-store. Neither the code nor
// the assertion is logged: chatRelay logs only the route's pattern.

// Lens's own caps on the two routes.
const (
	agentConnectReadMax = 16 << 10
	agentConnectMax     = 32 << 10
)

// agentConnectRead — POST /api/agent-connects/read: what the scanned code asks for, and the challenge to sign.
func (a *app) agentConnectRead(w http.ResponseWriter, r *http.Request, t tenant) {
	if body, ok := agentConnectBody(w, r, agentConnectReadMax, false); ok {
		a.chatRelay(w, r, t, http.MethodPost, lensWorkspacePath(t, "/agent-connects/read"), "lens agent-connects/read", body)
	}
}

// agentConnect — POST /api/agent-connects: the same code and the phone's signature over the read's challenge.
func (a *app) agentConnect(w http.ResponseWriter, r *http.Request, t tenant) {
	if body, ok := agentConnectBody(w, r, agentConnectMax, true); ok {
		a.chatRelay(w, r, t, http.MethodPost, lensWorkspacePath(t, "/agent-connects"), "lens agent-connects", body)
	}
}

// agentConnectNoStore marks every answer of next no-store, its refusals before the session is read included.
func agentConnectNoStore(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next(w, r)
	}
}

// agentConnectBody reads a body up to max that is exactly {"code"}, or {"code", "assertion"} when signed, or answers
// 413 or 400.
func agentConnectBody(w http.ResponseWriter, r *http.Request, max int64, signed bool) ([]byte, bool) {
	body, ok := chatWebPairingBody(w, r, max)
	if !ok {
		return nil, false
	}
	var in struct {
		Code      string          `json:"code"`
		Assertion json.RawMessage `json:"assertion,omitempty"`
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	err := dec.Decode(&in)
	switch {
	case err != nil || dec.More() || in.Code == "":
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "send the agent's code, and nothing else"})
		return nil, false
	case !signed && in.Assertion != nil:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "reading an agent's code takes the code only"})
		return nil, false
	case signed && (len(in.Assertion) == 0 || in.Assertion[0] != '{'):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "connecting an agent takes its code and your signature"})
		return nil, false
	}
	return body, true
}
