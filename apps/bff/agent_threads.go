package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
)

// agent_threads.go — B68.6: Talyvor Chat's routes for the web and the phone (Phase 1, B68.1).
//
//	GET  /api/chats                    the chat list: agents, Rooms and Talyvor Help, waiting first (Lens B68.5)
//	GET  /api/agents/{id}/thread       one oldest-first page of an agent's timeline: messages, requests, decisions
//	                                   and receipts (Lens B68.4); ?cursor= and ?limit= only
//	GET  /api/agents/{id}/messages     the owner's and the agent's messages, newest first (Lens B68.2); ?cursor= and
//	                                   ?limit= only
//	POST /api/agents/{id}/messages     {"body"} — the owner writes to the agent (Lens B68.2, and B68.3's reply turn);
//	                                   B69.27: with "attachments" (ids from /api/agents/{id}/attachments) and "links",
//	                                   at most 4 in all (Lens B69.5), when "body" may be empty
//	POST /api/agents/{id}/read         marks the thread read for the session's person (Lens B68.2)
//	POST /api/agents/{id}/questions/{qid}/answer
//	                                   {"answer": n} — B69.45: the owner answers one of the agent's questions, once
//	                                   (Lens B69.44); the answer reaches the agent as the owner's message
//
// Each passes to /v1/workspaces/{ws}/… with the session's workspace token. The workspace is the session's, in the
// path, never one the browser names (as chat_history_sync.go). Only the keys each Lens route takes reach it: the
// message's body is rebuilt from "body" alone, the reads carry only cursor and limit, and the read marker sends
// nothing. A message moves no money; Lens decides who may read, write and mark read.

// threadMessageMaxBytes bounds what the browser may send as a message: Lens keeps 4,000 characters and reads 64 KiB.
const threadMessageMaxBytes = 64 << 10

// threadPageKeys are the query keys Lens's thread and message pages read.
var threadPageKeys = []string{"cursor", "limit"}

// handleChats — GET /api/chats.
func (a *app) handleChats(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, "/chats", nil)
}

// handleAgentThread — GET /api/agents/{id}/thread.
func (a *app) handleAgentThread(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w, http.MethodGet)
		return
	}
	suffix, ok := agentSuffix(w, r, "thread")
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodGet, suffix+threadPageQuery(r), nil)
}

// handleAgentMessages — GET and POST /api/agents/{id}/messages.
func (a *app) handleAgentMessages(w http.ResponseWriter, r *http.Request, t tenant) {
	suffix, ok := "", false
	switch r.Method {
	case http.MethodGet:
		if suffix, ok = agentSuffix(w, r, "messages"); ok {
			a.agentBankRelay(w, r, t, http.MethodGet, suffix+threadPageQuery(r), nil)
		}
	case http.MethodPost:
		if suffix, ok = agentSuffix(w, r, "messages"); !ok {
			return
		}
		var in struct {
			Body        *string  `json:"body"`
			Attachments []string `json:"attachments"` // B69.27: ids of the photos and PDFs uploaded for it (Lens B69.5)
			Links       []string `json:"links"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, threadMessageMaxBytes)).Decode(&in); err != nil || (in.Body == nil && len(in.Attachments)+len(in.Links) == 0) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "a message needs its words"})
			return
		}
		words := ""
		if in.Body != nil {
			words = *in.Body
		}
		// UPSTREAM-BINDS-ONLY lensThreadMessageBody: none
		send := map[string]any{"body": words, "attachments": in.Attachments, "links": in.Links}
		if len(in.Attachments) == 0 {
			delete(send, "attachments") // words alone go as {"body"}, as before B69.27
		}
		if len(in.Links) == 0 {
			delete(send, "links")
		}
		body, _ := json.Marshal(send)
		a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
	default:
		methodNotAllowed(w, http.MethodGet+", "+http.MethodPost)
	}
}

// handleAgentThreadRead — POST /api/agents/{id}/read.
func (a *app) handleAgentThreadRead(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	suffix, ok := agentSuffix(w, r, "read")
	if !ok {
		return
	}
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, nil)
}

// handleAgentQuestionAnswer — POST /api/agents/{id}/questions/{qid}/answer.
func (a *app) handleAgentQuestionAnswer(w http.ResponseWriter, r *http.Request, t tenant) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w, http.MethodPost)
		return
	}
	question, ok := pathID(w, "question id", r.PathValue("qid"))
	if !ok {
		return
	}
	suffix, ok := agentSuffix(w, r, "questions/"+url.PathEscape(question)+"/answer")
	if !ok {
		return
	}
	var in struct {
		Answer *int `json:"answer"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<10)).Decode(&in); err != nil || in.Answer == nil || *in.Answer < 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "an answer is the chosen answer's number, from 0"})
		return
	}
	// UPSTREAM-BINDS-ONLY lensThreadQuestionAnswerBody: none
	body, _ := json.Marshal(map[string]int{"answer": *in.Answer})
	a.agentBankRelay(w, r, t, http.MethodPost, suffix, body)
}

// threadPageQuery is "?cursor=…&limit=…" from the browser's query, those two keys only, or "" with neither. A limit
// that is not a number stays out: Lens answers its own page size then.
func threadPageQuery(r *http.Request) string {
	q := url.Values{}
	for _, k := range threadPageKeys {
		v := r.URL.Query().Get(k)
		if v == "" {
			continue
		}
		if k == "limit" {
			if _, err := strconv.Atoi(v); err != nil {
				continue
			}
		}
		q.Set(k, v)
	}
	if len(q) == 0 {
		return ""
	}
	return "?" + q.Encode()
}
