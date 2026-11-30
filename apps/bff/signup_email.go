package main

// signup_email.go — B61.160: Sign up asks the person's real name and email, and proves the email with a code, as well
// as the phone code. Only a sign-up session (joining, phone_signin.go) reaches these, before its account opens:
//
//	POST /auth/signup/email/code  {email}        a code for the address: mailed, or in Sandbox shown on the screen
//	POST /auth/signup/email/check {email, code}  a right code: the address is the person's email at Lens
//
// THE SAME CODES AS A ROLE'S EMAIL (workspace_roles.go): six digits, roleCodeLife, roleCodeTries, at most one per
// roleCodeGap and roleCodesAnHour an hour to one person and to one address, the hour shared with the role codes. A
// sign-up code is kept under "signup:"+sub, so the role check never takes one.
//
// IN SANDBOX NO EMAIL IS SENT WHEN THIS BFF HAS NO SENDER, as no text is: when Lens said the phone's code came from its
// Sandbox sender (the check's sandbox, kept on the session), the code is answered for the screen to show under the
// Sandbox label. Such a code proves nothing about who reads the address, so the address it checks becomes the person's
// email at Lens (Lens refuses one another person gave) but is never kept as a proved email, the proof a role is given
// on. A code that was mailed proves both.

import (
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"
)

const (
	signupEmailCodePath  = "/auth/signup/email/code"
	signupEmailCheckPath = "/auth/signup/email/check"
)

// signupCodeKey is where a sign-up session's code waits in roleProofs.codes: never the key a role code waits under.
func signupCodeKey(sub string) string { return "signup:" + sub }

// signupSession is the sign-up session of the request, or an answer saying why there is none. True if it is one.
func (a *app) signupSession(w http.ResponseWriter, r *http.Request) (session, bool) {
	_, s, ok := a.personSession(w, r)
	if !ok {
		return session{}, false
	}
	if !s.joining || s.sub == "" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Your sign-up is finished. Change your email in Settings.", "reason": "signup_finished"})
		return session{}, false
	}
	return s, true
}

// handleSignupEmailCode — POST {"email"}: a code for the address, mailed, or in Sandbox answered for the screen.
func (a *app) handleSignupEmailCode(w http.ResponseWriter, r *http.Request) {
	if a.doorUnavailable(w, r) {
		return
	}
	s, ok := a.signupSession(w, r)
	if !ok {
		return
	}
	var in struct {
		Email string `json:"email"`
	}
	if !a.decodeDoor(w, r, &in) {
		return
	}
	email := roleEmail(in.Email)
	shown := a.mail == nil && s.doorSandbox
	switch {
	case email == "":
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Enter one email address.", "reason": "email_needed"})
		return
	case a.mail == nil && !shown:
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "Talyvor can’t send a code by email just now.", "reason": "email_unavailable"})
		return
	}
	code, err := sixDigits()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "entropy unavailable"})
		return
	}
	now := time.Now()
	key := signupCodeKey(s.sub)
	a.roles.mu.Lock()
	if a.roles.codes == nil {
		a.roles.codes, a.roles.sent = map[string]roleCode{}, map[string][]time.Time{}
	}
	a.roles.dropPastHour(now)
	bySub, byEmail := a.roles.lastHour("sub:"+s.sub, now), a.roles.lastHour("email:"+email, now)
	if len(bySub) >= roleCodesAnHour || len(byEmail) >= roleCodesAnHour {
		a.roles.mu.Unlock()
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "Too many codes asked for. Try again in an hour.", "reason": "too_many_codes"})
		return
	}
	if len(bySub) > 0 && now.Sub(bySub[len(bySub)-1]) < roleCodeGap {
		a.roles.mu.Unlock()
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "Wait a moment before asking for another code.", "reason": "code_wait"})
		return
	}
	a.roles.sent["sub:"+s.sub] = append(bySub, now)
	a.roles.sent["email:"+email] = append(byEmail, now)
	a.roles.codes[key] = roleCode{email: email, hash: sha256.Sum256([]byte(code)), expires: now.Add(roleCodeLife), shown: shown}
	a.roles.mu.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	if shown {
		writeJSON(w, http.StatusOK, map[string]any{"sent": false, "email": email, "sandbox": true, "sandbox_code": code})
		return
	}
	if err := a.mail.send(r.Context(), email, roleCodeSubject, roleCodeMail(code)); err != nil {
		log.Printf("bff: a sign-up email code for sub=%s was not sent: %v", s.sub, err)
		a.roles.mu.Lock()
		delete(a.roles.codes, key)
		a.roles.mu.Unlock()
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "That email didn’t send. Try again.", "reason": "email_not_sent"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": true, "email": email, "sandbox": false})
}

// handleSignupEmailCheck — POST {"email", "code"}: a right code makes the address the person's email at Lens, and a
// mailed one keeps it as proved too.
func (a *app) handleSignupEmailCheck(w http.ResponseWriter, r *http.Request) {
	if a.doorUnavailable(w, r) {
		return
	}
	s, ok := a.signupSession(w, r)
	if !ok {
		return
	}
	var in struct {
		Email string `json:"email"`
		Code  string `json:"code"`
	}
	if !a.decodeDoor(w, r, &in) {
		return
	}
	email, code := roleEmail(in.Email), strings.TrimSpace(in.Code)
	wrong := map[string]string{"error": "That code isn’t right, or it has run out. Ask for a new one.", "reason": "wrong_code"}
	if email == "" || code == "" {
		writeJSON(w, http.StatusBadRequest, wrong)
		return
	}
	key := signupCodeKey(s.sub)
	a.roles.mu.Lock()
	got, ok := a.roles.codes[key]
	match := false
	if ok {
		got.tries++
		h := sha256.Sum256([]byte(code))
		match = got.email == email && time.Now().Before(got.expires) && got.tries <= roleCodeTries && subtle.ConstantTimeCompare(h[:], got.hash[:]) == 1
		if match || got.tries >= roleCodeTries || !time.Now().Before(got.expires) {
			delete(a.roles.codes, key)
		} else {
			a.roles.codes[key] = got
		}
	}
	a.roles.mu.Unlock()
	if !match {
		writeJSON(w, http.StatusBadRequest, wrong)
		return
	}
	var out struct {
		Email string `json:"email"`
	}
	if err := a.lensDoor(r.Context(), "/v1/people/finding/change", map[string]any{"person_id": s.personID, "email": email}, &out); err != nil {
		var refused doorRefusal
		if errors.As(err, &refused) && refused.status == http.StatusBadRequest {
			// Lens's ErrPersonEmail: the address is not one, or another person on Talyvor gave it.
			writeJSON(w, http.StatusConflict, map[string]string{"error": "Another person on Talyvor gave this email. Use another one.", "reason": "email_taken"})
			return
		}
		writeDoorFailure(w, "sign-up email", err)
		return
	}
	if !got.shown {
		if err := a.proveEmail(r.Context(), s.sub, email); err != nil {
			log.Printf("bff: a proved email of sub=%s could not be kept: %v", s.sub, err)
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"email": email})
}
