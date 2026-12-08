package server

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"deckhand/internal/wallet"
)

type account struct {
	ID      int64
	Email   string
	Version int64
	Data    json.RawMessage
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
	if !validAddress(email) || len(input.Password) < 8 || len(input.Password) > 72 {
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
	var err error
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
	data, err := json.Marshal(wallet.Empty())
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

func validAddress(s string) bool {
	addr, err := mail.ParseAddress(s)
	return err == nil && addr.Address == s && len(s) <= 254
}

func (s server) logout(w http.ResponseWriter, r *http.Request) {
	if _, err := s.db.Exec("DELETE FROM sessions WHERE token=?", sessionHash(r)); err != nil {
		internal(w, err)
		return
	}
	s.setCookie(w, r, "", -1)
	reply(w, 200, struct{}{})
}
