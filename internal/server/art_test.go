package server

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/cookiejar"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"deckhand/internal/cardart"
	"deckhand/internal/store"
)

// fakeArt stands in for the CardArt gallery.
type fakeArt struct {
	hits atomic.Int64
	down bool
}

func (f *fakeArt) Search(_ context.Context, query string) ([]cardart.Hit, error) {
	if f.down {
		return nil, errArtDown
	}
	if query != "chase" {
		return []cardart.Hit{}, nil
	}
	return []cardart.Hit{{ID: "AbC1234567", Version: "v1", Title: "Chase Sapphire", Issuer: "大通银行"}}, nil
}

func (f *fakeArt) Preview(_ context.Context, id, version string) ([]byte, error) {
	if f.down {
		return nil, errArtDown
	}
	if id != "AbC1234567" || version != "v1" {
		return nil, cardart.ErrNotFound
	}
	return []byte("RIFF\x00\x00\x00\x00WEBPpreview"), nil
}

func (f *fakeArt) Picture(_ context.Context, id, version string) ([]byte, error) {
	if f.down {
		return nil, errArtDown
	}
	if id != "AbC1234567" || version != "v1" {
		return nil, cardart.ErrNotFound
	}
	f.hits.Add(1)
	return picture, nil
}

// picture is a real PNG, because picking a design crops and scales it into a card face.
var picture = func() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 300, 190))
	for i := range img.Pix {
		img.Pix[i] = 200
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		panic(err)
	}
	return buf.Bytes()
}()

var errArtDown = &artError{"gallery down"}

type artError struct{ string }

func (e *artError) Error() string { return e.string }

func TestArtRoutes(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "art.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	art := &fakeArt{}
	srv := imageServer(t, server{db: db, art: art})

	jar, _ := cookiejar.New(nil)
	user := &http.Client{Jar: jar}
	call := func(c *http.Client, method, path string, want int) (*http.Response, string) {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, nil)
		res, err := c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("%s %s: %d, want %d: %s", method, path, res.StatusCode, want, raw)
		}
		return res, string(raw)
	}
	if _, body := call(http.DefaultClient, "GET", "/api/art?q=chase", 401); !strings.Contains(body, "登录") {
		t.Fatalf("signed out: %s", body)
	}
	res, err := user.Post(srv.URL+"/api/register", "application/json", strings.NewReader(`{"email":"art@example.test","password":"a-long-password"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("register: %v %d", err, res.StatusCode)
	}
	res.Body.Close()

	// Results carry the gallery's answers, never a path that would take the browser there.
	_, body := call(user, "GET", "/api/art?q=chase", 200)
	var hits []cardart.Hit
	if err = json.Unmarshal([]byte(body), &hits); err != nil || len(hits) != 1 || hits[0].Title != "Chase Sapphire" {
		t.Fatalf("search: %s %v", body, err)
	}
	if strings.Contains(body, "cardart.cc") {
		t.Fatalf("search leaked the gallery address: %s", body)
	}
	if _, body = call(user, "GET", "/api/art?q=nothing", 200); strings.TrimSpace(body) != "[]" {
		t.Fatalf("empty search: %s", body)
	}
	res, _ = call(user, "GET", "/api/art/AbC1234567/v1/preview", 200)
	if res.Header.Get("Content-Type") != "image/webp" {
		t.Fatalf("preview type: %s", res.Header.Get("Content-Type"))
	}

	// Picking a design stores the face cut from it and answers with the path the card keeps.
	_, body = call(user, "POST", "/api/art/AbC1234567/v1", 200)
	var picked struct{ Image string }
	if err = json.Unmarshal([]byte(body), &picked); err != nil || !imagePathOK(picked.Image) {
		t.Fatalf("pick: %s %v", body, err)
	}
	if res, _ = call(user, "GET", picked.Image, 200); res.Header.Get("Content-Type") != "image/webp" {
		t.Fatalf("picked face: %s", res.Header.Get("Content-Type"))
	}
	// Picking it again stores nothing new: the face is the same file.
	if _, again := call(user, "POST", "/api/art/AbC1234567/v1", 200); again != body {
		t.Fatalf("second pick: %s", again)
	}
	call(user, "POST", "/api/art/AbC1234567/v2", 404)

	// With the gallery down, faces already picked are still served.
	art.down = true
	call(user, "GET", picked.Image, 200)
	if _, body = call(user, "POST", "/api/art/AbC1234567/v1", 502); !strings.Contains(body, "连不上") {
		t.Fatalf("pick with the gallery down: %s", body)
	}
	if _, body = call(user, "GET", "/api/art?q=zzz", 502); !strings.Contains(body, "连不上") {
		t.Fatalf("search with the gallery down: %s", body)
	}
}
