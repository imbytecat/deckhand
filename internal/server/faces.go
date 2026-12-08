package server

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"deckhand/internal/media"
	"deckhand/internal/wallet"
)

// maxFaceUpload bounds a face upload: a picture from a phone, before the server scales it.
const maxFaceUpload = 24 << 20

// faceUpload stores a card face the user chose from their own files, and answers with the path the
// card keeps. The server crops and scales it, so what is stored is exactly what a face draws.
func (s server) faceUpload(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	limit := http.MaxBytesReader(w, r.Body, maxFaceUpload)
	picture, err := io.ReadAll(limit)
	if err != nil {
		fail(w, 413, "图片太大，请选择 24 MB 以内的图片")
		return
	}
	name, err := s.faces.Save(a.ID, picture)
	if errors.Is(err, media.ErrPicture) {
		fail(w, 400, "无法识别这张图片，请选择 PNG、JPEG 或 WebP")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, map[string]string{"image": media.URLPath(name)})
}

// face serves a stored card face. Files are named by the server and scoped to the account that
// saved them, so a path from one wallet never reaches another's picture.
func (s server) face(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	name := "c/" + strings.TrimPrefix(r.URL.Path, "/api/images/")
	data, err := s.faces.Read(a.ID, name)
	if errors.Is(err, media.ErrNotFound) || errors.Is(err, media.ErrName) {
		fail(w, 404, "找不到这张卡面")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	w.Header().Set("Content-Type", "image/webp")
	// Faces are named by content-free random names and never rewritten, so they can be kept.
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = w.Write(data)
}

// discardUnusedFaces removes the pictures no card refers to any more: the card was deleted, or its
// picture was replaced. It runs after a save, so a picture another tab is still showing is not
// pulled away before that tab saves.
func (s server) discardUnusedFaces(userID int64, w wallet.Wallet) {
	used := make(map[string]bool, len(w.Cards))
	for _, c := range w.Cards {
		used[c.Image] = true
	}
	names, err := s.faces.Names(userID)
	if err != nil {
		return
	}
	for _, name := range names {
		if !used[media.URLPath(name)] {
			_ = s.faces.Remove(userID, name)
		}
	}
}
