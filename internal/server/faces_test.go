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

	"github.com/gen2brain/webp"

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

// imageServer runs the handler with an image store in a temporary directory.
func imageServer(t *testing.T, s server) *httptest.Server {
	t.Helper()
	images, err := media.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s.images = images
	srv := httptest.NewServer(s.handler())
	t.Cleanup(srv.Close)
	return srv
}

func TestFaceRoutes(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "faces.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	srv := imageServer(t, server{db: db})
	jar, _ := cookiejar.New(nil)
	user := &http.Client{Jar: jar}

	// Signed out, nothing is stored.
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
	post := func(picture []byte) (string, int) {
		t.Helper()
		res, err := user.Post(srv.URL+"/api/images", "image/png", bytes.NewReader(picture))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var created struct{ Image, Error string }
		if err = json.NewDecoder(res.Body).Decode(&created); err != nil {
			t.Fatal(err)
		}
		return created.Image + created.Error, res.StatusCode
	}
	path, status := post(upload(t, 1536, 969))
	if status != 200 || !wallet.FaceOK(path) || !imagePathOK(path) {
		t.Fatalf("upload: %d %q", status, path)
	}
	// The same picture is the same file.
	if again, status := post(upload(t, 1536, 969)); status != 200 || again != path {
		t.Fatalf("second upload: %d %q", status, again)
	}

	// The face comes back as a WebP of the expected shape.
	res, err = user.Get(srv.URL + path)
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("read: %v %d", err, res.StatusCode)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	cfg, err := webp.DecodeConfig(bytes.NewReader(body))
	if res.Header.Get("Content-Type") != "image/webp" || err != nil || cfg.Width != media.FaceWidth {
		t.Fatalf("face: %s %+v %v", res.Header.Get("Content-Type"), cfg, err)
	}
	if !strings.Contains(res.Header.Get("Cache-Control"), "immutable") {
		t.Fatalf("cache: %q", res.Header.Get("Cache-Control"))
	}

	// Signed out, nothing is served; names that are not stored faces are not found.
	if res, err = http.Get(srv.URL + path); err != nil || res.StatusCode != 401 {
		t.Fatalf("signed out read: %v %d", err, res.StatusCode)
	}
	res.Body.Close()
	for _, name := range []string{strings.Repeat("0", 64) + ".webp", "..%2Ffaces.db", "carriers%2F234%2Fgiffgaff.png", "x.webp"} {
		if res, err = user.Get(srv.URL + "/api/images/" + name); err != nil || res.StatusCode != 404 {
			t.Errorf("%s: %v %d", name, err, res.StatusCode)
		}
		res.Body.Close()
	}

	// What is not a picture is refused with a reason the form can show.
	if reason, status := post([]byte("not a picture")); status != 400 || !strings.Contains(reason, "PNG、JPEG 或 WebP") {
		t.Fatalf("garbage: %d %q", status, reason)
	}
}

// imagePathOK reports whether a wallet accepts the path as a card's image.
func imagePathOK(path string) bool {
	w := wallet.Empty()
	w.Cards = append(w.Cards, wallet.Card{ID: "0123456789abcdef01234567", Bank: "银行", Name: "卡", Network: "Visa", Region: "CN", Currencies: []string{"CNY"}, Theme: "obsidian", DueMode: "day", Image: path, FeeLog: []wallet.FeeRecord{}})
	return w.Validate() == nil
}
