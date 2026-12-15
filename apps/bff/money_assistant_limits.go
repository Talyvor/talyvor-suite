package main

import (
	"bytes"
	"cmp"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strings"
)

// money_assistant_limits.go — B41.14: limits per assistant, for the Keys page (Lens B41.114), on this session's token:
//
//	GET /api/money/assistant-limits  {"clients": [{client, name}], "limits": [{client, name, currency, per_day_minor,
//	                                 prepared_today_minor, updated_at}]} — who may be capped, and each cap with what its
//	                                 assistant prepared today (UTC)
//	PUT /api/money/assistant-limits  {client, currency, per_day_minor} — sets that assistant's daily cap; 0 removes it;
//	                                 answers as GET
//
// Lens judges every payment request as its client — "chat", "voice", "mcp:<client id>" from the connector's grant
// (mcp.go), an agent's own key "key:<id>" — and refuses one that would take that client over its cap. Lens decides who
// may read and set the caps (the owner or an admin) and answers a refusal in its own words.

type assistantClient struct {
	Client string `json:"client"`
	Name   string `json:"name"`
}

// handleMoneyAssistantLimits — GET and PUT /api/money/assistant-limits.
func (a *app) handleMoneyAssistantLimits(w http.ResponseWriter, r *http.Request, t tenant) {
	var body []byte
	switch r.Method {
	case http.MethodGet:
	case http.MethodPut:
		// Only the three fields go up, rebuilt here.
		// UPSTREAM-BINDS-ONLY lensAssistantLimitBody: none
		var in struct {
			Client      string `json:"client"`
			Currency    string `json:"currency"`
			PerDayMinor int64  `json:"per_day_minor"`
		}
		if json.NewDecoder(io.LimitReader(r.Body, 1<<12)).Decode(&in) != nil || in.Client == "" || in.Currency == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "name the assistant, the currency and the daily limit"})
			return
		}
		body, _ = json.Marshal(in)
	default:
		methodNotAllowed(w, "GET, PUT")
		return
	}
	status, raw, err := a.lensAnswer(r, t, r.Method, "/v1/money/assistant-limits", body)
	var got struct {
		Error  string           `json:"error"`
		Limits []map[string]any `json:"limits"`
	}
	if err == nil {
		err = json.Unmarshal(raw, &got)
	}
	if err == nil && status >= 400 && status < 500 {
		// The Keys page shows Lens's sentence: only the owner or an admin, or what is wrong with the cap.
		writeJSON(w, status, map[string]string{"error": cmp.Or(got.Error, "Lens refused this")})
		return
	}
	if err != nil || status != http.StatusOK {
		log.Printf("bff: assistant limits: %d %v", status, err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "Lens could not answer just now"})
		return
	}
	if got.Limits == nil {
		got.Limits = []map[string]any{}
	}
	clients := a.cappableClients(r, t)
	for _, l := range got.Limits {
		client, _ := l["client"].(string)
		l["name"] = a.clientName(client)
		delete(l, "updated_by")
		if !hasClient(clients, client) {
			clients = append(clients, assistantClient{client, a.clientName(client)})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"clients": clients, "limits": got.Limits})
}

// cappableClients is who the person may cap: Talyvor Chat, voice and every assistant they connected to this workspace.
func (a *app) cappableClients(r *http.Request, t tenant) []assistantClient {
	out := []assistantClient{{"chat", a.clientName("chat")}, {"voice", a.clientName("voice")}}
	grants, _ := a.grantsOf(r)
	for _, g := range grants {
		if c := "mcp:" + g.ClientID; g.Who.workspaceID == t.workspaceID && !hasClient(out, c) {
			out = append(out, assistantClient{c, a.clientName(c)})
		}
	}
	return out
}

func hasClient(cs []assistantClient, client string) bool {
	for _, c := range cs {
		if c.Client == client {
			return true
		}
	}
	return false
}

// clientName is a client in words: "Claude" for "mcp:<Claude's client id>", never the id itself.
func (a *app) clientName(client string) string {
	switch {
	case client == "chat":
		return "Talyvor Chat"
	case client == "voice":
		return "Voice"
	case strings.HasPrefix(client, "key:"):
		return "An agent's own key"
	}
	if name := a.assistantNames(client); name != "A permission you signed" {
		return name
	}
	return "An assistant no longer connected"
}

// lensAnswer sends body (nil for none) to Lens on the session's token and answers Lens's status and body.
func (a *app) lensAnswer(r *http.Request, t tenant, method, path string, body []byte) (int, []byte, error) {
	req, err := http.NewRequestWithContext(r.Context(), method, a.cfg.lensBaseURL+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+t.token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := a.client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return resp.StatusCode, raw, err
}
