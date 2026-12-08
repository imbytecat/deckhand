package server

import (
	"context"
	"errors"
	"net/http"

	"deckhand/internal/carriers"
)

// carrierDirectory looks up carrier icons; tests replace it with a fake.
type carrierDirectory interface {
	Search(ctx context.Context, region, name string) ([]carriers.Match, error)
	Icon(ctx context.Context, ref string) ([]byte, error)
}

// carrierSearch lists carrier icons of a region that fit a name, for the SIM form.
func (s server) carrierSearch(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	q := r.URL.Query()
	matches, err := s.carriers.Search(r.Context(), q.Get("region"), q.Get("name"))
	if err != nil {
		fail(w, 502, "运营商图标暂时无法获取")
		return
	}
	reply(w, 200, matches)
}

// carrierIcon serves one icon through this server, so the browser never talks to the upstream site.
func (s server) carrierIcon(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	data, err := s.carriers.Icon(r.Context(), r.PathValue("scope")+"/"+r.PathValue("name"))
	if errors.Is(err, carriers.ErrNotFound) {
		fail(w, 404, "找不到这个运营商图标")
		return
	}
	if err != nil {
		fail(w, 502, "运营商图标暂时无法获取")
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "private, max-age=604800")
	w.Write(data)
}
