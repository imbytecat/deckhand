package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/mail"
	"os"
	"os/signal"
	"path"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/httprate"
	"github.com/unrolled/secure"
	"golang.org/x/crypto/bcrypt"

	"deckhand/web"
)

type server struct {
	db     *sql.DB
	secure bool
	// rates fetches reference FX quotes; tests replace it with a fixed table.
	rates func(ctx context.Context, base, date string) (map[string]fxQuote, error)
	// deliver replaces the mail providers in tests.
	deliver func(ctx context.Context, cfg MailSettings, m Message) error
}
type account struct {
	ID      int64
	Email   string
	Version int64
	Data    json.RawMessage
}

func reply(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
func fail(w http.ResponseWriter, status int, message string) {
	reply(w, status, map[string]string{"error": message})
}
func internal(w http.ResponseWriter, err error) {
	slog.Error("request failed", "err", err)
	fail(w, 500, "保存失败，请稍后重试")
}
func readBody(w http.ResponseWriter, r *http.Request, out any) bool {
	t, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if t != "application/json" {
		fail(w, 415, "需要 JSON 请求")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 24<<20))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil || d.Decode(&struct{}{}) != io.EOF {
		fail(w, 400, "提交的数据格式有误")
		return false
	}
	return true
}

func sessionHash(r *http.Request) []byte {
	c, err := r.Cookie("deckhand_session")
	if err != nil || len(c.Value) != 64 {
		return nil
	}
	hash := sha256.Sum256([]byte(c.Value))
	return hash[:]
}
func (s server) current(w http.ResponseWriter, r *http.Request) (account, bool) {
	var a account
	err := s.db.QueryRow(`SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.user_id WHERE s.token=? AND s.expires>?`, sessionHash(r), time.Now().Unix()).Scan(&a.ID, &a.Email)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 401, "请登录账户")
		return a, false
	}
	if err != nil {
		internal(w, err)
		return a, false
	}
	return a, true
}

type walletReader interface{ QueryRow(string, ...any) *sql.Row }

func readWallet(reader walletReader, a *account) error {
	var raw string
	err := reader.QueryRow("SELECT version,data FROM wallets WHERE user_id=?", a.ID).Scan(&a.Version, &raw)
	if err == nil {
		a.Data = json.RawMessage(raw)
	}
	return err
}
func revision(user, version int64) string { return fmt.Sprintf(`"wallet-%d-%d"`, user, version) }
func (s server) envelope(w http.ResponseWriter, a account) {
	tag := revision(a.ID, a.Version)
	w.Header().Set("ETag", tag)
	reply(w, 200, map[string]any{"email": a.Email, "admin": s.isAdmin(a.ID), "version": a.Version, "revision": tag, "data": a.Data})
}
func (s server) setCookie(w http.ResponseWriter, r *http.Request, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "deckhand_session", Value: value, Path: "/", MaxAge: age, HttpOnly: true, Secure: s.secure || r.TLS != nil, SameSite: http.SameSiteLaxMode})
}
func (s server) auth(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	// Invite is a split invite token; it lets its holder sign up while registration is closed.
	var input struct{ Email, Password, Invite string }
	if !readBody(w, r, &input) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email || len(email) > 254 || len(input.Password) < 8 || len(input.Password) > 72 {
		fail(w, 400, "请输入有效邮箱和 8 至 72 字节的密码")
		return
	}
	a := account{Email: email}
	registering := r.URL.Path == "/api/register"
	if registering && !s.mayRegister(input.Invite) {
		fail(w, 403, "注册未开放，请向管理员要账户，或使用收到的邀请链接注册")
		return
	}
	var password []byte
	if registering {
		password, err = bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
	} else {
		err = s.db.QueryRow("SELECT id,password FROM accounts WHERE email=?", email).Scan(&a.ID, &password)
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, 401, "邮箱或密码错误")
			return
		}
		if err == nil && bcrypt.CompareHashAndPassword(password, []byte(input.Password)) != nil {
			fail(w, 401, "邮箱或密码错误")
			return
		}
	}
	if err != nil {
		internal(w, err)
		return
	}
	tx, err := s.db.Begin()
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback()
	if registering {
		a.ID, err = createAccount(tx, email, password)
		if errors.Is(err, errTaken) {
			fail(w, 409, "该邮箱已注册")
			return
		}
		if err != nil {
			internal(w, err)
			return
		}
	}
	s.finishSignIn(w, r, tx, a)
}

