package main

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

// B70.4 — a press on a step of /marketing's how-to film seeks it, and a browser seeks a film by asking for a byte
// range. So the film, at the name the page gives it, answers a Range request with 206 and exactly those bytes from our
// own origin. The film here is the real one from apps/web/public/site, named as Landing.tsx names it.
func TestHowToFilmAnswersARangeRequestWith206(t *testing.T) {
	page, err := os.ReadFile(filepath.Join("..", "web", "src", "areas", "marketing", "Landing.tsx"))
	if err != nil {
		t.Fatal(err)
	}
	name := regexp.MustCompile(`how-it-works\.[0-9a-f]{8}\.mp4`).Find(page)
	if name == nil {
		t.Fatal("Landing.tsx names no how-it-works.<hash>.mp4")
	}
	film, err := os.ReadFile(filepath.Join("..", "web", "public", "site", string(name)))
	if err != nil {
		t.Fatalf("the film the page names is not in apps/web/public/site: %v", err)
	}

	a := newBundleApp(t)
	if err := os.MkdirAll(filepath.Join(a.cfg.webDist, "site"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(a.cfg.webDist, "site", string(name)), film, 0o644); err != nil {
		t.Fatal(err)
	}

	// The middle of the film, as a seek to step 4 asks for it.
	from, to := len(film)/2, len(film)/2+65535
	req := httptest.NewRequest(http.MethodGet, "/site/"+string(name), nil)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", from, to))
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, req)

	if rec.Code != http.StatusPartialContent {
		t.Fatalf("GET /site/%s with Range: %d, want 206", name, rec.Code)
	}
	if got, want := rec.Header().Get("Content-Range"), fmt.Sprintf("bytes %d-%d/%d", from, to, len(film)); got != want {
		t.Errorf("Content-Range %q, want %q", got, want)
	}
	if got := rec.Header().Get("Content-Type"); got != "video/mp4" {
		t.Errorf("Content-Type %q, want video/mp4", got)
	}
	if !bytes.Equal(rec.Body.Bytes(), film[from:to+1]) {
		t.Errorf("the body is %d bytes that are not the film's bytes %d to %d", rec.Body.Len(), from, to)
	}
}
