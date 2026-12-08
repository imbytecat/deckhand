// Package server implements Deckhand's HTTP API, sessions and single-page-app serving.
package server

import (
	"context"
	"database/sql"
	"net/http"

	"deckhand/internal/cache"
	"deckhand/internal/cardart"
	"deckhand/internal/carriers"
	"deckhand/internal/fx"
	"deckhand/internal/mail"
	"deckhand/internal/media"
	"deckhand/web"
)

// Config is what New needs from the process that hosts the server.
type Config struct {
	DB *sql.DB
	// Secure marks cookies Secure and sends HSTS, for deployments behind an HTTPS proxy.
	Secure bool
	// Version is the build version shown on the admin system endpoint.
	Version string
	// Cache keeps catalogs fetched from the icon site between runs; nil keeps them in memory only.
	Cache *cache.Store
	// Faces stores the pictures of cards, as files next to the database.
	Faces *media.Store
}

// New returns the HTTP handler serving the API and the web client.
func New(cfg Config) http.Handler {
	return server{db: cfg.DB, secure: cfg.Secure, version: cfg.Version, cache: cfg.Cache, faces: cfg.Faces}.handler()
}

type server struct {
	db      *sql.DB
	secure  bool
	version string
	cache   *cache.Store
	// faces stores card pictures on disk; the wallet keeps only their paths.
	faces *media.Store
	// rates answers reference-rate requests from the database; tests replace it with a fixed table.
	rates rateBook
	// art searches the CardArt gallery; tests replace it with a fake.
	art artSource
	// carriers finds carrier icons; tests replace it with a fake.
	carriers carrierDirectory
	// deliver replaces the mail providers in tests.
	deliver func(ctx context.Context, cfg mail.Settings, m mail.Message) error
}

func (s server) handler() http.Handler {
	if s.rates == nil {
		s.rates = fx.New(s.db)
	}
	if s.carriers == nil {
		s.carriers = carriers.New("", s.cache)
	}
	if s.art == nil {
		s.art = cardart.New("")
	}
	if s.faces == nil {
		s.faces = media.Open("")
	}
	api := http.NewServeMux()
	api.HandleFunc("GET /api/fx", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := s.current(w, r); ok {
			s.fx(w, r)
		}
	})
	sensitive := limit(30, "尝试次数过多，请稍后再试")
	api.HandleFunc("GET /api/carriers", s.carrierSearch)
	api.HandleFunc("GET /api/carriers/icons/{scope}/{name}", s.carrierIcon)
	api.Handle("PUT /api/carriers/icons/{scope}/{name}", sensitive(http.HandlerFunc(s.carrierSave)))
	art := limit(60, "请求过于频繁，请稍后再试")
	api.Handle("GET /api/art", art(http.HandlerFunc(s.artSearch)))
	api.Handle("GET /api/art/{id}/{version}/preview", art(http.HandlerFunc(s.artPreview)))
	api.Handle("GET /api/art/{id}/{version}/card.png", art(http.HandlerFunc(s.artCopy)))
	api.Handle("POST /api/art/{id}/{version}", art(http.HandlerFunc(s.artPick)))
	api.Handle("POST /api/images", art(http.HandlerFunc(s.faceUpload)))
	api.HandleFunc("GET /api/images/{name}", s.face)
	auth := limit(30, "登录或注册请求过于频繁，请稍后再试")(http.HandlerFunc(s.auth))
	api.Handle("POST /api/register", auth)
	api.Handle("POST /api/login", auth)
	api.Handle("POST /api/me/password", sensitive(http.HandlerFunc(s.changePassword)))
	api.Handle("POST /api/me/delete", sensitive(http.HandlerFunc(s.deleteAccount)))
	api.HandleFunc("GET /api/config", s.publicConfig)
	api.Handle("POST /api/password/forgot", sensitive(http.HandlerFunc(s.forgotPassword)))
	api.Handle("POST /api/password/reset", sensitive(http.HandlerFunc(s.resetWithToken)))
	api.HandleFunc("GET /api/admin/system", s.admin(s.adminSystem))
	api.Handle("GET /api/admin/backup", sensitive(s.admin(s.adminBackup)))
	api.HandleFunc("GET /api/admin/users", s.admin(s.adminUsers))
	api.Handle("POST /api/admin/users", sensitive(s.admin(s.createUser)))
	api.HandleFunc("POST /api/admin/users/{id}/role", s.admin(s.setRole))
	api.Handle("POST /api/admin/users/{id}/reset", sensitive(s.admin(s.adminReset)))
	api.HandleFunc("DELETE /api/admin/users/{id}", s.admin(s.adminDeleteUser))
	api.HandleFunc("GET /api/admin/settings", s.admin(s.adminSettings))
	api.HandleFunc("PUT /api/admin/settings", s.admin(s.updateSettings))
	api.Handle("POST /api/admin/mail/test", sensitive(s.admin(s.testMail)))
	api.HandleFunc("GET /api/me/keys", s.listKeys)
	api.HandleFunc("POST /api/me/keys", s.createKey)
	api.HandleFunc("DELETE /api/me/keys/{id}", s.deleteKey)
	api.HandleFunc("GET /api/me/split/links", s.splitLinks)
	api.Handle("PUT /api/me/split/links/{person}", sensitive(http.HandlerFunc(s.inviteMember)))
	api.HandleFunc("DELETE /api/me/split/links/{person}", s.unlinkMember)
	api.HandleFunc("GET /api/me/split/shared", s.sharedWithMe)
	api.HandleFunc("DELETE /api/me/split/shared/{id}", s.leaveShared)
	api.Handle("GET /api/invites/{token}", sensitive(http.HandlerFunc(s.inviteInfo)))
	api.Handle("POST /api/invites/{token}/accept", sensitive(http.HandlerFunc(s.acceptInvite)))
	external := limit(120, "请求过于频繁，请稍后再试")
	api.Handle("GET /api/v1/cards", external(s.keyed(s.apiCards)))
	api.Handle("GET /api/v1/expenses", external(s.keyed(s.apiExpenses)))
	api.Handle("POST /api/v1/expenses", external(s.keyed(s.apiCreateExpense)))
	api.Handle("DELETE /api/v1/expenses/{id}", external(s.keyed(s.apiDeleteExpense)))
	api.HandleFunc("GET /api/me/wallet", s.getWallet)
	api.HandleFunc("PUT /api/me/wallet", s.save)
	api.HandleFunc("POST /api/logout", s.logout)
	mux := http.NewServeMux()
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		api.ServeHTTP(w, r)
	})
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := s.db.PingContext(r.Context()); err != nil {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("ok\n"))
	})
	mux.Handle("/", spa(web.Assets()))
	return s.headers().Handler(http.NewCrossOriginProtection().Handler(mux))
}
