package main

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// The phone's drop as packages/bff-client sends it (talyvor-mobile B68.46), with a funding and a stray field Lens must
// never see.
const giftDraft = `"total_minor":1200,"currency":"EUR","shares":4,"expires_at":"2026-12-15T09:00:00.000Z","account_id":"acc_1","note":"for lunch","idempotency_key":"gift-key-1","funding":"live","to":"cp_9"`

// chatGiftRoutes is every route B68.101 mounts, with what the phone sends and where it lands in Lens.
var chatGiftRoutes = []struct{ method, path, body, lens string }{
	{"POST", "/api/chat/groups/Z3I-_x/gifts/challenge", `{` + giftDraft + `,"assertion":{"signature":"c2ln"}}`, "/v1/chat/groups/Z3I-_x/gifts/challenge"},
	{"POST", "/api/chat/groups/Z3I-_x/gifts", `{` + giftDraft + `,"assertion":{"signature":"c2ln"}}`, "/v1/chat/groups/Z3I-_x/gifts"},
	{"GET", "/api/chat/gifts/gd_1?ws=other", ``, "/v1/chat/gifts/gd_1"},
	{"POST", "/api/chat/gifts/gd_1/claim", `{"to":"cp_9","amount_minor":99999}`, "/v1/chat/gifts/gd_1/claim"},
}

