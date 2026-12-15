package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// authz_population_test.go — EVERY MOUNTED ROUTE REFUSES AN ANONYMOUS READ, OR IS CLASSIFIED
// PUBLIC WITH A REASON. The third leg of the completeness family, and the one that was missing.
//
// ── THE DEFECT THIS FILE EXISTS FOR, MEASURED RATHER THAN REASONED ───────────
//
// Two of this package's three sweeps already take their population from the ROUTER:
//
//	sameorigin_test.go#TestEveryMutatingRoute_IsGuardedOrExplicitlyExempt   every mounted pattern,
//	                                                                       every unsafe method
//	leaksweep_population_test.go#TestLeakSweep_CoversEveryMountedGETRoute   every mounted pattern,
//	                                                                       GET, searched for secrets
//
// The claim "these routes sit behind requireSession" had no such instrument. It rested on
// HAND-WRITTEN per-route lists — products_test.go#TestProductRoutesRequireSession names TWO
// endpoints, TestDocsIdRoutesRequireSession four, track_test.go#TestTrackIdRoutesRequireSession
// four — which is exactly the shape mountedPatterns() was introduced to replace, one leg later.
//
// MEASURED at 300fd5b on the real tree, not read
// (`~/talyvor-queue/w11-authzpopulation-controls-9d2b.py`; every mutation anchor-count-asserted
// before the edit, restored in a `finally` and verified back by sha256, `git status` asserted,
// verdicts read from `--- FAIL:` lines over the whole package):
//
//	M1  a NEW route mounted with no require* wrapper, ANY method, answering tenant-shaped JSON
//	    → CAUGHT, by the Origin sweep. Not because it is unauthenticated — because it ACCEPTS a
//	    write. The catch is a side effect of a different question.
//	M1b THE HOLE: the same route made GET-ONLY (405 on anything else) → rc=0, NOTHING FAILED.
//	    An anonymous GET got 200 and a body. The write half is covered, the read half is not.
//	M0  and the trap that made the first control worthless, recorded rather than quietly fixed:
//	    mounting the probe as `a.wsProxyFixed(...)` also passed — because wsProxyFixed requires
//	    the session ITSELF. A control that mutates through a helper carrying the property under
//	    test proves nothing. The mutation has to be a RAW handler, which is what the realistic
//	    rot looks like: a route added straight onto the mux with the wrapper forgotten.
//
// ⚠ IT PASSED ON ITS FIRST RUN, WHICH IS ALSO WHAT A GUARD THAT CANNOT FAIL LOOKS LIKE. So every
// branch of it has its own control, and every verdict is read from the FAILING TEST NAME rather
// than from the package's exit code (same script, 8/8):
//
//	P1  M1b restored → this test REDS naming /api/probe9d2b, and it is the ONLY newly-failing
//	    test in the package, so the catch is this file's and not a neighbour's.
//	P2  /api/members regressed to a hand-rolled proxy with no session check → REDS naming the
//	    route AND naming the TRACK upstream it reached, so the credentialed-call assertion at the
//	    bottom is armed rather than decorative. (Seven other tests red too — a real route losing
//	    its tenancy breaks a lot. That is why P1 exists: the NEW-route case is the one only this
//	    file sees.)
//	P3  the route SCAN blinded — `a.mux.` split from `HandleFunc(` across a line, so the regex
//	    matches none of the 40 mount sites while the router still mounts every one → the
//	    POPULATION FLOOR reds. The Origin sweep's and both leak sweeps' floors red on the same
//	    mutation, which is what a shared premise going dark should look like.
//	P4  /api/context listed in publicReadRoutes while it still refuses → the STALE branch reds.
//	P5  ordinary growth — a new route WITH requireSession → GREEN. It is a rule, not a snapshot.
//	P6  BLINDING — this file deleted, M1b's defect present → rc=0, NOT CAUGHT. Nothing else in
//	    this package was watching.
//	P7  a route mounted in version.go → TestRouteMountsLiveInLensGoAlone reds naming the file.
//
// ── WHAT THIS ASKS, AND WHAT IT DOES NOT ─────────────────────────────────────
//
// It drives GET with NO session cookie at every pattern the router mounts and requires 401 or
// 403 — or an entry in publicReadRoutes with the reason it is public. A 405 is neither: the
// route has no read surface to leak, so it is counted and skipped rather than excused.
//
// The second direction keeps the table honest: a pattern listed public that now REFUSES fails
// as stale, so a reason cannot outlive the thing it described. That is `awaiting.ts`'s rule and
// check-audit-reach.mjs's, in Go.
//
// ⚠ LIMITS, STATED HERE RATHER THAN LEFT TO BE DISCOVERED:
//   - It asks whether a route ANSWERS an anonymous reader, not whether an authenticated reader
//     is scoped to their own tenant. That is tenant_boundary_test.go's question and this is not
//     a substitute for it.
//   - It drives GET only. HEAD/OPTIONS are Go's mux defaults on the same handler.
//     ⚠ THIS LINE USED TO HAND THE UNSAFE METHODS TO THE ORIGIN SWEEP, AND THAT WAS A FALSE
//     STATEMENT ABOUT WHAT THAT SWEEP ASKS. The Origin sweep asks whether a write route checks
//     the ORIGIN HEADER; it never asks whether one checks the SESSION. Nothing did, and
//     /api/pooling was measurably open to a gate deletion no test in the package could see —
//     see TestEveryMountedRoute_RefusesAnonymousWrite at the bottom of this file, which now
//     owns that half.
//   - ⚠ AND ITS 405 BRANCH IS AN ESCAPE HATCH, NOT MERELY A GAP: removing a write-only route's
//     auth wrapper turns that route's anonymous GET from a 401 into the 405 counted below as
//     "no read surface", so the defect enters through the branch that excuses it.
//   - The refusal is asserted as a STATUS. A route that 401s and streams a body anyway would
//     pass here — assertNoSecretLeak is the sweep that reads bodies.

