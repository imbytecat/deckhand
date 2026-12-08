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
	"testing"

	"deckhand/internal/carriers"
	"deckhand/internal/store"
)

type fakeCarriers struct{ down bool }

func (f fakeCarriers) Search(_ context.Context, region, name string) ([]carriers.Match, error) {
	if f.down {
		return nil, errors.New("upstream down")
	}
	if region != "GB" || name != "giffgaff" {
		return []carriers.Match{}, nil
	}
	return []carriers.Match{{Icon: "234/giffgaff", Name: "giffgaff"}}, nil
}

func (f fakeCarriers) Icon(_ context.Context, ref string) ([]byte, error) {
	switch {
	case f.down:
		return nil, errors.New("upstream down")
	case ref == "234/giffgaff":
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
	good, broken := httptest.NewServer(server{db: db, carriers: fakeCarriers{}}.handler()), httptest.NewServer(server{db: db, carriers: fakeCarriers{down: true}}.handler())
	defer good.Close()
	defer broken.Close()
	jar, _ := cookiejar.New(nil)
	user := &http.Client{Jar: jar}
	get := func(c *http.Client, base, path string, want int) (*http.Response, string) {
		t.Helper()
		res, err := c.Get(base + path)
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

	get(http.DefaultClient, good.URL, "/api/carriers?region=GB&name=giffgaff", 401)
	get(http.DefaultClient, good.URL, "/api/carriers/icons/234/giffgaff", 401)
	res, err := user.Post(good.URL+"/api/register", "application/json", strings.NewReader(`{"email":"sim@example.test","password":"test-password"}`))
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("register: %v %v", err, res)
	}
	res.Body.Close()
	// Cookies are not scoped by port, so the session also works against the second server on the same database.

	if _, body := get(user, good.URL, "/api/carriers?region=GB&name=giffgaff", 200); body != `[{"icon":"234/giffgaff","name":"giffgaff"}]`+"\n" {
		t.Fatalf("search %q", body)
	}
	if _, body := get(user, good.URL, "/api/carriers?region=ZZ", 200); body != "[]\n" {
		t.Fatalf("empty search %q", body)
	}
	res, body := get(user, good.URL, "/api/carriers/icons/234/giffgaff", 200)
	if res.Header.Get("Content-Type") != "image/png" || res.Header.Get("Cache-Control") != "private, max-age=604800" || !strings.HasPrefix(body, "\x89PNG") {
		t.Fatalf("icon response %v %q", res.Header, body)
	}
	get(user, good.URL, "/api/carriers/icons/234/Giffgaff", 404)
	get(user, good.URL, "/api/carriers/icons/234/unknown", 404)
	get(user, good.URL, "/api/carriers/icons/..%2Fetc/passwd", 404)

	if _, body := get(user, broken.URL, "/api/carriers?region=GB&name=giffgaff", 502); !strings.Contains(body, "运营商图标暂时无法获取") {
		t.Fatalf("search failure %q", body)
	}
	get(user, broken.URL, "/api/carriers/icons/234/giffgaff", 502)
}