// B68.101 — each gift route reaches Lens's route of the same shape on the person's own token: the challenge with exactly
// the drop's seven fields, the drop with those and its assertion, funding never; the read and the claim with no body.
func TestChatGiftDropsRelayExactlyTheDropOnThePersonsToken(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	draft := []string{"account_id", "currency", "expires_at", "idempotency_key", "note", "shares", "total_minor"}
	wantKeys := map[string][]string{
		"/v1/chat/groups/Z3I-_x/gifts/challenge": draft,
		"/v1/chat/groups/Z3I-_x/gifts":           append(append([]string{}, draft...), "assertion"),
	}
	for _, c := range chatGiftRoutes {
		before := len(l.requests())
		rec := chatCall(a, "person-sid", c.method, c.path, c.body)
		if want := `{"lens":"` + c.method + " " + c.lens + `", "spacing kept":  true}`; rec.Code != http.StatusCreated || rec.Body.String() != want {
			t.Errorf("%s %s = %d %q, want Lens's 201 %q as it is", c.method, c.path, rec.Code, rec.Body.String(), want)
			continue
		}
		got := l.requests()
		if len(got) != before+1 {
			t.Errorf("%s %s reached Lens %d times, want once", c.method, c.path, len(got)-before)
			continue
		}
		s := got[before]
		if s.method != c.method || s.uri != c.lens || s.auth != "Bearer jwt-for-ws-person" {
			t.Errorf("%s %s reached Lens as %s %s on %q, want %s %s on the person's token", c.method, c.path, s.method, s.uri, s.auth, c.method, c.lens)
		}
		want, sent := wantKeys[c.lens]
		if !sent {
			if s.body != "" {
				t.Errorf("%s %s sent Lens a body %q, want none", c.method, c.path, s.body)
			}
			continue
		}
		var up map[string]json.RawMessage
		if err := json.Unmarshal([]byte(s.body), &up); err != nil {
			t.Fatalf("%s %s sent Lens %q: %v", c.method, c.path, s.body, err)
		}
		keys := make([]string, 0, len(up))
		for k := range up {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		sort.Strings(want)
		if !reflect.DeepEqual(keys, want) {
			t.Errorf("%s %s sent Lens %v, want exactly %v", c.method, c.path, keys, want)
		}
		for k, v := range map[string]string{"total_minor": `1200`, "currency": `"EUR"`, "shares": `4`, "expires_at": `"2026-12-15T09:00:00.000Z"`,
			"account_id": `"acc_1"`, "note": `"for lunch"`, "idempotency_key": `"gift-key-1"`} {
			if string(up[k]) != v {
				t.Errorf("%s %s sent %s = %s, want %s as the phone sent it", c.method, c.path, k, up[k], v)
			}
		}
		if _, ok := up["assertion"]; ok && string(up["assertion"]) != `{"signature":"c2ln"}` {
			t.Errorf("%s %s sent the assertion as %s, want it as the phone sent it", c.method, c.path, up["assertion"])
		}
	}
}

// B68.101 — an API key, a role session and a sign-up session get 403 here and never reach Lens.
func TestChatGiftDropsRefuseAnythingButThePersonsOwnSession(t *testing.T) {
	l := newChatLens(t)
	a := chatApp(t, l)
	for _, bearer := range []string{"tlv_live_an-api-key", "role-sid", "joining-sid"} {
		for _, c := range chatGiftRoutes {
			if rec := chatCall(a, bearer, c.method, c.path, c.body); rec.Code != http.StatusForbidden {
				t.Errorf("%s on %s %s = %d %s, want 403", bearer, c.method, c.path, rec.Code, rec.Body.String())
			}
		}
	}
	if n := len(l.requests()); n != 0 {
		t.Errorf("a refused credential reached Lens %d times", n)
	}
}

// B68.101 — Lens's 403, 404 and 409 reach the phone as they are: another chat's drop is Lens's 404, a share claimed
// already its 409, the sender's own claim its 403.
func TestChatGiftDropsLensRefusalsReachThePhoneAsTheyAre(t *testing.T) {
	l := newChatLens(t)
	answers := map[string]struct {
		code int
		body string
	}{
		"GET /v1/chat/gifts/gd_other":              {http.StatusNotFound, `{"error":"economy: gift drop: not found"}`},
		"POST /v1/chat/gifts/gd_1/claim":           {http.StatusConflict, `{"error":"economy: gift drop: claimed already"}`},
		"POST /v1/chat/gifts/gd_own/claim":         {http.StatusForbidden, `{"error":"economy: gift drop: the sender can't claim"}`},
		"POST /v1/chat/groups/Z3I/gifts":           {http.StatusForbidden, `{"error":"economy: gift drop: not signed"}`},
		"POST /v1/chat/groups/Z3I/gifts/challenge": {http.StatusNotFound, `{"error":"economy: gift drop: not found"}`},
	}
	for route, ans := range answers {
		l.answer[route] = func(w http.ResponseWriter) {
			w.WriteHeader(ans.code)
			_, _ = io.WriteString(w, ans.body)
		}
	}
	a := chatApp(t, l)
	for _, c := range []struct{ method, path, lens string }{
		{"GET", "/api/chat/gifts/gd_other", "GET /v1/chat/gifts/gd_other"},
		{"POST", "/api/chat/gifts/gd_1/claim", "POST /v1/chat/gifts/gd_1/claim"},
		{"POST", "/api/chat/gifts/gd_own/claim", "POST /v1/chat/gifts/gd_own/claim"},
		{"POST", "/api/chat/groups/Z3I/gifts", "POST /v1/chat/groups/Z3I/gifts"},
		{"POST", "/api/chat/groups/Z3I/gifts/challenge", "POST /v1/chat/groups/Z3I/gifts/challenge"},
	} {
		want := answers[c.lens]
		if rec := chatCall(a, "person-sid", c.method, c.path, `{`+giftDraft+`}`); rec.Code != want.code || rec.Body.String() != want.body {
			t.Errorf("%s %s = %d %s, want Lens's %d %s as it is", c.method, c.path, rec.Code, rec.Body.String(), want.code, want.body)
		}
	}
}

// B68.101 — no body, group id or drop id reaches a log line, even when Lens fails or is down.
func TestChatGiftDropsLogNoBodyGroupOrDrop(t *testing.T) {
	var logs bytes.Buffer
	log.SetOutput(&logs)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })

	l := newChatLens(t)
	l.answer["POST /v1/chat/groups/Z3I/gifts"] = func(w http.ResponseWriter) { w.WriteHeader(http.StatusInternalServerError) }
	a := chatApp(t, l)
	chatCall(a, "person-sid", "POST", "/api/chat/groups/Z3I/gifts", `{`+giftDraft+`}`)
	l.srv.Close()
	chatCall(a, "person-sid", "POST", "/api/chat/groups/Z3I/gifts/challenge", `{`+giftDraft+`}`)
	chatCall(a, "person-sid", "GET", "/api/chat/gifts/gd_7", ``)
	chatCall(a, "person-sid", "POST", "/api/chat/gifts/gd_7/claim", ``)
	if !strings.Contains(logs.String(), "bff: chat POST") || !strings.Contains(logs.String(), "bff: chat GET") {
		t.Fatalf("logs = %q, want the failures logged by their route", logs.String())
	}
	for _, leak := range []string{"Z3I", "gd_7", "gift-key-1", "for lunch", "acc_1"} {
		if strings.Contains(logs.String(), leak) {
			t.Errorf("%q reached the log: %q", leak, logs.String())
		}
	}
}
