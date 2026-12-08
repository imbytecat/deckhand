package server

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestSPAFallback(t *testing.T) {
	assets := fstest.MapFS{
		"index.html":    {Data: []byte("<!doctype html>app")},
		"assets/app.js": {Data: []byte("console.log(1)")},
		"favicon.svg":   {Data: []byte("<svg/>")},
	}
	var _ fs.FS = assets
	h := spa(assets)
	get := func(path string) *httptest.ResponseRecorder {
		res := httptest.NewRecorder()
		h.ServeHTTP(res, httptest.NewRequest(http.MethodGet, path, nil))
		return res
	}
	if res := get("/cards/abc"); res.Code != 200 || !strings.Contains(res.Body.String(), "app") || res.Header().Get("Cache-Control") != "" {
		t.Fatalf("client route not served: %d", res.Code)
	}
	if res := get("/favicon.svg"); !strings.Contains(res.Body.String(), "<svg/>") || res.Header().Get("Cache-Control") != "" {
		t.Fatal("static file not served, or cached as if hashed")
	}
	if res := get("/assets/app.js"); res.Code != 200 || res.Header().Get("Cache-Control") != "public, max-age=31536000, immutable" {
		t.Fatalf("hashed asset should be cached for good: %d %q", res.Code, res.Header().Get("Cache-Control"))
	}
	if res := get("/assets/missing.js"); res.Code != 404 || res.Header().Get("Cache-Control") != "" {
		t.Fatalf("missing asset should 404 without caching, got %d", res.Code)
	}
}
