package cardart

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

var png = []byte("\x89PNG\r\n\x1a\nart")

// gallery is a stand-in for cardart.cc: a search API and the image files it serves.
func gallery(t *testing.T) (*httptest.Server, *atomic.Int64) {
	t.Helper()
	var cardHits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/search":
			if r.URL.Query().Get("q") == "" {
				http.Error(w, "no query", http.StatusBadRequest)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"cards": []any{
				map[string]any{"id": "AbC1234567", "title": "Chase Sapphire", "issuer": map[string]string{"zh": "大通银行"},
					"images": map[string]string{"w640": "/img/cards/AbC1234567/v2/w640.webp"}},
				// A result this app cannot show: the path does not belong to the id.
				map[string]any{"id": "ZzYy987654", "title": "Elsewhere", "images": map[string]string{"w640": "/img/cards/Other12345/v1/w640.webp"}},
			}})
		case r.URL.Path == "/img/cards/AbC1234567/v2/w640.webp":
			_, _ = w.Write([]byte("RIFF\x00\x00\x00\x00WEBPpreview"))
		case r.URL.Path == "/img/cards/AbC1234567/v2/card.png":
			cardHits.Add(1)
			_, _ = w.Write(png)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv, &cardHits
}

func TestSearch(t *testing.T) {
	srv, _ := gallery(t)
	g := New(srv.URL)
	hits, err := g.Search(context.Background(), "  chase   sapphire ")
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) != 1 || hits[0] != (Hit{ID: "AbC1234567", Version: "v2", Title: "Chase Sapphire", Issuer: "大通银行"}) {
		t.Fatalf("hits: %+v", hits)
	}
	if hits, err = g.Search(context.Background(), "   "); err != nil || hits == nil || len(hits) != 0 {
		t.Fatalf("blank query: %+v %v", hits, err)
	}
}

func TestSearchCachesAnswers(t *testing.T) {
	var hits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		_, _ = w.Write([]byte(`{"cards":[]}`))
	}))
	defer srv.Close()
	g := New(srv.URL)
	for range 3 {
		if _, err := g.Search(context.Background(), "chase"); err != nil {
			t.Fatal(err)
		}
	}
	if hits.Load() != 1 {
		t.Fatalf("upstream asked %d times", hits.Load())
	}
}

func TestPreview(t *testing.T) {
	srv, _ := gallery(t)
	g := New(srv.URL)
	body, err := g.Preview(context.Background(), "AbC1234567", "v2")
	if err != nil || string(body) != "RIFF\x00\x00\x00\x00WEBPpreview" {
		t.Fatalf("preview: %q %v", body, err)
	}
	if _, err = g.Preview(context.Background(), "AbC1234567", "../.."); err != ErrNotFound {
		t.Fatalf("bad version: %v", err)
	}
	if _, err = g.Preview(context.Background(), "Unknown123", "v1"); err != ErrNotFound {
		t.Fatalf("upstream 404: %v", err)
	}
}

func TestPicture(t *testing.T) {
	srv, cardHits := gallery(t)
	g := New(srv.URL)
	body, err := g.Picture(context.Background(), "AbC1234567", "v2")
	if err != nil || string(body) != string(png) || cardHits.Load() != 1 {
		t.Fatalf("picture: %q %v", body, err)
	}
	// The gallery closes: the picture cannot be fetched any more, which the server reports.
	srv.Close()
	if _, err = g.Picture(context.Background(), "AbC1234567", "v2"); err == nil {
		t.Fatal("picture fetched with the gallery down")
	}
}

func TestPictureRejectsBadRefs(t *testing.T) {
	g := New("http://127.0.0.1:1")
	for _, ref := range [][2]string{{"", ""}, {"../x", "v1"}, {"AbC1234567", "v1/../.."}, {"ab", "v1"}, {strings.Repeat("a", 40), "v1"}} {
		if _, err := g.Picture(context.Background(), ref[0], ref[1]); err != ErrNotFound {
			t.Errorf("%v: %v", ref, err)
		}
	}
}
