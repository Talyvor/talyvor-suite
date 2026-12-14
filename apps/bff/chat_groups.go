package main

// chat_groups.go — B68.84: Talyvor Chat's groups, admins, invite links and agents for the phone (talyvor-mobile
// B68.43), through to Lens's routes of the same shape (Lens B68.39 and B68.85, cmd/lens/chat_groups_handler.go and
// chat_group_invites_handler.go):
//
//	GET    /api/chat/groups/{groupID}?device_id=                 the chat's sealed name and picture, its people and roles
//	GET    /api/chat/groups/{groupID}/devices?device_id=         its live member devices
//	GET    /api/chat/groups/{groupID}/events?device_id=&after=   who joined, left or became admin
//	POST   /api/chat/groups/{groupID}/roles                      {"device_id","person","role"}: an admin makes one
//	PUT    /api/chat/groups/{groupID}/profile                    {"device_id","name","picture"}: sealed, up to 128 KB
//	POST   /api/chat/groups/{groupID}/agents                     {"device_id","agent_id","who_may_ask"}: the owner adds their agent
//	PUT    /api/chat/groups/{groupID}/agents/{agentID}           {"device_id","who_may_ask"}: B68.103, an admin approves an
//	                                                             agent for everyone or its owner only (Lens B68.102)
//	POST   /api/chat/groups/{groupID}/invites                    {"device_id","days","uses"}: an invite link
//	GET    /api/chat/groups/{groupID}/invites?device_id=         the chat's live links, without their tokens
//	DELETE /api/chat/groups/{groupID}/invites/{inviteID}?device_id=
//	GET    /api/chat/groups/{groupID}/join-requests?device_id=   asks to join
//	POST   /api/chat/groups/{groupID}/join-requests/{requestID}/decline {"device_id"}
//	POST   /api/chat/invites/open                                {"token"}: what a link opens onto
//	POST   /api/chat/invites/join                                {"token"}: ask to join through it
//
// As B68.71's routes (chat_devices.go): the person's own session only, the device's session token up as it was sent,
// the body byte for byte, Lens's answer as it is (its 503 too, as the call routes), and only the route's pattern in a
// log line. An invite token travels only in a body, so it never reaches a log line or an address.

// chatProfileBodyMax is Lens's cap on a chat's sealed name and picture.
const chatProfileBodyMax = 128 << 10
