package main

import (
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestAppPageCarriesSecurityHeaders — B28.247: an app page (a client route, answered with index.html) cannot be
// framed and names its CSP and referrer policy.
func TestAppPageCarriesSecurityHeaders(t *testing.T) {
	rec := getPath(t, newFallbackApp(t, fallbackFixture{}), "/ledger")
	if !servedTheApp(rec) {
		t.Fatalf("GET /ledger: %d %q is not the app's page", rec.Code, rec.Body.String())
	}
	for name, want := range map[string]string{
		"Content-Security-Policy": "frame-ancestors 'none'",
		"X-Frame-Options":         "DENY",
		"Referrer-Policy":         "same-origin",
		"X-Content-Type-Options":  "nosniff",
	} {
		if got := rec.Header().Get(name); !strings.Contains(got, want) {
			t.Errorf("%s: %q, want it to carry %q", name, got, want)
		}
	}
}

// TestAppPageScriptsAreItsOwn — B28.454: an app page runs scripts from the app's files and, inline, only the ones its
// index.html wrote, by hash; never 'unsafe-inline'.
func TestAppPageScriptsAreItsOwn(t *testing.T) {
	const theme = "document.documentElement.setAttribute('data-theme', 'dark')"
	dist := t.TempDir()
	page := `<!doctype html><title>app</title><script>` + theme + `</script><script type="module" src="/assets/index-HASH1.js"></script>`
	if err := os.WriteFile(filepath.Join(dist, "index.html"), []byte(page), 0o644); err != nil {
		t.Fatal(err)
	}
	a := newApp(config{lensBaseURL: "http://127.0.0.1:1", provisionSecret: testProvisionSecret, webDist: dist, authMode: authModeDisabled}, nil)
	sum := sha256.Sum256([]byte(theme))
	want := "script-src 'self' 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "' 'wasm-unsafe-eval';"
	for _, path := range []string{"/ledger", "/"} {
		rec := getPath(t, a, path)
		if csp := rec.Header().Get("Content-Security-Policy"); !strings.Contains(csp, want) || !strings.Contains(csp, "default-src 'self'") {
			t.Errorf("GET %s: CSP %q, want default-src 'self' and %q", path, csp, want)
		}
	}
}

// TestAppPageCompilesItsWebAssemblyButNoString — B68.56: the app's own WebAssembly (Talyvor Chat's encryption) may be
// compiled, and a string still never becomes a script.
func TestAppPageCompilesItsWebAssemblyButNoString(t *testing.T) {
	rec := getPath(t, newFallbackApp(t, fallbackFixture{}), "/chats")
	csp := rec.Header().Get("Content-Security-Policy")
	scripts, _, _ := strings.Cut(csp[strings.Index(csp, "script-src"):], ";")
	if !strings.Contains(scripts, "'wasm-unsafe-eval'") || strings.Contains(scripts, "'unsafe-eval'") || strings.Contains(scripts, "'unsafe-inline'") {
		t.Errorf("script-src %q, want 'wasm-unsafe-eval' and neither 'unsafe-eval' nor 'unsafe-inline'", scripts)
	}
}

// TestCanvasIsItsOwnDocument — B28.454: the chat canvas's page is sandboxed with no origin and framed only by the app.
func TestCanvasIsItsOwnDocument(t *testing.T) {
	rec := getPath(t, newFallbackApp(t, fallbackFixture{}), "/canvas")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "talyvor-canvas-ready") {
		t.Fatalf("GET /canvas: %d %q is not the canvas page", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Security-Policy"); got != "sandbox allow-scripts; frame-ancestors 'self'" {
		t.Errorf("Content-Security-Policy: %q", got)
	}
	if got := rec.Header().Get("X-Frame-Options"); got != "SAMEORIGIN" {
		t.Errorf("X-Frame-Options: %q", got)
	}
}

// TestPublicSitePolicyAddsOnlyMeta — B44.2: talyvor.com's public pages may load Meta's pixel, and nothing else changes:
// take the two Meta hosts back out and what is left is the app's policy, which every other page keeps byte for byte,
// plus B64.4's media-src 'self' blob: for the marketing page's loops.
func TestPublicSitePolicyAddsOnlyMeta(t *testing.T) {
	const theme = "document.documentElement.setAttribute('data-theme', 'dark')"
	dist := t.TempDir()
	page := `<!doctype html><title>app</title><script>` + theme + `</script><script type="module" src="/assets/index-HASH1.js"></script>`
	if err := os.WriteFile(filepath.Join(dist, "index.html"), []byte(page), 0o644); err != nil {
		t.Fatal(err)
	}
	a := newApp(config{lensBaseURL: "http://127.0.0.1:1", provisionSecret: testProvisionSecret, webDist: dist, authMode: authModeDisabled}, nil)
	today := appPagePolicy([]byte(page))
	for _, path := range []string{"/", "/ledger", "/signin", "/settings/terms", "/share/abc", "/pay/abc", "/marketingx", "/pricing/x"} {
		if got := getPath(t, a, path).Header().Get("Content-Security-Policy"); got != today {
			t.Errorf("GET %s: CSP %q, want today's %q", path, got, today)
		}
	}
	for _, path := range []string{"/marketing", "/marketing/", "/pricing", "/documentation", "/documentation/wallets", "/signup", "/privacy", "/terms"} {
		got := getPath(t, a, path).Header().Get("Content-Security-Policy")
		if !strings.Contains(got, "script-src 'self' https://connect.facebook.net ") ||
			!strings.Contains(got, "; connect-src 'self' https://www.facebook.com https://connect.facebook.net;") {
			t.Errorf("GET %s: CSP %q does not allow Meta's script and events", path, got)
		}
		// B64.4 — and the marketing page's loops play from a blob of their own file, fetched from this origin.
		stripped := strings.NewReplacer(" https://connect.facebook.net", "", " https://www.facebook.com", "").Replace(got)
		// B68.57 — with the app's connect-src (the call server) in its place: the public pages make no call.
		if want := strings.Replace(today, appConnectSrc, "connect-src 'self'", 1) + "; media-src 'self' blob:"; stripped != want {
			t.Errorf("GET %s: CSP without Meta's hosts is %q, want today's %q with connect-src 'self' and media-src 'self' blob:", path, stripped, want)
		}
	}
}

// B50.6 — a file Docs (or Lens, or Track) hands back is never a page or a script on the app's origin: one a browser
// would render or run is a download whatever the upstream said, and a body with no type is never sniffed into HTML.
func TestRelayedBodyIsNeverAPageOnTheAppOrigin(t *testing.T) {
	for _, c := range []struct{ ct, cd, wantCT, wantCD string }{
		{"text/html; charset=utf-8", `inline; filename="x.html"`, "text/html; charset=utf-8", "attachment"},
		{"image/svg+xml", "", "image/svg+xml", "attachment"},
		{"application/javascript", "", "application/javascript", "attachment"},
		{"", "", "application/octet-stream", ""},
		{"text/html,", `inline`, "application/octet-stream", "inline"},
		{"text/html", `attachment; filename="runbook.html"`, "text/html", `attachment; filename="runbook.html"`},
		{"application/pdf", `inline; filename="r.pdf"`, "application/pdf", `inline; filename="r.pdf"`},
	} {
		docs := &captureUpstream{}
		docs.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == provisionPath {
				serveFakeProvision(w, r)
				return
			}
			w.Header()["Content-Type"] = []string{c.ct} // an empty one stays empty: nothing here may sniff
			if c.cd != "" {
				w.Header().Set("Content-Disposition", c.cd)
			}
			_, _ = w.Write([]byte(`<html><script>window.x=1</script></html>`))
		}))
		a, sess := productApp(t, nil, docs)
		rec := cycleReq(t, a, sess, http.MethodGet, "/api/docs/spaces/s1/pages/p1/export?format=html", "")
		docs.srv.Close()
		if got := rec.Header().Get("Content-Type"); got != c.wantCT {
			t.Errorf("upstream %q: Content-Type = %q, want %q", c.ct, got, c.wantCT)
		}
		if got := rec.Header().Get("Content-Disposition"); got != c.wantCD {
			t.Errorf("upstream %q %q: Content-Disposition = %q, want %q", c.ct, c.cd, got, c.wantCD)
		}
	}
}

// B68.57 — a call in Talyvor Chat on the web: the app's pages connect to their own origin and the call server's
// signalling only (https: and wss: on calls.talyvor.com), once, and the camera is the app's own origin's only.
func TestAppPagesReachTheCallServerAndTheCamera(t *testing.T) {
	a := newFallbackApp(t, fallbackFixture{})
	rec := getPath(t, a, "/chats")
	csp := rec.Header().Get("Content-Security-Policy")
	if !strings.HasSuffix(csp, "; connect-src 'self' https://calls.talyvor.com wss://calls.talyvor.com") || strings.Count(csp, "connect-src") != 1 {
		t.Errorf("GET /chats: CSP %q, want one connect-src naming only 'self' and the call server", csp)
	}
	if pp := rec.Header().Get("Permissions-Policy"); !strings.Contains(pp, "camera=(self)") || !strings.Contains(pp, "display-capture=()") {
		t.Errorf("GET /chats: Permissions-Policy %q, want camera=(self) and screen capture still off", pp)
	}
}
