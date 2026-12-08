package server

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// spa serves built assets and falls back to index.html so client-side routes survive reloads.
func spa(assets fs.FS) http.Handler {
	files := http.FileServerFS(assets)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name != "" && !strings.HasPrefix(name, "assets/") {
			if _, err := fs.Stat(assets, name); err != nil {
				http.ServeFileFS(w, r, assets, "index.html")
				return
			}
		}
		files.ServeHTTP(w, r)
	})
}
