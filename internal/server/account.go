package server

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"deckhand/internal/mail"
)

// checkPassword verifies the signed-in account's current password.
func (s server) checkPassword(w http.ResponseWriter, a account, password string) bool {
	var hash []byte
	if err := s.db.QueryRow("SELECT password FROM accounts WHERE id=?", a.ID).Scan(&hash); err != nil {
		internal(w, err)
		return false
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil {
		fail(w, 403, "当前密码不正确")
		return false
	}
	return true
}

// changePassword sets a new password and signs out every other session.
func (s server) changePassword(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	var input struct{ Current, Next string }
	if !readBody(w, r, &input) {
		return
	}
	if len(input.Next) < 8 || len(input.Next) > 72 {
		fail(w, 400, "新"+passwordRule)
		return
	}
	if !s.checkPassword(w, a, input.Current) {
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(input.Next), bcrypt.DefaultCost)
	if err == nil {
		_, err = s.db.Exec("UPDATE accounts SET password=? WHERE id=?", hash, a.ID)
	}
	if err == nil {
		_, err = s.db.Exec("DELETE FROM sessions WHERE user_id=? AND token<>?", a.ID, sessionHash(r))
	}
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, struct{}{})
}

// deleteAccount removes the account; its wallet, sessions, API keys and split links cascade. Image
// files stay: they are named by their content, so another card may show the same one.
func (s server) deleteAccount(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	var input struct{ Password string }
	if !readBody(w, r, &input) || !s.checkPassword(w, a, input.Password) {
		return
	}
	if s.lastAdminWithOthers(a.ID) {
		fail(w, 409, "你是唯一的管理员，请先在管理后台把其他人设为管理员")
		return
	}
	if _, err := s.db.Exec("DELETE FROM accounts WHERE id=?", a.ID); err != nil {
		internal(w, err)
		return
	}
	s.setCookie(w, r, "", -1)
	reply(w, 200, struct{}{})
}

// newToken returns a random bearer token and the SHA-256 hash that is stored in its place.
func newToken() (string, []byte) {
	var raw [32]byte
	rand.Read(raw[:])
	token := hex.EncodeToString(raw[:])
	hash := sha256.Sum256([]byte(token))
	return token, hash[:]
}

// Links to set a password. Nobody but the account holder ever learns a password: administrators
// and the server operator hand out these single-use links instead of temporary passwords.
const (
	resetTTL      = 60 * 60          // "forgot password" and the reset-password command
	adminResetTTL = 24 * 60 * 60     // resets by an administrator, often passed on by hand
	welcomeTTL    = 3 * 24 * 60 * 60 // accounts created by an administrator
)

// issueReset creates a single-use link token for an account, replacing earlier ones; only its hash is stored.
func (s server) issueReset(userID, ttl int64) (string, error) {
	token, hash := newToken()
	now := time.Now().Unix()
	if _, err := s.db.Exec("DELETE FROM password_resets WHERE user_id=? OR expires<=?", userID, now); err != nil {
		return "", err
	}
	_, err := s.db.Exec("INSERT INTO password_resets(token,user_id,expires) VALUES(?,?,?)", hash, userID, now+ttl)
	return token, err
}

// ResetLink is the `deckhand reset-password <email>` command: it prints a one-hour link instead of setting a password.
func ResetLink(db *sql.DB, email string) (string, error) {
	s := server{db: db}
	var id int64
	err := db.QueryRow("SELECT id FROM accounts WHERE email=?", strings.ToLower(strings.TrimSpace(email))).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", fmt.Errorf("找不到账户 %s，请检查邮箱有没有拼错", email)
	}
	if err != nil {
		return "", err
	}
	cfg, err := s.settings()
	if err != nil {
		return "", err
	}
	token, err := s.issueReset(id, resetTTL)
	if err != nil {
		return "", err
	}
	if cfg.SiteURL == "" {
		return "<站点地址>/reset/" + token, nil
	}
	return cfg.link("/reset/" + token), nil
}

// resetCooldown spaces out reset emails to one address, so the form cannot be used to flood an inbox.
const resetCooldown = 60

// forgotPassword emails a reset link. The answer is the same whether or not the email is
// registered, and delivery happens in the background so the reply never waits on the provider.
func (s server) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var input struct{ Email string }
	if !readBody(w, r, &input) {
		return
	}
	cfg, err := s.settings()
	if err != nil {
		internal(w, err)
		return
	}
	if !cfg.mailReady() {
		fail(w, 503, "邮件服务未配置，请联系管理员重置密码")
		return
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	// Only reset links count toward the cooldown; a fresh welcome link must not hold back a reset email.
	var id int64
	var recent bool
	now := time.Now().Unix()
	err = s.db.QueryRow("SELECT id,EXISTS(SELECT 1 FROM password_resets p WHERE p.user_id=accounts.id AND p.expires>? AND p.expires<=?) FROM accounts WHERE email=?",
		now+resetTTL-resetCooldown, now+resetTTL, email).Scan(&id, &recent)
	if err == nil && !recent {
		token, err := s.issueReset(id, resetTTL)
		if err != nil {
			internal(w, err)
			return
		}
		s.sendLater(mail.ResetEmail(cfg.SiteURL, email, token, "1 小时"))
	}
	reply(w, 200, struct{}{})
}

// resetWithToken sets a new password from an emailed link, signs out every session and signs this browser in.
func (s server) resetWithToken(w http.ResponseWriter, r *http.Request) {
	var input struct{ Token, Password string }
	if !readBody(w, r, &input) {
		return
	}
	if len(input.Password) < 8 || len(input.Password) > 72 {
		fail(w, 400, "新"+passwordRule)
		return
	}
	hash := sha256.Sum256([]byte(input.Token))
	password, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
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
	a := account{}
	err = tx.QueryRow("SELECT a.id,a.email FROM password_resets p JOIN accounts a ON a.id=p.user_id WHERE p.token=? AND p.expires>?", hash[:], time.Now().Unix()).Scan(&a.ID, &a.Email)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 400, "链接无效或已过期，请回到登录页点「忘记密码？」重新获取")
		return
	}
	if err == nil {
		_, err = tx.Exec("UPDATE accounts SET password=? WHERE id=?", password, a.ID)
	}
	if err == nil {
		_, err = tx.Exec("DELETE FROM password_resets WHERE user_id=?", a.ID)
	}
	if err == nil {
		_, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", a.ID)
	}
	if err != nil {
		internal(w, err)
		return
	}
	s.finishSignIn(w, r, tx, a)
}
