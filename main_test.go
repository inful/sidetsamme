package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHealthz(t *testing.T) {
	rec := httptest.NewRecorder()
	newServer().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if got := rec.Body.String(); got != "ok" {
		t.Fatalf("body = %q, want %q", got, "ok")
	}
}

func TestIndexIsServed(t *testing.T) {
	rec := httptest.NewRecorder()
	newServer().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Fatalf("Content-Type = %q, want text/html", ct)
	}
	body := rec.Body.String()
	for _, id := range []string{`id="players"`, `id="round-header"`, `id="rounds"`, `id="current-round"`, `id="undo"`, `id="new-game"`, `id="next-round"`, `id="banner"`, `id="player-form"`, `id="player-name"`, `id="add-player"`, `id="hint"`, `class="table-wrap"`} {
		if !strings.Contains(body, id) {
			t.Errorf("index is missing %s", id)
		}
	}
}

func TestAssetsAreServed(t *testing.T) {
	for path, wantType := range map[string]string{"/app.mjs": "text/javascript", "/app.css": "text/css"} {
		rec := httptest.NewRecorder()
		newServer().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("%s: status = %d, want %d", path, rec.Code, http.StatusOK)
			continue
		}
		if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, wantType) {
			t.Errorf("%s: Content-Type = %q, want %s", path, ct, wantType)
		}
	}
}