var errTaken = errors.New("email taken")

// createAccount adds an account with an empty wallet. The first account becomes an administrator.
func createAccount(tx *sql.Tx, email string, passwordHash []byte) (int64, error) {
	var id int64
	err := tx.QueryRow("INSERT INTO accounts(email,password) VALUES(?,?) ON CONFLICT(email) DO NOTHING RETURNING id", email, passwordHash).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, errTaken
	}
	if err != nil {
		return 0, err
	}
	data, err := json.Marshal(emptyWallet())
	if err == nil {
		_, err = tx.Exec("INSERT INTO wallets(user_id,data) VALUES(?,?)", id, string(data))
	}
	if err == nil {
		// The first account becomes the administrator.
		_, err = tx.Exec("INSERT INTO admins(user_id) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM admins)", id)
	}
	return id, err
}

// Sessions last 30 days from sign-in and are not extended, so the newest one tells when the account last signed in.
const sessionTTL = 30 * 24 * 60 * 60

// finishSignIn opens a session inside tx, commits, sets the cookie and replies with the account.
func (s server) finishSignIn(w http.ResponseWriter, r *http.Request, tx *sql.Tx, a account) {
	token, hash := newToken()
	now := time.Now().Unix()
	if _, err := tx.Exec("DELETE FROM sessions WHERE expires<=? OR token=?", now, sessionHash(r)); err != nil {
		internal(w, err)
		return
	}
	if _, err := tx.Exec("INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)", hash, a.ID, now+sessionTTL); err != nil {
		internal(w, err)
		return
	}
	if err := readWallet(tx, &a); err != nil {
		internal(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		internal(w, err)
		return
	}
	s.setCookie(w, r, token, sessionTTL)
	s.envelope(w, a)
}

// mayRegister allows sign-up for the very first account, while registration is open, and for holders of a live invite link.
func (s server) mayRegister(invite string) bool {
	cfg, err := s.settings()
	if err == nil && cfg.Registration {
		return true
	}
	var none bool
	if s.db.QueryRow("SELECT NOT EXISTS(SELECT 1 FROM accounts)").Scan(&none) == nil && none {
		return true
	}
	if invite == "" {
		return false
	}
	_, _, _, err = s.pendingInvite(invite)
	return err == nil
}

func (s server) save(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	tag := r.Header.Get("If-Match")
	if tag == "" {
		fail(w, 428, "请重新加载卡包版本")
		return
	}
	prefix := fmt.Sprintf(`"wallet-%d-`, a.ID)
	value, ok := strings.CutPrefix(tag, prefix)
	value, closed := strings.CutSuffix(value, `"`)
	expected, err := strconv.ParseInt(value, 10, 64)
	if !ok || !closed || err != nil || expected < 1 {
		fail(w, 409, "会话或卡包版本已变化，请刷新后重试")
		return
	}
	var input struct{ Data Wallet }
	if !readBody(w, r, &input) {
		return
	}
	if !input.Data.valid() {
		fail(w, 400, "数据未通过校验，请刷新页面后重试")
		return
	}
	data, _ := json.Marshal(input.Data)
	var version int64
	err = s.db.QueryRow("UPDATE wallets SET data=?,version=version+1 WHERE user_id=? AND version=? RETURNING version", string(data), a.ID, expected).Scan(&version)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 409, "其他设备已更新卡包，请刷新后重试")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	s.pruneLinks(a.ID, input.Data)
	tag = revision(a.ID, version)
	w.Header().Set("ETag", tag)
	reply(w, 200, map[string]any{"version": version, "revision": tag})
}

// peer keys rate limits by the TCP peer: forwarded addresses are trustworthy only at a configured proxy.
func peer(r *http.Request) (string, error) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return httprate.CanonicalizeIP(host), nil
}

func limit(n int, message string) func(http.Handler) http.Handler {
	return httprate.LimitBy(n, time.Minute, peer, httprate.WithLimitHandler(func(w http.ResponseWriter, r *http.Request) {
		fail(w, 429, message)
	}))
}

