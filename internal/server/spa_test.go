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
	if res := get("/cards/abc"); res.Code != 200 || !strings.Contains(res.Body.String(), "app") {
		t.Fatalf("client route not served: %d", res.Code)
	}
	if res := get("/favicon.svg"); !strings.Contains(res.Body.String(), "<svg/>") {
		t.Fatal("static file not served")
	}
	if res := get("/assets/missing.js"); res.Code != 404 {
		t.Fatalf("missing asset should 404, got %d", res.Code)
	}
}
