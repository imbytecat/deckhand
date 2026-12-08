package server

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"time"

	"deckhand/internal/cardart"
	"deckhand/internal/media"
)

// artSource looks up card art; tests replace it with a fake.
type artSource interface {
	Search(ctx context.Context, query string) ([]cardart.Hit, error)
	Preview(ctx context.Context, id, version string) ([]byte, error)
	Picture(ctx context.Context, id, version string) ([]byte, error)
}

// artLimits keep what one account keeps from growing past what a wall of cards needs: only designs
// a user actually picked are stored, and old ones make room for new.
const (
	maxArtBytes  = 64 << 20
	maxArtPieces = 60
	maxArtKey    = 40
)

// artSearch finds card art in the gallery for the picker in the card form. The gallery is a source
// only: results carry paths on this server, so the picker never sends the browser there.
func (s server) artSearch(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	hits, err := s.art.Search(r.Context(), r.URL.Query().Get("q"))
	if err != nil {
		fail(w, 502, "卡面库暂时无法访问")
		return
	}
	reply(w, 200, hits)
}

// artPreview proxies the small picture the picker shows. Nothing is kept: previews are for choosing.
func (s server) artPreview(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	body, err := s.art.Preview(r.Context(), r.PathValue("id"), r.PathValue("version"))
	if errors.Is(err, cardart.ErrNotFound) {
		fail(w, 404, "找不到这张卡面")
		return
	}
	if err != nil {
		fail(w, 502, "卡面库暂时无法访问")
		return
	}
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	_, _ = w.Write(body)
}

// artPick turns a design the user chose into this card's face: the full picture is downloaded from
// the gallery once, cropped and scaled here, and saved as a file of its own. The answer is the path
// the card keeps, so from then on the face is served by this app and the gallery is not needed.
func (s server) artPick(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	id, version := r.PathValue("id"), r.PathValue("version")
	if !artRefOK(id, version) {
		fail(w, 404, "找不到这张卡面")
		return
	}
	picture, err := s.artPicture(r, a.ID, id, version)
	if errors.Is(err, cardart.ErrNotFound) {
		fail(w, 404, "找不到这张卡面")
		return
	}
	if err != nil {
		fail(w, 502, "卡面库暂时无法访问")
		return
	}
	face, err := media.Face(picture)
	if err != nil {
		fail(w, 400, "无法识别这张卡面的图片")
		return
	}
	name, err := s.faces.Save(a.ID, face)
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, map[string]string{"image": media.URLPath(name)})
}

// artPicture returns the full picture of a design, from the copy kept for this account or from the
// gallery, in which case a copy is kept.
func (s server) artPicture(r *http.Request, userID int64, id, version string) ([]byte, error) {
	art := id + "/" + version
	if body, found := s.savedArt(userID, art); found {
		return body, nil
	}
	body, err := s.art.Picture(r.Context(), id, version)
	if err != nil {
		return nil, err
	}
	if err = s.saveArt(userID, art, body); err != nil {
		// Keeping the copy is an optimisation; the picture is already in hand.
		_ = err
	}
	return body, nil
}

// artCopy serves the full picture of a design this account picked, for a preview of the whole card.
func (s server) artCopy(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	id, version := r.PathValue("id"), r.PathValue("version")
	if !artRefOK(id, version) {
		fail(w, 404, "找不到这张卡面")
		return
	}
	body, err := s.artPicture(r, a.ID, id, version)
	if errors.Is(err, cardart.ErrNotFound) {
		fail(w, 404, "找不到这张卡面")
		return
	}
	if err != nil {
		fail(w, 502, "卡面库暂时无法访问")
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	_, _ = w.Write(body)
}

// artRefOK reports whether an id and version can name a design: the gallery's own shapes, checked
// here so neither is ever pasted into a path or a query.
func artRefOK(id, version string) bool {
	return artIDPattern.MatchString(id) && artVersionPattern.MatchString(version)
}

var (
	artIDPattern      = regexp.MustCompile(`^[A-Za-z0-9_-]{6,24}$`)
	artVersionPattern = regexp.MustCompile(`^v[0-9]{1,3}$`)
)

// savedArt returns a design this account kept earlier.
func (s server) savedArt(userID int64, art string) ([]byte, bool) {
	var image []byte
	err := s.db.QueryRow("SELECT image FROM card_art WHERE user_id=? AND art=?", userID, art).Scan(&image)
	return image, err == nil && len(image) > 0
}

// saveArt keeps a picked design with the account, dropping the oldest ones when the account holds
// more than it needs.
func (s server) saveArt(userID int64, art string, image []byte) error {
	if len(art) > maxArtKey || len(image) > maxArtBytes {
		return nil
	}
	var held int
	var bytesHeld int64
	if err := s.db.QueryRow("SELECT COUNT(*), COALESCE(SUM(LENGTH(image)), 0) FROM card_art WHERE user_id=?", userID).Scan(&held, &bytesHeld); err != nil {
		return err
	}
	for held >= maxArtPieces || bytesHeld+int64(len(image)) > maxArtBytes {
		res, err := s.db.Exec(`DELETE FROM card_art WHERE user_id=? AND art IN
			(SELECT art FROM card_art WHERE user_id=? ORDER BY saved LIMIT 1)`, userID, userID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			break
		}
		held--
		if err = s.db.QueryRow("SELECT COALESCE(SUM(LENGTH(image)), 0) FROM card_art WHERE user_id=?", userID).Scan(&bytesHeld); err != nil {
			return err
		}
	}
	_, err := s.db.Exec(`INSERT INTO card_art(user_id, art, image, saved) VALUES(?, ?, ?, ?)
		ON CONFLICT(user_id, art) DO UPDATE SET image=excluded.image, saved=excluded.saved`,
		userID, art, image, time.Now().Unix())
	return err
}
