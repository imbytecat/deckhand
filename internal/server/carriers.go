package server

import (
	"context"
	"errors"
	"net/http"
	"strconv"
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
		fail(w, 502, "运营商图标暂时无法获取")
		return
	}
	reply(w, 200, matches)
}

// carrierIcon serves one icon through this server, so the browser never talks to the icon site.
// An icon this account picked before comes from the copy saved then, without asking upstream again.
func (s server) carrierIcon(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	ref := r.PathValue("scope") + "/" + r.PathValue("name")
	if image, ok := s.savedIcon(a.ID, ref); ok {
		writeIcon(w, image, 24*time.Hour)
		return
	}
	data, err := s.carriers.Icon(r.Context(), ref)
	if errors.Is(err, carriers.ErrNotFound) {
		fail(w, 404, "找不到这个运营商图标")
		return
	}
	if err != nil {
		fail(w, 502, "运营商图标暂时无法获取")
		return
	}
	writeIcon(w, data, 7*24*time.Hour)
}

// carrierSave stores the icon a user picked as this account's copy, downloading it once. The copy is
// what the number keeps: the icon catalog can change, or go away, without affecting it.
func (s server) carrierSave(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	ref := r.PathValue("scope") + "/" + r.PathValue("name")
	if !wallet.IconOK(ref) {
		fail(w, 404, "找不到这个运营商图标")
		return
	}
	image, err := s.carriers.Icon(r.Context(), ref)
	if errors.Is(err, carriers.ErrNotFound) {
		fail(w, 404, "找不到这个运营商图标")
		return
	}
	if err != nil {
		fail(w, 502, "运营商图标暂时无法获取")
		return
	}
	if err = s.saveIcon(a.ID, ref, image); err != nil {
		internal(w, err)
		return
	}
	writeIcon(w, image, 24*time.Hour)
}

func writeIcon(w http.ResponseWriter, image []byte, maxAge time.Duration) {
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "private, max-age="+strconv.Itoa(int(maxAge.Seconds())))
	_, _ = w.Write(image)
}

// savedIcon returns the icon this account saved when it picked the icon.
func (s server) savedIcon(userID int64, ref string) ([]byte, bool) {
	if s.db == nil || !wallet.IconOK(ref) {
		return nil, false
	}
	var image []byte
	err := s.db.QueryRow("SELECT image FROM sim_icons WHERE user_id=? AND icon=?", userID, ref).Scan(&image)
	return image, err == nil && len(image) > 0
}

// saveIcon keeps the icon a user picked with the account, so its numbers show it from then on.
func (s server) saveIcon(userID int64, ref string, image []byte) error {
	if !wallet.IconOK(ref) || len(image) == 0 {
		return nil
	}
	_, err := s.db.Exec(`INSERT INTO sim_icons(user_id, icon, image, saved) VALUES(?, ?, ?, ?)
		ON CONFLICT(user_id, icon) DO UPDATE SET image=excluded.image, saved=excluded.saved`,
		userID, ref, image, time.Now().Unix())
	return err
}