func (s server) handler() http.Handler {
	if s.rates == nil {
		s.rates = fetchRates
	}
	api := http.NewServeMux()
	api.HandleFunc("GET /api/fx", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := s.current(w, r); ok {
			s.fx(w, r)
		}
	})
	auth := limit(30, "登录或注册请求过于频繁，请稍后再试")(http.HandlerFunc(s.auth))
	api.Handle("POST /api/register", auth)
	api.Handle("POST /api/login", auth)
	sensitive := limit(30, "尝试次数过多，请稍后再试")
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
	walletHandler := func(w http.ResponseWriter, r *http.Request) {
		if a, ok := s.current(w, r); ok {
			if err := readWallet(s.db, &a); err != nil {
				internal(w, err)
				return
			}
			s.envelope(w, a)
		}
	}
	api.HandleFunc("GET /api/me/wallet", walletHandler)
	api.HandleFunc("PUT /api/me/wallet", s.save)
	api.HandleFunc("POST /api/logout", func(w http.ResponseWriter, r *http.Request) {
		if _, err := s.db.Exec("DELETE FROM sessions WHERE token=?", sessionHash(r)); err != nil {
			internal(w, err)
			return
		}
		s.setCookie(w, r, "", -1)
		reply(w, 200, struct{}{})
	})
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

// headers sets the standard browser protections. The client is a single-origin SPA: scripts and
// API calls stay on this origin; card pictures and the smallest font subsets are data URLs; some
// UI libraries inject style elements at runtime. Nothing may use eval (see web/src/lib/zod.ts).
func (s server) headers() *secure.Secure {
	o := secure.Options{
		ContentSecurityPolicy: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
			"connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
		FrameDeny:               true,
		ContentTypeNosniff:      true,
		ReferrerPolicy:          "same-origin",
		PermissionsPolicy:       "camera=(), microphone=(), geolocation=(), payment=()",
		CrossOriginOpenerPolicy: "same-origin",
	}
	if s.secure {
		// Behind an HTTPS proxy the request itself looks like plain HTTP, so send HSTS regardless.
		o.STSSeconds, o.ForceSTSHeader = 31536000, true
	}
	return secure.New(o)
}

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

var version = "dev"

const usage = `用法：
  deckhand                          启动服务
  deckhand reset-password <邮箱>    生成 1 小时内有效的重置链接
  deckhand make-admin <邮箱>        把账户设为管理员
  deckhand -version                 显示版本
`

func main() {
	showVersion := flag.Bool("version", false, "print the Deckhand version")
	flag.Usage = func() { fmt.Fprint(flag.CommandLine.Output(), usage) }
	flag.Parse()
	if *showVersion {
		fmt.Println("Deckhand", version)
		return
	}
	args := flag.Args()
	if len(args) > 0 && (len(args) != 2 || (args[0] != "reset-password" && args[0] != "make-admin")) {
		flag.Usage()
		os.Exit(2)
	}

	path := os.Getenv("DECKHAND_DB")
	if path == "" {
		path = "data/deckhand.db"
	}
	db, err := openDB(path)
	if err != nil {
		fatal("open database", err)
	}
	defer db.Close()
	if len(args) == 2 {
		email := strings.ToLower(strings.TrimSpace(args[1]))
		if args[0] == "make-admin" {
			if err := makeAdmin(db, email); err != nil {
				fatal("make admin", err)
			}
			fmt.Printf("%s 已是管理员。\n", email)
			return
		}
		link, err := resetLink(db, email)
		if err != nil {
			fatal("reset password", err)
		}
		fmt.Printf("在浏览器打开下面的链接，为 %s 设置新密码（1 小时内有效，只能使用一次；设置后其他设备会退出登录）：\n%s\n", email, link)
		return
	}
	addr := os.Getenv("DECKHAND_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	s := server{db: db, secure: os.Getenv("DECKHAND_SECURE_COOKIE") == "1"}
	httpServer := http.Server{Addr: addr, Handler: s.handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 90 * time.Second, MaxHeaderBytes: 16384}

	// Finish in-flight requests on SIGINT/SIGTERM before the database closes.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdown); err != nil {
			slog.Error("shutdown", "err", err)
		}
	}()
	slog.Info("Deckhand listening", "addr", addr, "version", version)
	if err := httpServer.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		fatal("serve", err)
	}
	slog.Info("Deckhand stopped")
}

func fatal(msg string, err error) {
	slog.Error(msg, "err", err)
	os.Exit(1)
}
