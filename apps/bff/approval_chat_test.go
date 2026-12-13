package main

import (
	"bytes"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"testing"
)

// B68.66: saving a webhook sends Lens exactly {kind, url, approvals, receipts} on the SESSION's workspace and answers
// Lens's kind and host, never the address; the address is never logged; a kind outside the three is refused before
// Lens is dialled; a removal is Lens's DELETE; a deployment without the routes reads as enabled:false.
func TestApprovalChatSaveRemoveAndRead(t *testing.T) {
	up := newCheckoutUpstream(t)
	a, sess := checkoutApp(t, up)
	var logs bytes.Buffer
	prev := log.Writer()
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(prev) })

	const hook = "https://discord.com/api/webhooks/1/secret-token-part"
	up.nextBody = `{"kind":"discord","host":"discord.com","approvals":true,"receipts":true,"updated_at":"2026-12-13T10:00:00Z"}`
	rec := providerKeyRequest(a, sess, http.MethodPut, "/api/approval-chat",
		`{"kind":"discord","url":"`+hook+`","approvals":true,"receipts":true,"workspace_id":"SOMEBODY-ELSE"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	if up.gotMethod != http.MethodPut || up.gotPath != "/v1/workspaces/u-test-workspace/approval-chat" {
		t.Fatalf("upstream %s %s — want PUT on the SESSION's workspace", up.gotMethod, up.gotPath)
	}
	var sent map[string]any
	if err := json.Unmarshal([]byte(up.gotBody), &sent); err != nil || len(sent) != 4 || sent["kind"] != "discord" ||
		sent["url"] != hook || sent["approvals"] != true || sent["receipts"] != true {
		t.Fatalf("upstream body = %s, want exactly {kind, url, approvals, receipts}", up.gotBody)
	}
	if got := decodeBody(t, rec); got["host"] != "discord.com" || strings.Contains(rec.Body.String(), hook) {
		t.Fatalf("answer = %s, want Lens's host and never the address", rec.Body.String())
	}
	if strings.Contains(logs.String(), hook) {
		t.Fatalf("the webhook's address was logged: %s", logs.String())
	}

	up.gotPath = ""
	if rec := providerKeyRequest(a, sess, http.MethodPut, "/api/approval-chat", `{"kind":"whatsapp","url":"https://example.com/x"}`); rec.Code != http.StatusBadRequest || up.gotPath != "" {
		t.Fatalf("unknown kind: got %d, upstream %q — want 400 and no dial", rec.Code, up.gotPath)
	}
	up.nextStatus = http.StatusNoContent
	if rec := providerKeyRequest(a, sess, http.MethodDelete, "/api/approval-chat", ""); rec.Code != http.StatusNoContent ||
		up.gotMethod != http.MethodDelete || up.gotPath != "/v1/workspaces/u-test-workspace/approval-chat" {
		t.Fatalf("remove: got %d, upstream %s %s — want 204 relayed from DELETE", rec.Code, up.gotMethod, up.gotPath)
	}
	up.nextStatus, up.nextBody = http.StatusNotFound, `{"error":"not found"}`
	rec = providerKeyRequest(a, sess, http.MethodGet, "/api/approval-chat", "")
	if rec.Code != http.StatusOK || decodeBody(t, rec)["enabled"] != false {
		t.Fatalf("no custody: got %d %s, want 200 enabled:false", rec.Code, rec.Body.String())
	}
}
