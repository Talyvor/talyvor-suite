package main

import (
	"context"
	"net/http"
)

// chat_calls.go — B68.82: Talyvor Chat's calls, and a chat device's call and push tokens, for the phone (talyvor-mobile
// B68.51), through to Lens's routes of the same shape (Lens B68.48 and B68.49, cmd/lens/chat_calls_handler.go, and
// B68.26, chat_push_handler.go):
//
//	GET  /api/chat/calls                               whether calls are on, and where they are held
//	POST /api/chat/calls                               {"device_id","group_id"}: start a call and ring the chat
//	POST /api/chat/calls/{callID}/join                 {"device_id"}: answer it
//	POST /api/chat/calls/{callID}/end                  {"device_id"}: decline or end it
//	GET  /api/chat/groups/{groupID}/calls?device_id=   the chat's last calls, for "Missed call" lines
//	PUT  /api/chat/devices/{deviceID}/voip             {"token"}: an iPhone's PushKit token its calls ring on
//	PUT  /api/chat/devices/{deviceID}/push             {"platform","token","off"}: the device's push token
//	PUT  /api/chat/devices/{deviceID}/muted            {"groups"}: the chats the device muted
//
// As B68.71's routes (chat_devices.go): the person's own session only, the device's session token up as it was sent,
// the body byte for byte, Lens's answer as it is, and only the route's pattern in a log line. The call routes also pass
// Lens's 503 "Calls aren't on yet." on as it is, so the phone says that instead of a failure.

// Each route's body cap, Lens's own.
const (
	chatPushBodyMax  = 8 << 10
	chatMutedBodyMax = 256 << 10
)

// chatPass503Key marks a request whose route passes Lens's 503 on as it is (chatRelayWith).
type chatPass503Key struct{}

// chatCallsOff passes Lens's 503 on to the phone as it is, for a call route and B68.84's group routes.
func chatCallsOff(next func(http.ResponseWriter, *http.Request, tenant)) func(http.ResponseWriter, *http.Request, tenant) {
	return func(w http.ResponseWriter, r *http.Request, t tenant) {
		next(w, r.WithContext(context.WithValue(r.Context(), chatPass503Key{}, true)), t)
	}
}

// chatPasses503 is true on a call route or a group route (B68.84).
func chatPasses503(r *http.Request) bool {
	on, _ := r.Context().Value(chatPass503Key{}).(bool)
	return on
}
