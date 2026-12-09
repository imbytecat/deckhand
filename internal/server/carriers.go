package server

import (
	"context"
	"errors"
	"net/http"
	"time"

	"deckhand/internal/carriers"
	"deckhand/internal/wallet"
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
		fail(w, 502, "运营商图标暂时连不上，可以先不选图标")
		return
	}
	reply(w, 200, matches)
}

// carrierIcon serves one icon through this server, so the browser never talks to the icon site.
// The first request downloads the icon and keeps it with the images; it is served from there on,
// so a number keeps its icon even if the catalog drops it or the icon site goes away.
func (s server) carrierIcon(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	ref := r.PathValue("scope") + "/" + r.PathValue("name")
	if !wallet.IconOK(ref) {
		fail(w, 404, "找不到这个运营商图标")
		return
	}
	name := "carriers/" + ref + ".png"
	if f, err := s.images.Open(name); err == nil {
		defer f.Close()
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Cache-Control", "private, max-age=604800")
		http.ServeContent(w, r, "", time.Time{}, f)
		return
	}
	icon, err := s.carriers.Icon(r.Context(), ref)
	if errors.Is(err, carriers.ErrNotFound) {
		fail(w, 404, "找不到这个运营商图标")
		return
	}
	if err != nil {
		fail(w, 502, "运营商图标暂时连不上，请稍后再试")
		return
	}
	if err = s.images.Keep(name, icon); err != nil {
		internal(w, err)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "private, max-age=604800")
	_, _ = w.Write(icon)
}
