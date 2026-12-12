package main

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
)

// approval_chat.go — B68.66, Settings' "Talyvor in other chats" (Lens B56.16 and B68.65).
//
//	GET    /api/approval-chat → Lens GET    /v1/workspaces/{ws}/approval-chat (gated: absent = no custody here)
//	PUT    /api/approval-chat → Lens PUT    /v1/workspaces/{ws}/approval-chat {"kind", "url", "approvals", "receipts"}
//	DELETE /api/approval-chat → Lens DELETE /v1/workspaces/{ws}/approval-chat
//
// One way: Slack, Teams or Discord is sent approvals, receipts or both, and nothing comes back from it. The webhook's
// address passes through once, on its way to Lens, and is never logged or answered here: Lens answers with the kind
// and the host only. The workspace is the SESSION's, so the upstream path cannot be steered.

// approvalChatKinds are the chats Lens takes an incoming webhook for (talyvor-lens internal/approvalchat).
var approvalChatKinds = map[string]bool{"slack": true, "teams": true, "discord": true}

// approvalChatMaxBytes bounds the body, as Lens's own 4 KiB limit does.
const approvalChatMaxBytes = 4 << 10

func (a *app) handleApprovalChat(w http.ResponseWriter, r *http.Request, t tenant) {
	path := lensWorkspacePath(t, "/approval-chat")
	switch r.Method {
	case http.MethodGet:
		a.forwardGated(w, r, t, path, "approval_chat")
	case http.MethodPut:
		var in struct {
			Kind      string `json:"kind"`
			URL       string `json:"url"`
			Approvals bool   `json:"approvals"`
			Receipts  bool   `json:"receipts"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, approvalChatMaxBytes)).Decode(&in); err != nil || in.URL == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "paste the incoming webhook's address"})
			return
		}
		if !approvalChatKinds[in.Kind] {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "kind must be one of slack, teams, discord"})
			return
		}
		// UPSTREAM-BINDS-ONLY lensApprovalChatBody: none
		body, err := json.Marshal(map[string]any{"kind": in.Kind, "url": in.URL, "approvals": in.Approvals, "receipts": in.Receipts})
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "encode"})
			return
		}
		a.relayApprovalChat(w, r, t, http.MethodPut, path, body)
	case http.MethodDelete:
		a.relayApprovalChat(w, r, t, http.MethodDelete, path, nil)
	default:
		methodNotAllowed(w, "GET, PUT, DELETE")
	}
}

// relayApprovalChat answers what Lens answered: its JSON on 200, 204 on a removal, its status and sentence on a 4xx
// (402: not on the plan; 400: not a webhook; 403: not the owner or an admin; 404: nothing to remove), a 502
// otherwise. Neither the request body nor Lens's error body is logged — the first holds the webhook's address.
func (a *app) relayApprovalChat(w http.ResponseWriter, r *http.Request, t tenant, method, path string, body []byte) {
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(r.Context(), method, a.cfg.lensBaseURL+path, rd)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.Header.Set("Authorization", "Bearer "+t.token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: approval chat %s: upstream unreachable", method)
		writeUpstreamFailure(w, "lens", err)
		return
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
	switch {
	case resp.StatusCode == http.StatusNoContent:
		w.WriteHeader(http.StatusNoContent)
	case resp.StatusCode == http.StatusOK && json.Valid(raw):
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's body sent as application/json, and every response carries nosniff (setSecurityHeaders)
		_, _ = w.Write(raw)
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		var refusal struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(raw, &refusal) != nil || refusal.Error == "" {
			refusal.Error = "Lens refused this"
		}
		writeJSON(w, resp.StatusCode, map[string]string{"error": refusal.Error})
	default:
		log.Printf("bff: approval chat %s: lens upstream status %d", method, resp.StatusCode)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
	}
}
