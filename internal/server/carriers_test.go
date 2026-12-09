package server

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"deckhand/internal/carriers"
	"deckhand/internal/media"
	"deckhand/internal/store"
)

type fakeCarriers struct {
	down  *atomic.Bool
	icons *atomic.Int64 // icons downloaded
}

func (f fakeCarriers) Search(_ context.Context, region, name string) ([]carriers.Match, error) {
	if f.down.Load() {
		return nil, errors.New("upstream down")
	}
	if region != "GB" || name != "giffgaff" {
		return []carriers.Match{}, nil
	}
	return []carriers.Match{{Icon: "234/giffgaff", Name: "giffgaff"}}, nil
}

func (f fakeCarriers) Icon(_ context.Context, ref string) ([]byte, error) {
	switch {
	case f.down.Load():
		return nil, errors.New("upstream down")
	case ref == "234/giffgaff":
		f.icons.Add(1)
		return []byte("\x89PNG\r\n\x1a\nfake"), nil
	}
	return nil, carriers.ErrNotFound
}

func TestCarrierRoutes(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "carriers.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	upstream := fakeCarriers{down: &atomic.Bool{}, icons: &atomic.Int64{}}
	srv := imageServer(t, server{db: db, carriers: upstream})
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

	get(http.DefaultClient, "/api/carriers?region=GB&name=giffgaff", 401)
	get(http.DefaultClient, "/api/carriers/icons/234/giffgaff", 401)
	res, err := user.Post(srv.URL+"/api/register", "application/json", strings.NewReader(`{"email":"sim@example.test","password":"test-password"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("register: %v %v", err, res)
	}
	res.Body.Close()

	if _, body := get(user, "/api/carriers?region=GB&name=giffgaff", 200); body != `[{"icon":"234/giffgaff","name":"giffgaff"}]`+"\n" {
		t.Fatalf("search %q", body)
	}
	if _, body := get(user, "/api/carriers?region=ZZ", 200); body != "[]\n" {
		t.Fatalf("empty search %q", body)
	}
	res, body := get(user, "/api/carriers/icons/234/giffgaff", 200)
	if res.Header.Get("Content-Type") != "image/png" || res.Header.Get("Cache-Control") != "private, max-age=604800" || !strings.HasPrefix(body, "\x89PNG") {
		t.Fatalf("icon response %v %q", res.Header, body)
	}
	get(user, "/api/carriers/icons/234/Giffgaff", 404)
	get(user, "/api/carriers/icons/234/unknown", 404)
	get(user, "/api/carriers/icons/..%2Fetc/passwd", 404)

	// The icon was downloaded once and is served from the stored copy from then on, even when the
	// icon site is gone; an icon never served needs the site.
	upstream.down.Store(true)
	if _, body = get(user, "/api/carriers/icons/234/giffgaff", 200); !strings.HasPrefix(body, "\x89PNG") || upstream.icons.Load() != 1 {
		t.Fatalf("stored icon %q, %d downloads", body, upstream.icons.Load())
	}
	get(user, "/api/carriers/icons/999/other", 502)
	if _, body = get(user, "/api/carriers?region=GB&name=giffgaff", 502); !strings.Contains(body, "可以先不选图标") {
		t.Fatalf("search failure %q", body)
	}
}

// A later run with another server process still has the icon: it is a file with the images.
func TestCarrierIconsOutliveTheProcess(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "carriers.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	dir := t.TempDir()
	open := func(down bool) *httptest.Server {
		images, err := media.Open(dir)
		if err != nil {
			t.Fatal(err)
		}
		upstream := fakeCarriers{down: &atomic.Bool{}, icons: &atomic.Int64{}}
		upstream.down.Store(down)
		srv := httptest.NewServer(server{db: db, images: images, carriers: upstream}.handler())
		t.Cleanup(srv.Close)
		return srv
	}
	first, second := open(false), open(true)
	jar, _ := cookiejar.New(nil)
	user := &http.Client{Jar: jar}
	res, err := user.Post(first.URL+"/api/register", "application/json", strings.NewReader(`{"email":"sim@example.test","password":"test-password"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("register: %v %v", err, res)
	}
	res.Body.Close()
	for _, base := range []string{first.URL, second.URL} {
		// Cookies are not scoped by port, so the session works against both servers.
		res, err := user.Get(base + "/api/carriers/icons/234/giffgaff")
		if err != nil || res.StatusCode != 200 {
			t.Fatalf("%s: %v %v", base, err, res)
		}
		res.Body.Close()
	}
}
