package server

import (
	"context"
	"errors"
	"net/http"

	"deckhand/internal/cardart"
)

// artSource looks up card art; tests replace it with a fake.
type artSource interface {
	Search(ctx context.Context, query string) ([]cardart.Hit, error)
	Preview(ctx context.Context, id, version string) ([]byte, error)
	Picture(ctx context.Context, id, version string) ([]byte, error)
}

// artSearch finds card art in the gallery for the picker in the card form. The gallery is a source
// only: the picker asks this server for previews and picks, so the browser never goes there.
func (s server) artSearch(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	hits, err := s.art.Search(r.Context(), r.URL.Query().Get("q"))
	if err != nil {
		fail(w, 502, "卡面库暂时连不上，请稍后再搜，或上传自己的图片")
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
		fail(w, 404, "卡面库里没有这张卡面")
		return
	}
	if err != nil {
		fail(w, 502, "卡面库暂时连不上，请稍后再试")
		return
	}
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	_, _ = w.Write(body)
}

// artPick turns a design the user chose into this card's face: the full picture is downloaded from
// the gallery once, cut into a face here and stored. The answer is the path the card keeps, so from
// then on the face is served by this app and the gallery is not needed.
func (s server) artPick(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	picture, err := s.art.Picture(r.Context(), r.PathValue("id"), r.PathValue("version"))
	if errors.Is(err, cardart.ErrNotFound) {
		fail(w, 404, "卡面库里没有这张卡面")
		return
	}
	if err != nil {
		fail(w, 502, "卡面库暂时连不上，请稍后再试")
		return
	}
	s.storeFace(w, r, picture, "卡面库给的图片无法识别，请换一张")
}