// publicReadRoutes — patterns that answer an anonymous GET on purpose, each with the reason.
//
// A reason is a claim about the product, checkable by reading the file named in it. The day it
// stops being true, the STALE direction below is what makes someone delete the line.
var publicReadRoutes = map[string]string{
	"/.well-known/oauth-protected-resource": "B40.6 — RFC 9728 metadata an assistant reads before anyone has signed in: " +
		"which server signs people in for /mcp, and nothing per-person — oauth_test.go asserts what it carries",
	"/.well-known/oauth-protected-resource/mcp": "B40.6 — the same RFC 9728 document at the path the 401's resource_metadata names",
	"/.well-known/oauth-authorization-server": "B40.6 — RFC 8414 metadata: the endpoint addresses an assistant needs " +
		"before it can sign anyone in — oauth_test.go asserts them",
	"/.well-known/openai-apps-challenge": "B52.8 — the token ChatGPT's directory reads to prove the domain is Talyvor's, " +
		"from a setting and nothing per-person; unset it is a 404 — connect_directory_test.go asserts both",
	"/oauth/authorize": "B40.6 — where an assistant sends the person. Signed out it redirects to /signin and back; " +
		"an unknown client is told so on a page before any session is looked at (the 400 here) — oauth_test.go owns both",
	"/api/version": "the version surface is deliberately unauthenticated so an operator can " +
		"identify a deployment before signing in — version_test.go asserts the 200 and the reason",
	"/healthz": "B28.211 — the container probe; a kubelet or load balancer has no session. It says " +
		"only that the process routes requests — spa_fallback_test.go asserts the 200 and the body",
	"/api/pricing": "B5.2 — the price list for a buyer with no account: the public Lens peg and the " +
		"top-up range, nothing per-workspace — pricing_test.go asserts the 200 and what it carries",
	"/auth/me": "the session PROBE. It must answer without a session; that is the whole point — " +
		"`{authenticated:false}` is how the app learns to render the signed-out shell",
	"/auth/": "B61.29 — no route: any /auth/ path nothing else serves (Google sign-in's among them) answers 404 " +
		"and reaches nothing — b6129_no_google_test.go",
	"/auth/synthetic": "B17.2 — the synthetic sign-in, which by definition runs before any session " +
		"exists. It needs the operator key instead (401 without it) and answers 404 while " +
		"LENS_SYNTHETIC_KEY is unset, as here; synthetic_test.go owns both refusals",
	"/auth/synthetic/mobile": "B57.86 — the phone's synthetic sign-in, the same check as /auth/synthetic answered " +
		"with a Bearer session; the same 401 without the key and 404 while LENS_SYNTHETIC_KEY is unset — " +
		"synthetic_test.go runs every /auth/synthetic refusal against it too",
	"/api/public/boards/{token}": "B27.30 — the read-only issue board a workspace owner published as a " +
		"link; a stranger opens it signed out. The token is the credential, checked for shape before " +
		"any dial, and Track is called with no gateway secret — track_boards_test.go owns both",
	"/api/public/chats/{token}": "B28.127 — a chat its person shared as a link; a stranger reads it " +
		"signed out. The token is the credential, checked for shape before any dial, and Lens is " +
		"called with no credential — chat_shares_test.go owns both",
	"/share/{token}": "B28.127 — the page a shared chat's link opens, signed out: the SPA shell, " +
		"answered 404 once Lens no longer holds the link — chat_shares_test.go owns both",
	"/api/public/plans/{token}": "B69.29 — a plan its owner shared as a link; a person outside Talyvor reads it " +
		"signed out. The token is the credential, checked for shape before any dial, Lens is called with no " +
		"credential, and only the fields the page draws are passed on — plan_shares_test.go owns all three",
	"/plan/{token}": "B69.29 — the page a shared plan's link opens, signed out: the SPA shell, answered 404 once " +
		"the owner switches the link off — plan_shares_test.go owns both",
	"/api/public/docs/{token}": "B28.447 — a Docs page its admin shared as a link; a stranger reads it " +
		"signed out. The token is the credential, checked for shape before any dial, and Docs is " +
		"called with no gateway secret and no identity — docs_share_test.go owns both",
	"/api/public/pay/{token}": "B30.97 — an invoice's pay page; its payer has no account here and opens the link " +
		"signed out. The token is the credential, checked for shape before any dial, and Lens is called with no " +
		"credential — money_invoices_test.go owns both",
	"/api/public/crypto-requests/{rid}": "B48.26 — what a request to be paid shows on the page its shared link opens; " +
		"its payer may have no account here and opens it signed out. The id is the link, checked for shape before any " +
		"dial, Lens is called with no credential and answers only what to pay, where and whether it is due — " +
		"agent_wallet_moves_test.go owns all three",
	"/docs/s/{token}": "B28.447 — the page a Docs share link opens, signed out: the SPA shell, " +
		"answered 404 for a link Docs refuses — docs_share_test.go owns both",
	"/canvas": "B28.454 — the chat canvas's empty page, which draws only the HTML the app posts it; " +
		"it holds nothing of anyone's — security_headers_test.go asserts its policy",
	"/robots.txt": "B67.4 — a search engine reads it signed out; fixed text naming no one's data — " +
		"site_files_test.go asserts what it carries",
	"/sitemap.xml": "B67.4 — a search engine reads it signed out; the public pages only — " +
		"site_files_test.go asserts it lists no signed-in route",
	"/": "the SPA shell. It has to load before anyone can sign in; spa_fallback_test.go owns " +
		"what it serves and spa_cache_test.go how it is cached. 404 in tests — no bundle is built",
}

