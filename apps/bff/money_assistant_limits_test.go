package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// fakeLensLimits keeps caps and what each client prepared today, and refuses a payment request over its client's cap,
// as Lens B41.114 does.
type fakeLensLimits struct {
	mu       sync.Mutex
	caps     map[string]int64 // client+" "+currency
	prepared map[string]int64
}

func (f *fakeLensLimits) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	limits := func() {
		out := []map[string]any{}
		for k, cap := range f.caps {
			client, currency, _ := strings.Cut(k, " ")
			out = append(out, map[string]any{"client": client, "currency": currency, "per_day_minor": cap,
				"prepared_today_minor": f.prepared[k], "updated_by": "user:sub-ada", "updated_at": "2026-12-15T09:00:00Z"})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"limits": out})
	}
	switch r.Method + " " + r.URL.Path {
	case "POST /v1/provision":
		_, _ = io.WriteString(w, `{"workspace_id":"ws-other","token":"jwt-other","expires_at":"2099-01-01T00:00:00Z"}`)
	case "GET /v1/money/assistant-limits":
		limits()
	case "PUT /v1/money/assistant-limits":
		var in struct {
			Client      string `json:"client"`
			Currency    string `json:"currency"`
			PerDayMinor int64  `json:"per_day_minor"`
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil || in.PerDayMinor < 0 {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, `{"error":"payment request: per_day_minor is 0 (no limit) or more"}`)
			return
		}
		if in.PerDayMinor == 0 {
			delete(f.caps, in.Client+" "+in.Currency)
		} else {
			f.caps[in.Client+" "+in.Currency] = in.PerDayMinor
		}
		limits()
	case "POST /v1/money/payment-requests":
		var in struct {
			Client string `json:"client"`
			Items  []struct {
				Currency    string `json:"currency"`
				AmountMinor int64  `json:"amount_minor"`
			} `json:"items"`
		}
		_ = json.NewDecoder(r.Body).Decode(&in)
		k := in.Client + " " + in.Items[0].Currency
		if cap, ok := f.caps[k]; ok && in.Items[0].AmountMinor > cap-f.prepared[k] {
			w.WriteHeader(http.StatusForbidden)
			_, _ = fmt.Fprintf(w, `{"error":"payment request: over the client's daily limit: %s may prepare up to £%d.00 a day"}`, in.Client, cap/100)
			return
		}
		f.prepared[k] += in.Items[0].AmountMinor
		w.WriteHeader(http.StatusCreated)
		_, _ = fmt.Fprintf(w, `{"id":"pr-%d","status":"pending_approval","client":%q,"approval_url":"https://app.talyvor.com/approve/pr-1","deep_link":"talyvor://approve/pr-1","items":[{}]}`,
			f.prepared[k], in.Client)
	default:
		_, _ = io.WriteString(w, `{}`)
	}
}

// B41.14's DONE: the owner caps Claude at £200 a day on the Keys page; a third £100 payment Claude prepares that day is
// refused while the same payment from the app is prepared. The Keys page lists Claude by name, never its client id.
func TestAssistantLimitsCapClaudeNotTheApp(t *testing.T) {
	a, ck := oauthApp(t)
	lens := &fakeLensLimits{caps: map[string]int64{}, prepared: map[string]int64{}}
	srv := httptest.NewServer(lens)
	t.Cleanup(srv.Close)
	a.cfg.lensBaseURL = srv.URL
	client := jsonOf(t, serve(a, "POST", "/oauth/register", "", `{"client_name":"Claude","redirect_uris":["`+claudeReturn+`"]}`, nil, nil))
	claudeID := client["client_id"].(string)
	token := connect(t, a, ck, claudeID)["access_token"].(string)

	var page struct {
		Clients []assistantClient `json:"clients"`
		Limits  []map[string]any  `json:"limits"`
	}
	rec := serve(a, "GET", "/api/money/assistant-limits", "", "", nil, ck)
	if err := json.Unmarshal(rec.Body.Bytes(), &page); rec.Code != http.StatusOK || err != nil || len(page.Limits) != 0 {
		t.Fatalf("limits before = %d %s", rec.Code, rec.Body.String())
	}
	if !hasClient(page.Clients, "mcp:"+claudeID) || page.Clients[len(page.Clients)-1].Name != "Claude" || !hasClient(page.Clients, "chat") {
		t.Fatalf("the Keys page may cap %+v, want Talyvor Chat, voice and Claude", page.Clients)
	}

	rec = serve(a, "PUT", "/api/money/assistant-limits", oauthOrigin, `{"client":"mcp:`+claudeID+`","currency":"GBP","per_day_minor":20000}`, nil, ck)
	if err := json.Unmarshal(rec.Body.Bytes(), &page); rec.Code != http.StatusOK || err != nil || len(page.Limits) != 1 ||
		page.Limits[0]["name"] != "Claude" || page.Limits[0]["per_day_minor"] != float64(20000) || page.Limits[0]["updated_by"] != nil {
		t.Fatalf("capping Claude = %d %s", rec.Code, rec.Body.String())
	}

	for i := 1; i <= 3; i++ {
		r := toolCall(t, a, token, "prepare_payment", map[string]any{"idempotency_key": fmt.Sprint("k-", i), "payee_id": "py-1", "currency": "GBP", "amount_minor": 10000})
		if refused := r["isError"] == true; refused != (i == 3) {
			t.Fatalf("Claude's payment %d of £100 under a £200 cap: %v", i, r)
		}
	}
	rec = serve(a, "POST", "/api/money/payment-requests", oauthOrigin, `{"items":[{"payee_id":"py-1","currency":"GBP","amount_minor":10000}]}`, nil, ck)
	if rec.Code != http.StatusCreated {
		t.Fatalf("the same £100 from the app = %d %s", rec.Code, rec.Body.String())
	}
	if lens.prepared["mcp:"+claudeID+" GBP"] != 20000 || lens.prepared["chat GBP"] != 10000 {
		t.Fatalf("prepared today = %v", lens.prepared)
	}

	rec = serve(a, "GET", "/api/money/assistant-limits", "", "", nil, ck)
	if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil || len(page.Limits) != 1 || page.Limits[0]["prepared_today_minor"] != float64(20000) {
		t.Fatalf("the Keys page reads %s", rec.Body.String())
	}
}
