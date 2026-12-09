package server

import (
	"errors"
	"io"
	"net/http"
	"regexp"
	"time"

	"deckhand/internal/media"
	"deckhand/internal/wallet"
)

// maxFaceUpload bounds a face upload: a picture from a phone, before the server scales it.
const maxFaceUpload = 24 << 20

// faceName is a stored face: the SHA-256 of the WebP, which is also its address.
var faceName = regexp.MustCompile(`^[0-9a-f]{64}\.webp$`)

// faceUpload stores a card face the user chose from their own files, and answers with the path the
// card keeps. The server crops and scales it, so what is stored is exactly what a face draws.
func (s server) faceUpload(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	// A large photo over a slow connection takes longer than the server allows an ordinary request.
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(5 * time.Minute))
	picture, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxFaceUpload))
	if _, tooBig := errors.AsType[*http.MaxBytesError](err); tooBig {
		fail(w, 413, "图片太大了，请选择 24 MB 以内的图片")
		return
	}
	if err != nil {
		fail(w, 400, "图片没有传完，请检查网络后重试")
		return
	}
	s.storeFace(w, r, picture, "无法识别这张图片，请选择 PNG、JPEG 或 WebP 格式的图片")
}

// storeFace cuts a picture into a card face, stores it and answers with the path the card keeps.
func (s server) storeFace(w http.ResponseWriter, r *http.Request, picture []byte, unreadable string) {
	face, err := media.Face(r.Context(), picture)
	switch {
	case errors.Is(err, media.ErrPicture):
		fail(w, 400, unreadable)
		return
	case errors.Is(err, media.ErrTooLarge):
		fail(w, 413, "图片像素太多，请选择 5000 万像素以内的图片")
		return
	case err != nil:
		internal(w, err)
		return
	}
	name, err := s.images.Put(face, ".webp")
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, map[string]string{"image": wallet.FacePath(name)})
}

// face serves a stored card face to a signed-in user. A face is named by its content, so the
// address of one picture never shows another, and the browser can keep it for good.
func (s server) face(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.current(w, r); !ok {
		return
	}
	name := r.PathValue("name")
	if !faceName.MatchString(name) {
		fail(w, 404, "找不到这张卡面图片")
		return
	}
	f, err := s.images.Open(name)
	if err != nil {
		fail(w, 404, "找不到这张卡面图片")
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	http.ServeContent(w, r, "", time.Time{}, f)
}
