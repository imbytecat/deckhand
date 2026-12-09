package server

import (
	"archive/tar"
	"compress/gzip"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"deckhand/internal/mail"
)

// The first account becomes an administrator; administrators manage users and site settings.
// There is always at least one administrator once any account exists.

func (s server) isAdmin(id int64) bool {
	var n int
	return s.db.QueryRow("SELECT count(*) FROM admins WHERE user_id=?", id).Scan(&n) == nil && n > 0
}

// admin wraps handlers that need an administrator session.
func (s server) admin(next func(http.ResponseWriter, *http.Request, account)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		a, ok := s.current(w, r)
		if !ok {
			return
		}
		if !s.isAdmin(a.ID) {
			fail(w, 403, "需要管理员权限")
			return
		}
		next(w, r, a)
	}
}

var started = time.Now()

// adminSystem reports what the overview page shows besides settings and users.
func (s server) adminSystem(w http.ResponseWriter, _ *http.Request, _ account) {
	var size int64
	if err := s.db.QueryRow("SELECT page_count*page_size FROM pragma_page_count(),pragma_page_size()").Scan(&size); err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, map[string]any{"version": s.version, "started": started.Unix(), "databaseBytes": size, "secureCookie": s.secure})
}

// adminUser is what administrators see of an account: nothing from its wallet.
type adminUser struct {
	ID    int64  `json:"id"`
	Email string `json:"email"`
	Admin bool   `json:"admin"`
	// LastSeen is when the account last signed in, or 0 if it never has.
	LastSeen int64 `json:"lastSeen"`
}

func (s server) adminUsers(w http.ResponseWriter, _ *http.Request, _ account) {
	rows, err := s.db.Query(`SELECT a.id,a.email,EXISTS(SELECT 1 FROM admins d WHERE d.user_id=a.id),a.last_login
	  FROM accounts a ORDER BY a.id`)
	if err != nil {
		internal(w, err)
		return
	}
	defer rows.Close()
	users := []adminUser{}
	for rows.Next() {
		var u adminUser
		if err = rows.Scan(&u.ID, &u.Email, &u.Admin, &u.LastSeen); err != nil {
			internal(w, err)
			return
		}
		users = append(users, u)
	}
	if err = rows.Err(); err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, users)
}

// createUser opens an account for someone, which matters once public registration is closed. The
// new user sets a password through a one-time link: emailed when mail is set up, otherwise given
// to the administrator to pass on.
func (s server) createUser(w http.ResponseWriter, r *http.Request, a account) {
	var in struct{ Email string }
	if !readBody(w, r, &in) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !validAddress(email) {
		fail(w, 400, "邮箱格式不对，请检查后重新输入")
		return
	}
	cfg, err := s.settings()
	if err != nil {
		internal(w, err)
		return
	}
	// A random password nobody knows; the new user sets their own through the link.
	hash, err := bcrypt.GenerateFromPassword([]byte(rand.Text()), bcrypt.DefaultCost)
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
	id, err := createAccount(tx, email, hash)
	if errors.Is(err, errTaken) {
		fail(w, 409, "这个邮箱已经有账户了")
		return
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		internal(w, err)
		return
	}
	token, err := s.issueReset(id, welcomeTTL)
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, struct {
		User adminUser `json:"user"`
		oneTimeLink
	}{adminUser{ID: id, Email: email}, s.deliverLink(r.Context(), cfg, "/reset/"+token, mail.WelcomeEmail(cfg.SiteURL, email, a.Email, token))})
}

func userID(r *http.Request) int64 {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	return id
}

func (s server) setRole(w http.ResponseWriter, r *http.Request, _ account) {
	var in struct{ Admin bool }
	if !readBody(w, r, &in) {
		return
	}
	id := userID(r)
	var exists bool
	if err := s.db.QueryRow("SELECT EXISTS(SELECT 1 FROM accounts WHERE id=?)", id).Scan(&exists); err != nil {
		internal(w, err)
		return
	}
	if !exists {
		fail(w, 404, "找不到这个用户，可能已被删除")
		return
	}
	if in.Admin {
		if _, err := s.db.Exec("INSERT INTO admins(user_id) VALUES(?) ON CONFLICT DO NOTHING", id); err != nil {
			internal(w, err)
			return
		}
		reply(w, 200, struct{}{})
		return
	}
	// One statement, so two administrators removing each other at the same moment cannot leave none.
	res, err := s.db.Exec("DELETE FROM admins WHERE user_id=? AND EXISTS(SELECT 1 FROM admins WHERE user_id<>?)", id, id)
	if err != nil {
		internal(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 && s.isAdmin(id) {
		fail(w, 409, "至少要保留一位管理员：请先把其他人设为管理员")
		return
	}
	reply(w, 200, struct{}{})
}

// adminReset issues a 24-hour reset link: emailed when mail works, otherwise returned for the administrator to pass on.
// Existing sessions end when the link is used.
func (s server) adminReset(w http.ResponseWriter, r *http.Request, a account) {
	id := userID(r)
	if id == a.ID {
		fail(w, 400, "要修改自己的密码，请到「设置」里操作")
		return
	}
	var email string
	err := s.db.QueryRow("SELECT email FROM accounts WHERE id=?", id).Scan(&email)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 404, "找不到这个用户，可能已被删除")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	cfg, err := s.settings()
	if err != nil {
		internal(w, err)
		return
	}
	token, err := s.issueReset(id, adminResetTTL)
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, s.deliverLink(r.Context(), cfg, "/reset/"+token, mail.ResetEmail(cfg.SiteURL, email, token, "24 小时")))
}

