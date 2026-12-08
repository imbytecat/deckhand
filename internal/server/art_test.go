package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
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
	srv := httptest.NewServer(server{db: db, art: art}.handler())
	defer srv.Close()

	jar, _ := cookiejar.New(nil)
	user := &http.Client{Jar: jar}
	get := func(c *http.Client, path string, want int) (*http.Response, string) {
		t.Helper()
		res, err := c.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("GET %s: %d, want %d: %s", path, res.StatusCode, want, raw)
		}
		return res, string(raw)
	}
	if _, body := get(http.DefaultClient, "/api/art?q=chase", 401); !strings.Contains(body, "请登录") {
		t.Fatalf("signed out: %s", body)
	}
	res, err := user.Post(srv.URL+"/api/register", "application/json", strings.NewReader(`{"email":"art@example.test","password":"a-long-password"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("register: %v %d", err, res.StatusCode)
	}
	res.Body.Close()

	// Results carry the gallery's answers, never a path that would take the browser there.
	_, body := get(user, "/api/art?q=chase", 200)
	var hits []cardart.Hit
	if err = json.Unmarshal([]byte(body), &hits); err != nil || len(hits) != 1 || hits[0].Title != "Chase Sapphire" {
		t.Fatalf("search: %s %v", body, err)
	}
	if strings.Contains(body, "cardart.cc") {
		t.Fatalf("search leaked the gallery address: %s", body)
	}
	if _, body = get(user, "/api/art?q=nothing", 200); strings.TrimSpace(body) != "[]" {
		t.Fatalf("empty search: %s", body)
	}
	res, _ = get(user, "/api/art/AbC1234567/v1/preview", 200)
	if res.Header.Get("Content-Type") != "image/webp" {
		t.Fatalf("preview type: %s", res.Header.Get("Content-Type"))
	}

	// The picture is downloaded once and kept with the account; later requests never ask again.
	res, body = get(user, "/api/art/AbC1234567/v1/card.png", 200)
	if res.Header.Get("Content-Type") != "image/png" || body != string(picture) || art.hits.Load() != 1 {
		t.Fatalf("picture: %q %s %d", body, res.Header.Get("Content-Type"), art.hits.Load())
	}
	art.down = true
	if _, body = get(user, "/api/art/AbC1234567/v1/card.png", 200); body != string(picture) || art.hits.Load() != 1 {
		t.Fatalf("saved picture with the gallery down: %q", body)
	}
	get(user, "/api/art/AbC1234567/v2/card.png", 502)
	if _, body = get(user, "/api/art?q=zzz", 502); !strings.Contains(body, "暂时无法访问") {
		t.Fatalf("search with the gallery down: %s", body)
	}

	// A second account starts without the first one's pictures. Registration is closed after the
	// first account, so the administrator creates it and its one-time link sets the password.
	art.down = false
	created := &struct{ Path string }{}
	res, err = user.Post(srv.URL+"/api/admin/users", "application/json", strings.NewReader(`{"email":"other@example.test"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("create user: %v %d", err, res.StatusCode)
	}
	if err = json.NewDecoder(res.Body).Decode(created); err != nil || created.Path == "" {
		t.Fatalf("one-time link: %v %+v", err, created)
	}
	res.Body.Close()
	token := strings.TrimPrefix(created.Path, "/reset/")
	jar2, _ := cookiejar.New(nil)
	other := &http.Client{Jar: jar2}
	res, err = other.Post(srv.URL+"/api/password/reset", "application/json", strings.NewReader(`{"token":"`+token+`","password":"a-long-password"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("second account: %v %d", err, res.StatusCode)
	}
	res.Body.Close()
	if art.hits.Load() != 1 {
		t.Fatalf("the first account's picture was fetched %d times", art.hits.Load())
	}
	get(other, "/api/art/AbC1234567/v1/card.png", 200)
	if art.hits.Load() != 2 {
		t.Fatalf("the second account should fetch its own copy, got %d", art.hits.Load())
	}
}

func TestSavedArtIsBounded(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "bounded.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	s := server{db: db}
	for _, id := range []int{1, 2} {
		if _, err = db.Exec("INSERT INTO accounts(id, email, password) VALUES(?, ?, x'00')", id, fmt.Sprintf("art%d@example.test", id)); err != nil {
			t.Fatal(err)
		}
	}
	if err = s.saveArt(1, "a/v1", make([]byte, 8)); err != nil {
		t.Fatal(err)
	}
	if body, ok := s.savedArt(1, "a/v1"); !ok || len(body) != 8 {
		t.Fatalf("saved art: %d %v", len(body), ok)
	}
	// Pictures are scoped by account.
	if _, ok := s.savedArt(2, "a/v1"); ok {
		t.Fatal("another account sees the picture")
	}
	// A picture larger than the whole budget is not kept, and the request is not failed for it.
	if err = s.saveArt(1, "b/v1", make([]byte, maxArtBytes+1)); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.savedArt(1, "b/v1"); ok {
		t.Fatal("oversized picture kept")
	}
	// At the piece limit, the oldest designs make room for new ones.
	for i := range maxArtPieces {
		if err = s.saveArt(1, "many/"+strings.Repeat("a", 1)+string(rune('a'+i%26))+string(rune('a'+i/26))+"/v1", []byte{1}); err != nil {
			t.Fatal(err)
		}
	}
	var held int
	if err = db.QueryRow("SELECT COUNT(*) FROM card_art WHERE user_id=1").Scan(&held); err != nil || held > maxArtPieces {
		t.Fatalf("held %d pieces: %v", held, err)
	}
	if _, ok := s.savedArt(1, "a/v1"); ok {
		t.Fatal("the oldest picture was not dropped")
	}
}
