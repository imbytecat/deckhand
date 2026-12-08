// Package cardart looks up card art in the CardArt gallery (https://cardart.cc/) so users can pick a
// design for a card. The gallery is only a source: its search is asked while the user types,
// previews are proxied for the picker, and a design the user picks is downloaded once and kept as a
// local copy. The card stores its own crop of that picture, so nothing depends on the gallery
// afterwards.
package cardart

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	defaultBase = "https://cardart.cc"
	// Searches are one keystroke away from each other; a short memory of answers keeps the traffic low.
	searchTTL    = 10 * time.Minute
	maxSearches  = 64
	maxResults   = 24
	maxPreview   = 2 << 20
	maxCardBytes = 8 << 20
	// Older uploads are served from v1; the gallery may revise an upload under a new version.
	versionPattern = `v[0-9]{1,3}`
)

var (
	// id and version come from the gallery's own URLs and are checked before either is used.
	idPattern   = regexp.MustCompile(`^[A-Za-z0-9_-]{6,24}$`)
	versPattern = regexp.MustCompile(`^` + versionPattern + `$`)
	pathPattern = regexp.MustCompile(`^/img/cards/([A-Za-z0-9_-]{6,24})/(` + versionPattern + `)/`)
	pngSign     = []byte("\x89PNG\r\n\x1a\n")
	jpegSign    = []byte("\xff\xd8\xff")
)

// ErrNotFound means the gallery has no such card art.
var ErrNotFound = errors.New("card art not found")

// Hit is one search result. Preview and Copy are paths on this server, never on the gallery.
type Hit struct {
	ID      string `json:"id"`
	Version string `json:"version"`
	Title   string `json:"title"`
	Issuer  string `json:"issuer"`
}

// Gallery asks the CardArt site for card art. It stores nothing itself: the server keeps the picture
// a user picks, together with that user's data.
type Gallery struct {
	base   string
	client *http.Client

	mu      sync.Mutex
	results map[string]found
	order   []string
}

type found struct {
	hits  []Hit
	until time.Time
}

// New returns a gallery backed by the CardArt site at base; an empty base means the public one.
func New(base string) *Gallery {
	if base == "" {
		base = defaultBase
	}
	return &Gallery{base: strings.TrimRight(base, "/"), client: &http.Client{Timeout: 12 * time.Second}, results: map[string]found{}}
}

func (g *Gallery) get(ctx context.Context, path string, limit int64) (body []byte, status int, err error) {
	req, err := http.NewRequestWithContext(ctx, "GET", g.base+path, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", "Deckhand (self-hosted card wallet; card art picker)")
	req.Header.Set("Accept", "application/json, image/webp, image/png;q=0.9")
	res, err := g.client.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, res.StatusCode, nil
	}
	body, err = io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err == nil && int64(len(body)) > limit {
		err = errors.New("response too large")
	}
	return body, 200, err
}

// Search finds card art by title or issuer. An empty answer is a valid one; it fails only when the
// gallery cannot be reached.
func (g *Gallery) Search(ctx context.Context, query string) ([]Hit, error) {
	q := strings.Join(strings.Fields(query), " ")
	if q == "" || len(q) > 80 {
		return []Hit{}, nil
	}
	g.mu.Lock()
	cached, ok := g.results[q]
	g.mu.Unlock()
	if ok && time.Now().Before(cached.until) {
		return cached.hits, nil
	}
	body, status, err := g.get(ctx, "/api/search?"+url.Values{"q": {q}}.Encode(), 1<<20)
	if err != nil {
		return nil, err
	}
	if status != 200 {
		return nil, fmt.Errorf("search: status %d", status)
	}
	hits := parse(body)
	g.mu.Lock()
	if len(g.order) >= maxSearches {
		delete(g.results, g.order[0])
		g.order = g.order[1:]
	}
	g.results[q] = found{hits, time.Now().Add(searchTTL)}
	g.order = append(g.order, q)
	g.mu.Unlock()
	return hits, nil
}

func parse(body []byte) []Hit {
	var page struct {
		Cards []struct {
			ID     string `json:"id"`
			Title  string `json:"title"`
			Issuer *struct {
				ZH string `json:"zh"`
				EN string `json:"en"`
			} `json:"issuer"`
			Images map[string]string `json:"images"`
		} `json:"cards"`
	}
	if json.Unmarshal(body, &page) != nil {
		return []Hit{}
	}
	hits := make([]Hit, 0, min(len(page.Cards), maxResults))
	seen := map[string]bool{}
	for _, c := range page.Cards {
		path, short := c.Images["w640"], idPattern.MatchString(c.ID)
		m := pathPattern.FindStringSubmatch(path)
		if !short || m == nil || m[1] != c.ID || !versPattern.MatchString(m[2]) || seen[c.ID] {
			continue
		}
		seen[c.ID] = true
		issuer := ""
		if c.Issuer != nil {
			issuer = strings.TrimSpace(c.Issuer.ZH)
			if issuer == "" {
				issuer = strings.TrimSpace(c.Issuer.EN)
			}
		}
		hits = append(hits, Hit{ID: c.ID, Version: m[2], Title: strings.TrimSpace(c.Title), Issuer: issuer})
	}
	slices.SortStableFunc(hits, func(a, b Hit) int { return strings.Compare(a.Title, b.Title) })
	return hits[:min(len(hits), maxResults)]
}

// Preview returns a small WebP of one card art for the picker, as the gallery serves it.
func (g *Gallery) Preview(ctx context.Context, id, version string) ([]byte, error) {
	if err := refOK(id, version); err != nil {
		return nil, err
	}
	body, status, err := g.get(ctx, "/img/cards/"+id+"/"+version+"/w640.webp", maxPreview)
	switch {
	case err != nil:
		return nil, err
	case status == 404:
		return nil, ErrNotFound
	case status != 200:
		return nil, fmt.Errorf("preview %s: status %d", id, status)
	case !isImage(body):
		return nil, fmt.Errorf("preview %s: not an image", id)
	}
	return body, nil
}

// Picture downloads the full picture of one design, for the user who picked it.
func (g *Gallery) Picture(ctx context.Context, id, version string) ([]byte, error) {
	if err := refOK(id, version); err != nil {
		return nil, err
	}
	body, status, err := g.get(ctx, "/img/cards/"+id+"/"+version+"/card.png", maxCardBytes)
	switch {
	case err != nil:
		return nil, err
	case status == 404:
		return nil, ErrNotFound
	case status != 200:
		return nil, fmt.Errorf("card %s: status %d", id, status)
	case !bytes.HasPrefix(body, pngSign):
		return nil, fmt.Errorf("card %s: not a PNG", id)
	}
	return body, nil
}

func refOK(id, version string) error {
	if !idPattern.MatchString(id) || !versPattern.MatchString(version) {
		return ErrNotFound
	}
	return nil
}

func isImage(body []byte) bool {
	return bytes.HasPrefix(body, pngSign) || bytes.HasPrefix(body, jpegSign) ||
		(len(body) > 12 && string(body[0:4]) == "RIFF" && string(body[8:12]) == "WEBP")
}