// TestEveryMountedRoute_RefusesAnonymousRead is the completeness check the "requires a session"
// claim never had: the population is the router's, so a route mounted tomorrow is asked the
// question the moment it exists.
func TestEveryMountedRoute_RefusesAnonymousRead(t *testing.T) {
	// Configured upstreams on purpose: with Track and Docs unconfigured, a product route answers
	// 503 whether or not it checks the session, and a 503 would read as a refusal it is not.
	track := newCaptureUpstream(t, `[{"id":"ws-t1"}]`)
	docs := newCaptureUpstream(t, `[{"id":"sp-1"}]`)
	a, _ := productApp(t, track, docs)

	patterns := mountedPatterns(t)
	// A floor on the POPULATION, as a literal — never len() of something this test also reads.
	// A scan that reads nothing satisfies every assertion below vacuously.
	if len(patterns) < 20 {
		t.Fatalf("mounted patterns found = %d, want at least 20 — the route-table scan read almost "+
			"nothing, so every 'refuses anonymous' answer below is unsafe", len(patterns))
	}

	refused, noReadSurface := 0, 0
	var open, stale []string
	for _, pat := range patterns {
		path := regexp.MustCompile(`\{[^}]*\}`).ReplaceAllString(pat, "x1")
		rec := httptest.NewRecorder()
		// No cookie jar, no Authorization header: this is a stranger with the address.
		a.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))

		isRefusal := rec.Code == http.StatusUnauthorized || rec.Code == http.StatusForbidden
		why, classified := publicReadRoutes[pat]

		switch {
		case rec.Code == http.StatusMethodNotAllowed:
			// No read surface at all — nothing to leak, and not a public read either.
			noReadSurface++
			if classified {
				stale = append(stale, pat+" is listed public but answers 405 to GET — it has no read "+
					"surface; delete the entry ("+why+")")
			}
		case isRefusal:
			refused++
			if classified {
				stale = append(stale, pat+" is listed public but REFUSES an anonymous GET ("+
					strconv.Itoa(rec.Code)+"). The reason stopped being true: "+why)
			}
		case classified:
			// Answered a stranger, and says why in the table.
		default:
			body := strings.TrimSpace(rec.Body.String())
			if len(body) > 90 {
				body = body[:90] + "…"
			}
			open = append(open, "GET "+pat+" answered a request with NO session: "+
				strconv.Itoa(rec.Code)+" "+body)
		}
	}

	// The probe must find refusals to check. A literal, never len(patterns) minus the table —
	// a floor measured from the thing it protects passes at zero.
	if refused < 25 {
		t.Fatalf("routes that refused an anonymous GET = %d, want at least 25 — the sweep reached "+
			"almost nothing, so its silence below means nothing", refused)
	}
	if noReadSurface < 1 {
		t.Errorf("routes answering 405 to GET = %d, want at least 1 (/auth/logout is POST-only) — "+
			"the 405 branch is the one that excuses a route from this rule and nothing exercised it",
			noReadSurface)
	}

	if len(open) > 0 {
		sort.Strings(open)
		t.Errorf("route(s) that serve a stranger — wrap the handler in requireSession/requireTenant/"+
			"requireOperator, or add the pattern to publicReadRoutes with the reason it is public:\n  %s",
			strings.Join(open, "\n  "))
	}
	if len(stale) > 0 {
		sort.Strings(stale)
		t.Errorf("publicReadRoutes entr(ies) that stopped being true — delete them:\n  %s",
			strings.Join(stale, "\n  "))
	}

	// The flip side of the status rule, and the one that would survive a handler that refused
	// with the wrong code: no anonymous request may reach a product upstream, where the BFF
	// attaches the gateway secret server-side.
	if track.headers != nil {
		t.Errorf("an anonymous request reached the TRACK upstream at %q — the gateway secret is "+
			"attached server-side, so this is a credentialed call made for a stranger", track.path)
	}
	if docs.headers != nil {
		t.Errorf("an anonymous request reached the DOCS upstream at %q — same argument", docs.path)
	}
}

