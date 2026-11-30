package main

// b61160_signup_email_test.go — B61.160: Sign up proves the person's email with a code, as well as the phone's, before
// its account opens, through the real BFF over TLS against the door suite's Lens and findingLens (Lens B61.32's
// finding routes, where the email is the person's).

import (
	"context"
	"net/http"
	"slices"
	"testing"
)

const b61160Email = "maya@northwind.example"

// joining confirms phone and joins with a passcode through br, leaving br on a sign-up session with no account.
func (s *doorSuite) joining(br *http.Client, phone string) {
	s.t.Helper()
	check, _ := s.confirm(br, phone)
	if st, out, _ := s.post(br, "", "/auth/phone/join", map[string]string{"check": check, "passcode": "418263"}); st != http.StatusOK || out["signup_unfinished"] != true {
		s.t.Fatalf("join: %d %v", st, out)
	}
}

// In Sandbox with no sender, the code is the screen's; a right one makes the address the person's email at Lens, and
// it is never kept as a proved email, which a role is given on.
func TestB61160_SandboxEmailCodeIsShownAndMakesThePersonsEmail(t *testing.T) {
	s, f := startFindingSuite(t)
	br := s.browser()
	s.joining(br, "+447700900161")
	person := s.door.people["+447700900161"]

	st, out, _ := s.post(br, "", signupEmailCodePath, map[string]string{"email": " Maya@Northwind.example "})
	code, _ := out["sandbox_code"].(string)
	if st != http.StatusOK || out["sandbox"] != true || out["sent"] != false || len(code) != 6 || out["email"] != b61160Email {
		t.Fatalf("email code: %d %v", st, out)
	}
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	if st, out, _ := s.post(br, "", signupEmailCheckPath, map[string]string{"email": b61160Email, "code": wrong}); st != http.StatusBadRequest || out["reason"] != "wrong_code" {
		t.Fatalf("a wrong code: %d %v", st, out)
	}
	f.mu.Lock()
	told := len(f.bodies)
	f.mu.Unlock()
	if told != 0 {
		t.Fatalf("Lens was told an email before its code was right: %v", f.bodies)
	}
	if st, out, _ := s.post(br, "", signupEmailCheckPath, map[string]string{"email": b61160Email, "code": code}); st != http.StatusOK || out["email"] != b61160Email {
		t.Fatalf("the right code: %d %v", st, out)
	}
	if got := f.last(t); got["person_id"] != person.id || got["email"] != b61160Email {
		t.Fatalf("Lens's finding change: %v, want the person's %s with %s", got, person.id, b61160Email)
	}
	proved, err := s.app.provedEmails(context.Background(), person.identity)
	if err != nil || len(proved) != 0 {
		t.Fatalf("a code shown on the screen proved %v (%v), which a role would be given on", proved, err)
	}
	// Used once.
	if st, _, _ := s.post(br, "", signupEmailCheckPath, map[string]string{"email": b61160Email, "code": code}); st != http.StatusBadRequest {
		t.Fatalf("the same code twice: %d", st)
	}
}

// With a sender, the code goes by email and never to the screen, and a right one proves the address too.
func TestB61160_MailedEmailCodeProvesTheAddress(t *testing.T) {
	s, f := startFindingSuite(t)
	m := &testMailer{refuseOnce: map[string]bool{}, refuse: map[string]bool{}, tried: map[string]int{}}
	s.app.mail = m
	br := s.browser()
	s.joining(br, "+447700900162")
	person := s.door.people["+447700900162"]

	st, out, _ := s.post(br, "", signupEmailCodePath, map[string]string{"email": b61160Email})
	if _, leaked := out["sandbox_code"]; st != http.StatusOK || out["sent"] != true || leaked {
		t.Fatalf("email code: %d %v", st, out)
	}
	code := codeMailedTo(t, m, b61160Email)
	if st, out, _ := s.post(br, "", signupEmailCheckPath, map[string]string{"email": b61160Email, "code": code}); st != http.StatusOK {
		t.Fatalf("the mailed code: %d %v", st, out)
	}
	if got := f.last(t); got["person_id"] != person.id || got["email"] != b61160Email {
		t.Fatalf("Lens's finding change: %v", got)
	}
	if proved, err := s.app.provedEmails(context.Background(), person.identity); err != nil || !slices.Contains(proved, b61160Email) {
		t.Fatalf("a mailed code did not prove the address: %v (%v)", proved, err)
	}
}

// Only a sign-up session asks: a stranger is told to sign in, and a session with its account is told sign-up is done.
func TestB61160_OnlyASignupSessionAsks(t *testing.T) {
	s, _ := startFindingSuite(t)
	if st, _, _ := s.post(s.browser(), "", signupEmailCodePath, map[string]string{"email": b61160Email}); st != http.StatusUnauthorized {
		t.Fatalf("a stranger asked for a code: %d", st)
	}
	br := s.browser()
	s.join(br, "+447700900163", "418263")
	if st, out, _ := s.post(br, "", signupEmailCodePath, map[string]string{"email": b61160Email}); st != http.StatusConflict || out["reason"] != "signup_finished" {
		t.Fatalf("a session with its account asked for a sign-up code: %d %v", st, out)
	}
}