// adminBackup downloads everything the server keeps as one .tar.gz: a snapshot of the database and
// the image files. Copying the database of a running server can catch a write halfway; VACUUM INTO
// cannot. Images are added after the snapshot and are never changed or removed, so every picture
// the snapshot refers to is in the archive.
func (s server) adminBackup(w http.ResponseWriter, r *http.Request, _ account) {
	dir, err := os.MkdirTemp("", "deckhand-backup-")
	if err != nil {
		internal(w, err)
		return
	}
	defer os.RemoveAll(dir)
	snapshot := filepath.Join(dir, "deckhand.db")
	if _, err = s.db.ExecContext(r.Context(), "VACUUM INTO ?", snapshot); err != nil {
		internal(w, err)
		return
	}
	// A large archive takes longer to send than the server allows for an ordinary answer.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(30 * time.Minute))
	w.Header().Set("Content-Type", "application/gzip")
	w.Header().Set("Content-Disposition", `attachment; filename="deckhand-`+time.Now().Format("20060102-150405")+`.tar.gz"`)
	zw := gzip.NewWriter(w)
	tw := tar.NewWriter(zw)
	err = addFile(tw, "deckhand.db", snapshot)
	if err == nil {
		err = s.images.Walk(func(name string, f fs.File) error { return addEntry(tw, "images/"+name, f) })
	}
	if err == nil {
		err = tw.Close()
	}
	if err == nil {
		err = zw.Close()
	}
	if err != nil {
		// The answer has started, so the client sees a cut-off download rather than an error.
		slog.Error("backup", "err", err)
	}
}

// addFile adds the file at path to an archive under name.
func addFile(tw *tar.Writer, name, path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	return addEntry(tw, name, f)
}

// addEntry adds one open file to an archive under name.
func addEntry(tw *tar.Writer, name string, f fs.File) error {
	info, err := f.Stat()
	if err != nil {
		return err
	}
	if err = tw.WriteHeader(&tar.Header{Name: name, Mode: 0o600, Size: info.Size(), ModTime: info.ModTime(), Typeflag: tar.TypeReg}); err != nil {
		return err
	}
	_, err = io.Copy(tw, f)
	return err
}

func (s server) adminDeleteUser(w http.ResponseWriter, r *http.Request, a account) {
	id := userID(r)
	if id == a.ID {
		fail(w, 400, "要删除自己的账户，请到「设置」里操作")
		return
	}
	res, err := s.db.Exec("DELETE FROM accounts WHERE id=?", id)
	if err != nil {
		internal(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, 404, "找不到这个用户，可能已被删除")
		return
	}
	reply(w, 200, struct{}{})
}

// MakeAdmin is the `deckhand make-admin <email>` recovery command.
func MakeAdmin(db *sql.DB, email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	var id int64
	err := db.QueryRow("SELECT id FROM accounts WHERE email=?", email).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("找不到账户 %s，请检查邮箱有没有拼错", email)
	}
	if err == nil {
		_, err = db.Exec("INSERT INTO admins(user_id) VALUES(?) ON CONFLICT DO NOTHING", id)
	}
	return err
}

// lastAdminWithOthers reports whether removing this account would leave other users without an administrator.
func (s server) lastAdminWithOthers(id int64) bool {
	var others, admins int
	if s.db.QueryRow("SELECT count(*) FROM accounts WHERE id<>?", id).Scan(&others) != nil || others == 0 || !s.isAdmin(id) {
		return false
	}
	return s.db.QueryRow("SELECT count(*) FROM admins WHERE user_id<>?", id).Scan(&admins) == nil && admins == 0
}