// TestRouteMountsLiveInLensGoAlone — mountedPatterns() reads lens.go and nothing else, so every
// completeness claim in this package (this file's, the Origin sweep's, the leak sweep's) rests on
// the premise that lens.go is where routes are mounted. That premise is checked here rather than
// assumed: a route mounted from any other file is invisible to all three at once.
func TestRouteMountsLiveInLensGoAlone(t *testing.T) {
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	mount := regexp.MustCompile(`\.mux\.Handle(?:Func)?\(`)
	scanned := 0
	var elsewhere []string
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") {
			continue
		}
		scanned++
		src, err := os.ReadFile(filepath.Join(".", name))
		if err != nil {
			t.Fatal(err)
		}
		if n := len(mount.FindAllIndex(src, -1)); n > 0 && name != "lens.go" {
			elsewhere = append(elsewhere, name+" mounts "+strconv.Itoa(n)+" route(s)")
		}
	}
	// A floor on the scan itself: an empty directory listing would agree with "only lens.go
	// mounts routes" for the wrong reason.
	if scanned < 8 {
		t.Fatalf("production .go files scanned = %d, want at least 8 — this scan stopped seeing the "+
			"package, so its verdict is about nothing", scanned)
	}
	if len(elsewhere) > 0 {
		sort.Strings(elsewhere)
		t.Errorf("route(s) mounted outside lens.go — mountedPatterns() reads lens.go alone, so these "+
			"are invisible to this file, the Origin sweep AND the leak sweep at the same time. Move "+
			"them, or widen mountedPatterns() and re-run all three:\n  %s", strings.Join(elsewhere, "\n  "))
	}
}

