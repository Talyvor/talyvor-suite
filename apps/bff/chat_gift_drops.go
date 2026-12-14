package main

import (
	"encoding/json"
	"net/http"
)

// chat_gift_drops.go — B68.101: gift drops in a group for the phone (talyvor-mobile B68.46), through to Lens's routes of
// the same shape (Lens B68.42, cmd/lens/chat_gift_drops_handler.go):
//
//	POST /api/chat/groups/{groupID}/gifts/challenge  {total_minor, currency, shares, expires_at, account_id, note,
//	                                                 idempotency_key}  the challenge a drop is signed over
//	POST /api/chat/groups/{groupID}/gifts            {the same, assertion}  drop it, signed once with Face ID or the
//	                                                 passkey; nothing moves until a share is claimed
//	GET  /api/chat/gifts/{dropID}                    the drop as one of the chat's people reads it, for its card
//	POST /api/chat/gifts/{dropID}/claim              claim one share, with no body: Lens pays it under the signed drop
//
// As B68.84's routes (chat_groups.go): the person's own session only (requireChatPerson), on their own token, Lens's
// 403, 404 and 409 as they are, and only the route's pattern in a log line. The drop goes up field by field: funding is
// never sent, so Lens pays test money until its capability is cleared for live money. Lens decides who may drop and
// claim, and what each share is.

// chatGiftBodyMax bounds a drop and its assertion.
const chatGiftBodyMax = 16 << 10

// chatGiftDrop — POST /api/chat/groups/{groupID}/gifts drops a gift; POST …/gifts/challenge relays the drop as it will
// be sent, without the signature, for the challenge it is signed over.
func (a *app) chatGiftDrop(challenge bool) func(http.ResponseWriter, *http.Request, tenant) {
	lens := "/v1/chat/groups/{groupID}/gifts"
	if challenge {
		lens += "/challenge"
	}
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		path, ok := chatLensPath(w, r, lens)
		if !ok {
			return
		}
		var in struct {
			TotalMinor     int64           `json:"total_minor"`
			Currency       string          `json:"currency"`
			Shares         int             `json:"shares"`
			ExpiresAt      string          `json:"expires_at"`
			AccountID      string          `json:"account_id"`
			Note           string          `json:"note"`
			IdempotencyKey string          `json:"idempotency_key"`
			Assertion      json.RawMessage `json:"assertion,omitempty"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, chatGiftBodyMax)).Decode(&in); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}
		if challenge {
			in.Assertion = nil
		}
		// UPSTREAM-BINDS-ONLY lensChatGiftDropBody: funding
		body, _ := json.Marshal(in)
		a.chatRelay(w, r, t, http.MethodPost, path, lens, body)
	}
}
