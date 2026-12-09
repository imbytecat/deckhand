// Package server implements Deckhand's HTTP API, sessions and single-page-app serving.
package server

import (
	"context"
	"database/sql"
	"net/http"
	"net/netip"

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
	// Images holds card faces and carrier icons, as files next to the database.
	Images *media.Store
	// TrustedProxies are the reverse proxies whose X-Forwarded-For names the client.
	TrustedProxies []netip.Prefix
}

// New returns the HTTP handler serving the API and the web client.
func New(cfg Config) http.Handler {
	return server{db: cfg.DB, secure: cfg.Secure, version: cfg.Version, images: cfg.Images, proxies: cfg.TrustedProxies}.handler()
}

type server struct {
	db      *sql.DB
	secure  bool
	version string
	// images stores card faces and carrier icons on disk; a wallet keeps only their paths.
	images  *media.Store
	proxies []netip.Prefix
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
		s.carriers = carriers.New("", s.db)
	}
	if s.art == nil {
		s.art = cardart.New("")
	}
	// Each group shares one budget per client and minute across its routes.
	signIn := s.limit(30, "登录或注册的尝试太频繁，请一分钟后再试")
	sensitive := s.limit(30, "操作太频繁，请一分钟后再试")
	// upstream asks another site or processes a picture; previews are many small pictures a list shows.
	upstream := s.limit(60, "请求太频繁，请一分钟后再试")
	previews := s.limit(600, "请求太频繁，请一分钟后再试")
	external := s.limit(120, "API 请求太频繁，请一分钟后再试")

	api := http.NewServeMux()
	api.HandleFunc("GET /api/fx", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := s.current(w, r); ok {
			s.fx(w, r)
		}
	})
	api.Handle("GET /api/carriers", upstream(http.HandlerFunc(s.carrierSearch)))
	api.Handle("GET /api/carriers/icons/{scope}/{name}", previews(http.HandlerFunc(s.carrierIcon)))
	api.Handle("GET /api/art", upstream(http.HandlerFunc(s.artSearch)))
	api.Handle("GET /api/art/{id}/{version}/preview", previews(http.HandlerFunc(s.artPreview)))
	api.Handle("POST /api/art/{id}/{version}", upstream(http.HandlerFunc(s.artPick)))
	api.Handle("POST /api/images", upstream(http.HandlerFunc(s.faceUpload)))
	api.HandleFunc("GET /api/images/{name}", s.face)
	api.Handle("POST /api/register", signIn(http.HandlerFunc(s.register)))
	api.Handle("POST /api/login", signIn(http.HandlerFunc(s.login)))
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
	return s.headers(http.NewCrossOriginProtection().Handler(mux))
}