// publicWriteRoutes — patterns that answer an anonymous UNSAFE method with something other than
// a refusal, each with the reason. Same contract as publicReadRoutes: a reason is a claim about
// the product, and the stale direction below deletes it the day it stops being true.
var publicWriteRoutes = map[string]string{
	"/oauth/authorize": "B40.6 — the consent screen's answer. It needs the session that saw the screen and its one-time " +
		"consent id, so with no session it answers 400 and grants nothing — oauth_test.go owns it",
	"/oauth/register": "B40.6 — RFC 7591 registration, called by an assistant's server before any person has signed in; " +
		"it creates a public client that can do nothing until a person consents",
	"/oauth/token": "B40.6 — called by an assistant's server; the PKCE verifier or the refresh token is the credential",
	"/api/public/signin/wait": "B68.89 — the Sign in with Talyvor page a site sent the browser to, waiting while the person " +
		"approves on their phone. The request id and its wait token are the credential, checked for shape before any dial, and " +
		"Lens is called with no credential — signin_sites_test.go owns both",
	"/oauth/revoke": "B40.6 — RFC 7009: holding a token is the proof needed to end it, and an unknown token is answered " +
		"200 so the endpoint tells a caller nothing — oauth_test.go asserts a revoked token is refused",
	"/": "the SPA fallback. There is no handler behind an unsafe method here — the router " +
		"answers 404 and nothing is reached, so there is no session to require",
	"/auth/": "B61.29 — no route: any /auth/ path nothing else serves (Google sign-in's among them) answers 404 " +
		"and reaches nothing — b6129_no_google_test.go",
	"/auth/phone/start": "B61.25 — the phone door, before any session exists: it asks Lens to text a code and is limited " +
		"per address by the BFF and by Lens; b6125_phone_signin_test.go owns it",
	"/auth/phone/finish": "B61.25 — the texted code is its credential; a wrong one opens nothing — b6125_phone_signin_test.go",
	"/auth/phone/signin": "B61.25 — the check from a right code plus the person's passcode, checked by Lens, are its credential; " +
		"without them it answers 400 and signs nobody in — b6125_phone_signin_test.go",
	"/auth/phone/join": "B61.25 — the check from a right code for a number nobody holds is its credential; without one it " +
		"answers 400 — b6125_phone_signin_test.go",
	"/auth/passkey/challenge": "B61.25 — a key sign-in starts before any session exists; the challenge opens nothing by itself",
	"/auth/passkey/finish": "B61.25 — the key's answer, verified by Lens, is its credential; a wrong or replayed one answers " +
		"4xx — b6125_phone_signin_test.go",
	"/auth/passcode/replace": "B61.108 — a forgotten passcode, before any session exists: the check from a right code plus a " +
		"key sign-in of the same person, both verified by Lens, are its credential; either alone sets nothing — " +
		"b61108_passcode_replace_test.go",
	"/auth/synthetic": "B17.2 — the synthetic sign-in, which by definition runs before any session " +
		"exists. It needs the operator key instead (401 without it) and answers 404 while " +
		"LENS_SYNTHETIC_KEY is unset, as here; synthetic_test.go owns both refusals",
	"/auth/synthetic/mobile": "B57.86 — the phone's synthetic sign-in, the same check as /auth/synthetic answered " +
		"with a Bearer session; the same 401 without the key and 404 while LENS_SYNTHETIC_KEY is unset — " +
		"synthetic_test.go runs every /auth/synthetic refusal against it too",
	"/auth/logout": "session teardown, which cannot require the session it is tearing down. " +
		"503 here only because this fixture has no sign-in (a.auth is nil); " +
		"logout_test.go owns what it does when one exists",
	"/api/waitlist": "B44.1 — talyvor.com's waitlist, joined by a visitor who has no account. It stores one email in " +
		"Lens and nothing else, 5 tries an hour per IP; reading it back (GET) needs the operator — waitlist_test.go owns both",
	"/api/public/pay/{token}/card": "B30.97 — the pay page's card button: the payer, signed out, asks Lens for a " +
		"Stripe test-mode Checkout for what the invoice is due. The token is the credential, checked for shape " +
		"before any dial; Lens is called with no credential and only it decides what is due — money_invoices_test.go owns both",
}

