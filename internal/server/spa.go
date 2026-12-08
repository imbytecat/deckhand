package server

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// spa serves built assets and falls back to index.html so client-side routes survive reloads.
// Files under assets/ have a content hash in their names, so browsers may keep them for good.
func spa(assets fs.FS) http.Handler {
	files := http.FileServerFS(assets)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		_, err := fs.Stat(assets, name)
		switch {
		case strings.HasPrefix(name, "assets/"):
			if err == nil {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
		case name != "" && err != nil:
			http.ServeFileFS(w, r, assets, "index.html")
			return
		}
		files.ServeHTTP(w, r)
	})
}
