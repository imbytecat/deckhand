package server

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"deckhand/internal/media"
	"deckhand/internal/store"
	"deckhand/internal/wallet"
)

// upload returns a w×h PNG with a blue square in the top-right corner.
func upload(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.Set(x, y, color.RGBA{180, 40, 40, 255})
		}
	}
	for y := range h / 3 {
		for x := w - w/3; x < w; x++ {
			img.Set(x, y, color.RGBA{40, 40, 200, 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestFaceRoutes(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "faces.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	dir := t.TempDir()
	srv := httptest.NewServer(server{db: db, faces: media.Open(dir)}.handler())
	defer srv.Close()
	jar, _ := cookiejar.New(nil)
	user := &http.Client{Jar: jar}

	// Signed out, nothing is stored and nothing is served.
	res, err := http.Post(srv.URL+"/api/images", "image/png", bytes.NewReader(upload(t, 90, 56)))
	if err != nil || res.StatusCode != 401 {
		t.Fatalf("signed out upload: %v %d", err, res.StatusCode)
	}
	res.Body.Close()

	res, err = user.Post(srv.URL+"/api/register", "application/json", strings.NewReader(`{"email":"face@example.test","password":"a-long-password"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("register: %v %d", err, res.StatusCode)
	}
	res.Body.Close()

	// A face is uploaded as the picture itself and answered with the path the card keeps.
	res, err = user.Post(srv.URL+"/api/images", "image/png", bytes.NewReader(upload(t, 1536, 969)))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("upload: %v %d", err, res.StatusCode)
	}
	var created struct{ Image string }
	if err = json.NewDecoder(res.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if !strings.HasPrefix(created.Image, "/api/images/") || !strings.HasSuffix(created.Image, ".webp") {
		t.Fatalf("path: %q", created.Image)
	}
	// The path passes wallet validation, which is what lets it be saved with the card.
	if !imagePathOK(created.Image) {
		t.Fatalf("wallet refused the path: %q", created.Image)
	}

	// The face comes back as a WebP of the expected shape.
	res, err = user.Get(srv.URL + created.Image)
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("read: %v %d", err, res.StatusCode)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.Header.Get("Content-Type") != "image/webp" || len(body) == 0 || string(body[8:12]) != "WEBP" {
		t.Fatalf("face: %s %q", res.Header.Get("Content-Type"), body[:12])
	}
	size, err := media.FaceSize(body)
	if err != nil || size.X != media.FaceWidth {
		t.Fatalf("size: %v %v", size, err)
	}

	// Another account cannot reach this face by its path.
	other, _ := cookiejar.New(nil)
	stranger := &http.Client{Jar: other}
	res, err = stranger.Post(srv.URL+"/api/register", "application/json", strings.NewReader(`{"email":"stranger@example.test","password":"a-long-password"}`))
	if err == nil {
		res.Body.Close()
	}
	if res, err = stranger.Get(srv.URL + created.Image); err != nil || res.StatusCode != 401 {
		t.Fatalf("stranger: %v %d", err, res.StatusCode)
	}
	res.Body.Close()

	// What is not a picture is refused, and nothing is written.
	res, err = user.Post(srv.URL+"/api/images", "image/png", strings.NewReader("not a picture"))
	if err != nil || res.StatusCode != 400 {
		t.Fatalf("garbage: %v %d", err, res.StatusCode)
	}
	res.Body.Close()
}

// imagePathOK reports whether a wallet accepts the path as a card's image.
func imagePathOK(path string) bool {
	w := wallet.Empty()
	w.Cards = append(w.Cards, wallet.Card{ID: "0123456789abcdef01234567", Bank: "银行", Name: "卡", Network: "Visa", Region: "CN", Currencies: []string{"CNY"}, Theme: "obsidian", DueMode: "day", Image: path, FeeLog: []wallet.FeeRecord{}})
	return w.Valid()
}