// TestEveryMountedRoute_RefusesAnonymousWrite — the same question as its GET sibling above,
// asked with the methods that SPEND.
//
// ── THE HOLE IT CLOSES, MEASURED ONE MUTATION AT A TIME ──────────────────────
//
// The GET sweep's own stated limit is "it drives GET only", handing the unsafe methods to the
// Origin sweep. But the Origin sweep asks about the ORIGIN header, not about the session — so
// the question "does this write route refuse a stranger" was asked by nobody except hand-written
// per-route tests, and those are the shape mountedPatterns() exists to replace.
//
// ⚠ WORSE THAN A GAP: THE GET SWEEP'S 405 BRANCH EXCUSES EXACTLY THIS DEFECT. It counts a route
// that answers 405 to an anonymous GET as "no read surface" and moves on — and removing a
// write-only route's auth wrapper is PRECISELY what turns that route's anonymous GET from a 401
// into that 405. The defect walks into the excused bucket on its way in.
//
// MEASURED at fc3c0e7 by removing each write-only route's gate ALONE and reading the failing
// test NAMES out of the whole package:
//
//	/api/lxc/checkout   → caught by TestCheckoutRequiresSession
//	/api/lens/convert   → caught by TestConvert_RequiresASession
//	/api/keys/{id}      → caught by TestRevokeRequiresSession
//	/api/pooling        → NOTHING FAILED. An anonymous POST reached the handler's own body
//	                     validation (400 `cache_poolable (boolean) required`) — the handler RAN
//	                     for a stranger, and the workspace's cache-pooling choice is an economics
//	                     setting. Three companions and a hole is what a hand-maintained list is.
//	/api/docs/ai/ask    → NOTHING FAILED either, but that route still fails closed: three layers
//	                     answer a byte-identical 401. See TestDocsAsk_RequiresASession.
//
// ⚠ NO Origin HEADER, AND THAT IS THE OPPOSITE OF AN OVERSIGHT — IT IS THE TRAP THIS SWEEP CAME
// CLOSEST TO FALLING INTO. sameOriginWriteAllowed compares `Origin` against cfg.publicBaseURL,
// which productApp leaves EMPTY, so a browser-shaped `Origin: https://app.talyvor.com` is
// refused 403 BY THE ORIGIN RULE before any session check runs. The first version of this sweep
// sent one and measured 123/123 "refused" — a perfect score produced entirely by the wrong
// guard, and it would have stayed perfect with every session check in the BFF deleted. A
// refusal is only evidence for the rule that actually produced it.
func TestEveryMountedRoute_RefusesAnonymousWrite(t *testing.T) {
	track := newCaptureUpstream(t, `[{"id":"ws-t1"}]`)
	docs := newCaptureUpstream(t, `[{"id":"sp-1"}]`)
	a, _ := productApp(t, track, docs)

	patterns := mountedPatterns(t)
	// A floor on the POPULATION, as a literal — never len() of something this test also reads.
	if len(patterns) < 20 {
		t.Fatalf("mounted patterns found = %d, want at least 20 — the route-table scan read almost "+
			"nothing, so every 'refuses anonymous' answer below is unsafe", len(patterns))
	}

	refused, noWriteSurface := 0, 0
	var open, stale []string
	for _, pat := range patterns {
		path := regexp.MustCompile(`\{[^}]*\}`).ReplaceAllString(pat, "x1")
		patRefused := 0
		for _, m := range []string{http.MethodPost, http.MethodPatch, http.MethodDelete} {
			rec := httptest.NewRecorder()
			// No cookie jar, no Authorization header: a stranger with the address, spending.
			req := httptest.NewRequest(m, path, strings.NewReader(`{}`))
			req.Header.Set("Content-Type", "application/json")
			a.ServeHTTP(rec, req)

			_, classified := publicWriteRoutes[pat]
			switch {
			case rec.Code == http.StatusUnauthorized || rec.Code == http.StatusForbidden:
				refused++
				patRefused++
			case rec.Code == http.StatusMethodNotAllowed:
				// ⚠ COUNTED AND SKIPPED, NOT EXCUSED — and note this is the INVERSE of the GET
				// sweep's 405 branch. There, 405 means "no read surface to leak". Here it can
				// only be reached by a route whose method check answered BEFORE any session
				// check, which for a write route is the defect itself; the only patterns that
				// reach it today are the public reads refusing an unsafe method, which have no
				// session to require in the first place.
				noWriteSurface++
			case classified:
				// Answered a stranger, and says why in the table.
			default:
				body := strings.TrimSpace(rec.Body.String())
				if len(body) > 90 {
					body = body[:90] + "…"
				}
				open = append(open, m+" "+pat+" answered a request with NO session: "+
					strconv.Itoa(rec.Code)+" "+body)
			}
		}
		if _, classified := publicWriteRoutes[pat]; classified && patRefused > 0 {
			stale = append(stale, pat+" is listed in publicWriteRoutes but REFUSES an anonymous "+
				"write. The reason stopped being true: "+publicWriteRoutes[pat])
		}
	}

	// The probe must find refusals to check. A literal, never len(patterns)×3 minus the table.
	if refused < 90 {
		t.Fatalf("route/method pairs that refused an anonymous write = %d, want at least 90 — the "+
			"sweep reached almost nothing, so its silence below means nothing", refused)
	}
	if noWriteSurface < 1 {
		t.Errorf("pairs answering 405 = %d, want at least 1 (the public reads refuse unsafe "+
			"methods) — the branch that skips a pair is the one nothing exercised", noWriteSurface)
	}

	if len(open) > 0 {
		sort.Strings(open)
		t.Errorf("route(s) that let a stranger WRITE — wrap the handler in requireSession/"+
			"requireTenant/requireOperator, or add the pattern to publicWriteRoutes with the "+
			"reason it is public:\n  %s", strings.Join(open, "\n  "))
	}
	if len(stale) > 0 {
		sort.Strings(stale)
		t.Errorf("publicWriteRoutes entr(ies) that stopped being true — delete them:\n  %s",
			strings.Join(stale, "\n  "))
	}

	// The flip side of the status rule: no anonymous write may reach a product upstream, where
	// the BFF attaches the gateway secret server-side.
	if track.headers != nil {
		t.Errorf("an anonymous write reached the TRACK upstream at %q — the gateway secret is "+
			"attached server-side, so this is a credentialed call made for a stranger", track.path)
	}
	if docs.headers != nil {
		t.Errorf("an anonymous write reached the DOCS upstream at %q — same argument", docs.path)
	}
}
