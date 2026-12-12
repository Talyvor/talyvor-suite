package main

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
)

// agent_plans.go — B69.27: Services and Plans, stage 1, in an agent's chat on the web (talyvor-chat CHAT-DESIGN.md
// sections 9 and 10, screens 12 and 15).
//
//	GET   /api/plans                                every agent's plans with their items, days and totals (Lens B69.3)
//	GET   /api/plans/{id}                           one plan
//	PATCH /api/plans/{id}/items/{itemID}            {"state": "option" | "shortlisted" | "chosen"} (Lens B69.3)
//	GET   /api/plans/{id}/compare                   two of its items side by side: ?a= and ?b= only (Lens B69.3)
//	POST  /api/agents/{id}/attachments              one photo or PDF as the request body, up to 10 MB (Lens B69.5)
//	GET   /api/agents/{id}/attachments/{aid}/file   a sent message's photo or PDF as Lens kept it, or a link as JSON
//
// Each passes to /v1/workspaces/{ws}/… with the session's workspace token, the workspace the session's (as
// agent_threads.go). Only the keys each Lens route takes reach it. Lens decides who may read and change a plan (the
// owner; an agent's key 403) and keeps a photo without its EXIF and GPS. Nothing here moves money.

// attachmentMaxBytes is Lens's economy.ThreadAttachmentBytesMax: one photo or PDF of at most 10 MB.
const attachmentMaxBytes = 10 << 20

// attachmentTypes are the types Lens keeps an attachment in (read from its bytes). Anything else is not passed on.
var attachmentTypes = map[string]bool{
	"image/jpeg": true, "image/png": true, "image/heic": true, "image/webp": true, "application/pdf": true,
}

// planSuffix is the Lens suffix for one of this workspace's plans with what follows it, or false having answered 400.
func planSuffix(w http.ResponseWriter, r *http.Request, rest string) (string, bool) {
	id, ok := pathID(w, "plan id", r.PathValue("id"))
	if !ok {
		return "", false
	}
	return "/plans/" + url.PathEscape(id) + rest, true
}

// handlePlans — GET /api/plans.
func (a *app) handlePlans(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/plans", nil)
}

// handlePlan — GET /api/plans/{id}.
func (a *app) handlePlan(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	if suffix, ok := planSuffix(w, r, ""); ok {
		a.agentBankRelay(w, r, t, http.MethodGet, suffix, nil)
	}
}

// handlePlanItem — PATCH /api/plans/{id}/items/{itemID}: choose, shortlist or make an option again.
func (a *app) handlePlanItem(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPatch {
		methodNotAllowed(w, http.MethodPatch)
		return
	}
	item, ok := pathID(w, "item id", r.PathValue("itemID"))
	if !ok {
		return
	}
	suffix, ok := planSuffix(w, r, "/items/"+url.PathEscape(item))
	if !ok {
		return
	}
	var in struct {
		State string `json:"state"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&in); err != nil || (in.State != "option" && in.State != "shortlisted" && in.State != "chosen") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "an item is an option, shortlisted or chosen"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensPlanItemStateBody: none
	body, _ := json.Marshal(map[string]string{"state": in.State})
	a.agentBankRelay(w, r, t, http.MethodPatch, suffix, body)
}

// handlePlanCompare — GET /api/plans/{id}/compare?a=&b=.
func (a *app) handlePlanCompare(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := planSuffix(w, r, "/compare")
	if !ok {
		return
	}
	q := url.Values{}
	for _, k := range []string{"a", "b"} {
		if v := r.URL.Query().Get(k); v != "" {
			q.Set(k, v)
		}
	}
	a.agentBankRelay(w, r, t, http.MethodGet, suffix+"?"+q.Encode(), nil)
}

// handleAgentAttachments — POST /api/agents/{id}/attachments: the body is the photo or PDF itself.
func (a *app) handleAgentAttachments(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "attachments")
	if !ok {
		return
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, attachmentMaxBytes+1))
	if err != nil || len(raw) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "the photo or PDF could not be read: send it again"})
		return
	}
	if len(raw) > attachmentMaxBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "A photo or a PDF can be up to 10 MB."})
		return
	}
	a.lensRelayTyped(w, r, t.token, http.MethodPost, lensWorkspacePath(t, suffix), raw, "application/octet-stream", suffix)
}

// handleAgentAttachment — GET /api/agents/{id}/attachments/{aid}/file (a path of its own: …/{id}/attachments/{aid} would
// overlap /api/agents/approvals/{id}/approve): the photo or PDF as Lens kept it, in the type Lens
// read from its bytes and never run as a page; a link is Lens's JSON.
func (a *app) handleAgentAttachment(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	aid, ok := pathID(w, "attachment id", r.PathValue("aid"))
	if !ok {
		return
	}
	suffix, ok := agentSuffix(w, r, "attachments/"+url.PathEscape(aid))
	if !ok {
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, a.cfg.lensBaseURL+lensWorkspacePath(t, suffix), nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream request"})
		return
	}
	req.Header.Set("Authorization", "Bearer "+t.token)
	resp, err := a.client.Do(req)
	if err != nil {
		log.Printf("bff: agent attachment: %v", err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "lens upstream unreachable"})
		return
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, attachmentMaxBytes+1))
	if err != nil || len(raw) > attachmentMaxBytes {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	kind := resp.Header.Get("Content-Type")
	switch {
	case resp.StatusCode == http.StatusOK && attachmentTypes[kind]:
	case resp.StatusCode == http.StatusOK && json.Valid(raw): // a link: {"kind": "link", "url"}
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- Lens's body sent as application/json, and every response carries nosniff (setSecurityHeaders)
		_, _ = w.Write(raw)
		return
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		var refusal struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(raw, &refusal) != nil || refusal.Error == "" {
			refusal.Error = "Lens refused this"
		}
		writeJSON(w, resp.StatusCode, map[string]string{"error": refusal.Error})
		return
	default:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
	if kind == "application/pdf" {
		w.Header().Set("Content-Disposition", `attachment; filename="attachment.pdf"`)
	}
	w.WriteHeader(http.StatusOK)
	// nosemgrep: go.lang.security.audit.xss.no-direct-write-to-responsewriter.no-direct-write-to-responsewriter -- a photo or PDF in the type Lens read from its bytes (allow-listed above), with nosniff and a sandboxing CSP
	_, _ = w.Write(raw)
}
