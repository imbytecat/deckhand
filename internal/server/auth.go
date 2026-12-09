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
		fail(w, 401, "登录已失效，请重新登录")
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

// credentials reads the email and password a sign-in or sign-up form sends.
func credentials(w http.ResponseWriter, r *http.Request) (email, password, invite string, ok bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	// Invite is a split invite token; it lets its holder sign up while registration is closed.
	var input struct{ Email, Password, Invite string }
	if !readBody(w, r, &input) {
		return "", "", "", false
	}
	email = strings.ToLower(strings.TrimSpace(input.Email))
	if !validAddress(email) {
		fail(w, 400, "邮箱格式不对，请检查后重新输入")
		return "", "", "", false
	}
	if len(input.Password) < 8 || len(input.Password) > 72 {
		fail(w, 400, passwordRule)
		return "", "", "", false
	}
	return email, input.Password, input.Invite, true
}

// passwordRule is the one password rule, in the words the forms use: bcrypt reads at most 72 bytes.
const passwordRule = "密码要 8 到 72 个字符（一个汉字算 3 个）"

func (s server) login(w http.ResponseWriter, r *http.Request) {
	email, password, _, ok := credentials(w, r)
	if !ok {
		return
	}
	a := account{Email: email}
	var hash []byte
	err := s.db.QueryRow("SELECT id,password FROM accounts WHERE email=?", email).Scan(&a.ID, &hash)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil) {
		fail(w, 401, "邮箱或密码不正确")
		return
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
	s.finishSignIn(w, r, tx, a)
}

func (s server) register(w http.ResponseWriter, r *http.Request) {
	email, password, invite, ok := credentials(w, r)
	if !ok {
		return
	}
	if !s.mayRegister(invite) {
		fail(w, 403, "这里暂不开放注册。请向管理员要一个账户，或用收到的分账邀请链接注册")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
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
	a := account{Email: email}
	a.ID, err = createAccount(tx, email, hash)
	if errors.Is(err, errTaken) {
		fail(w, 409, "这个邮箱已经注册过了，请直接登录")
		return
	}
	if err != nil {
		internal(w, err)
		return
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

// Sessions last 30 days from sign-in and are not extended.
const sessionTTL = 30 * 24 * 60 * 60

// finishSignIn opens a session inside tx, notes the sign-in, commits, sets the cookie and replies
// with the account.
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
	if _, err := tx.Exec("UPDATE accounts SET last_login=? WHERE id=?", now, a.ID); err != nil {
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
