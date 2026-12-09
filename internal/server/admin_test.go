package server

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"deckhand/internal/mail"
	"deckhand/internal/store"
	"deckhand/internal/wallet/wallettest"
)

// unpack extracts a .tar.gz into dir and lists the files it held, in order.
func unpack(t *testing.T, archive []byte, dir string) []string {
	t.Helper()
	zr, err := gzip.NewReader(bytes.NewReader(archive))
	if err != nil {
		t.Fatal(err)
	}
	tr := tar.NewReader(zr)
	var names []string
	for {
		h, err := tr.Next()
		if err == io.EOF {
			return names
		}
		if err != nil {
			t.Fatal(err)
		}
		names = append(names, h.Name)
		path := filepath.Join(dir, filepath.FromSlash(h.Name))
		data, err := io.ReadAll(tr)
		if err == nil {
			err = os.MkdirAll(filepath.Dir(path), 0o700)
		}
		if err == nil {
			err = os.WriteFile(path, data, 0o600)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
}

// testSite runs a server on a fresh database. Mail goes to the returned channel.
func testSite(t *testing.T) (call func(c *http.Client, method, path, body string, want int) []byte, sent chan mail.Message) {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "site.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	sent = make(chan mail.Message, 8)
	srv := imageServer(t, server{db: db, version: "dev", deliver: func(_ context.Context, _ mail.Settings, m mail.Message) error { sent <- m; return nil }})
	revisions := map[*http.Client]string{}
	call = func(c *http.Client, method, path, body string, want int) []byte {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if method == "PUT" && path == "/api/me/wallet" {
			req.Header.Set("If-Match", revisions[c])
		}
		res, err := c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("%s %s: %d, want %d: %s", method, path, res.StatusCode, want, raw)
		}
		var env struct{ Revision string }
		if json.Unmarshal(raw, &env) == nil && env.Revision != "" {
			revisions[c] = env.Revision
		}
		return raw
	}
	return call, sent
}

func browser() *http.Client { jar, _ := cookiejar.New(nil); return &http.Client{Jar: jar} }

func decode[T any](t *testing.T, raw []byte) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatalf("decode %s: %v", raw, err)
	}
	return v
}

func receive(t *testing.T, sent chan mail.Message) mail.Message {
	t.Helper()
	select {
	case m := <-sent:
		return m
	case <-time.After(5 * time.Second):
		t.Fatal("no email was sent")
		return mail.Message{}
	}
}

func quiet(t *testing.T, sent chan mail.Message) {
	t.Helper()
	select {
	case m := <-sent:
		t.Fatalf("unexpected email to %s: %s", m.To, m.Subject)
	case <-time.After(150 * time.Millisecond):
	}
}

func resetToken(t *testing.T, m mail.Message) string {
	t.Helper()
	_, rest, ok := strings.Cut(m.Text, "https://cards.example.test/reset/")
	if !ok || !strings.Contains(m.HTML, "/reset/") {
		t.Fatalf("no reset link in %q", m.Text)
	}
	return strings.TrimSpace(rest)
}

const smtpSettings = `{"siteURL":"https://cards.example.test/","registration":%t,"mail":{"provider":"smtp","from":"noreply@example.test","fromName":"卡组","smtpHost":"smtp.example.test","smtpPort":465,"smtpUser":"mailer","smtpPassword":%q,"smtpSecurity":"tls","cfAccount":"","cfToken":""}}`

func settingsBody(registration bool, password string) string {
	return fmt.Sprintf(smtpSettings, registration, password)
}

type issuedLink struct {
	Emailed   bool
	Path, URL string
	MailError string
	User      adminUser
}

func linkToken(t *testing.T, l issuedLink, prefix string) string {
	t.Helper()
	token, ok := strings.CutPrefix(l.Path, prefix)
	if !ok || len(token) != 64 {
		t.Fatalf("no %s link in %+v", prefix, l)
	}
	return token
}

func TestAdministrators(t *testing.T) {
	call, sent := testSite(t)
	owner, member, anon := browser(), browser(), browser()
	type me struct{ Admin bool }
	type config struct{ Setup, Registration, Mail bool }
	if c := decode[config](t, call(anon, "GET", "/api/config", "", 200)); !c.Setup || c.Registration || c.Mail {
		t.Fatalf("fresh config %+v", c)
	}
	if !decode[me](t, call(owner, "POST", "/api/register", `{"email":"owner@example.test","password":"owner-password"}`, 200)).Admin {
		t.Fatal("the first account is not an administrator")
	}
	if c := decode[config](t, call(anon, "GET", "/api/config", "", 200)); c.Setup || c.Registration {
		t.Fatalf("config after setup %+v", c)
	}
	call(member, "POST", "/api/register", `{"email":"member@example.test","password":"member-password"}`, 403) // closed by default

	// Administrators open accounts. Without email they get a link to pass on, never a password.
	call(owner, "POST", "/api/admin/users", `{"email":"not-an-email"}`, 400)
	created := decode[issuedLink](t, call(owner, "POST", "/api/admin/users", `{"email":" Member@Example.test "}`, 200))
	if created.Emailed || created.URL != "" || created.User.Email != "member@example.test" || created.User.Admin {
		t.Fatalf("created %+v", created)
	}
	call(owner, "POST", "/api/admin/users", `{"email":"member@example.test"}`, 409)
	users := decode[[]adminUser](t, call(owner, "GET", "/api/admin/users", "", 200))
	if len(users) != 2 || users[1].LastSeen != 0 || time.Since(time.Unix(users[0].LastSeen, 0)) > time.Minute {
		t.Fatalf("last sign-in %+v", users)
	}
	call(member, "POST", "/api/password/reset", `{"token":"`+linkToken(t, created, "/reset/")+`","password":"member-password"}`, 200)
	if decode[me](t, call(member, "GET", "/api/me/wallet", "", 200)).Admin {
		t.Fatal("a created account became an administrator")
	}
	if users = decode[[]adminUser](t, call(owner, "GET", "/api/admin/users", "", 200)); users[1].LastSeen == 0 {
		t.Fatal("sign-in not recorded")
	}

	for _, path := range []string{"/api/admin/users", "/api/admin/settings", "/api/admin/system", "/api/admin/backup"} {
		call(member, "GET", path, "", 403)
		call(anon, "GET", path, "", 401)
	}
	call(member, "PUT", "/api/admin/settings", settingsBody(false, "x"), 403)
	call(member, "POST", "/api/admin/users", `{"email":"new@example.test"}`, 403)
	system := decode[struct {
		Version       string
		Started       int64
		DatabaseBytes int64
		SecureCookie  bool
	}](t, call(owner, "GET", "/api/admin/system", "", 200))
	if system.Version != "dev" || system.Started == 0 || system.DatabaseBytes <= 0 || system.SecureCookie {
		t.Fatalf("system %+v", system)
	}

	// A backup holds a consistent copy of the database and every image, laid out as the data
	// directory is: unpacking it is the restore.
	face := decode[struct{ Image string }](t, call(owner, "POST", "/api/images", string(upload(t, 160, 101)), 200)).Image
	restored := t.TempDir()
	files := unpack(t, call(owner, "GET", "/api/admin/backup", "", 200), restored)
	if !slices.Equal(files, []string{"deckhand.db", "images/" + strings.TrimPrefix(face, "/api/images/")}) {
		t.Fatalf("backup holds %v", files)
	}
	copied, err := store.Open(filepath.Join(restored, "deckhand.db"))
	if err != nil {
		t.Fatal(err)
	}
	var accounts int
	if err = copied.QueryRow("SELECT count(*) FROM accounts").Scan(&accounts); err != nil || accounts != 2 {
		t.Fatalf("backup holds %d accounts: %v", accounts, err)
	}
	copied.Close()

	// There is always an administrator left.
	call(owner, "POST", "/api/admin/users/1/role", `{"admin":false}`, 409)
	call(owner, "POST", "/api/me/delete", `{"password":"owner-password"}`, 409)
	call(owner, "POST", "/api/admin/users/9/role", `{"admin":true}`, 404)
	call(owner, "POST", "/api/admin/users/2/role", `{"admin":true}`, 200)
	if !decode[me](t, call(member, "GET", "/api/me/wallet", "", 200)).Admin {
		t.Fatal("promotion did not take effect")
	}
	call(member, "POST", "/api/admin/users/1/role", `{"admin":false}`, 200)
	call(owner, "GET", "/api/admin/users", "", 403)
	call(member, "POST", "/api/admin/users/2/role", `{"admin":false}`, 409)

	// Without email, an administrator reset hands back a link; old sessions end once it is used.
	call(member, "POST", "/api/admin/users/2/reset", "", 400)
	reset := decode[issuedLink](t, call(member, "POST", "/api/admin/users/1/reset", "", 200))
	if reset.Emailed {
		t.Fatalf("reset without email %+v", reset)
	}
	call(owner, "GET", "/api/me/wallet", "", 200)
	call(anon, "POST", "/api/password/reset", `{"token":"`+linkToken(t, reset, "/reset/")+`","password":"owner-new-password"}`, 200)
	call(owner, "GET", "/api/me/wallet", "", 401)
	call(owner, "POST", "/api/login", `{"email":"owner@example.test","password":"owner-new-password"}`, 200)
	call(anon, "POST", "/api/password/forgot", `{"email":"owner@example.test"}`, 503)
	call(member, "POST", "/api/admin/mail/test", "", 400)
	quiet(t, sent)

	call(member, "DELETE", "/api/admin/users/2", "", 400)
	call(member, "DELETE", "/api/admin/users/1", "", 200)
	call(member, "DELETE", "/api/admin/users/1", "", 404)
	call(owner, "GET", "/api/me/wallet", "", 401)
	call(member, "POST", "/api/me/delete", `{"password":"member-password"}`, 200) // the last account may leave
	if !decode[me](t, call(owner, "POST", "/api/register", `{"email":"next@example.test","password":"next-password"}`, 200)).Admin {
		t.Fatal("the next first account is not an administrator")
	}
}

func TestSettingsAndEmail(t *testing.T) {
	call, sent := testSite(t)
	admin, member, anon := browser(), browser(), browser()
	call(admin, "POST", "/api/register", `{"email":"admin@example.test","password":"admin-password"}`, 200)
	type config struct{ Setup, Registration, Mail bool }
	if c := decode[config](t, call(anon, "GET", "/api/config", "", 200)); c.Setup || c.Registration || c.Mail {
		t.Fatalf("default config %+v", c)
	}
	defaults := decode[settingsView](t, call(admin, "GET", "/api/admin/settings", "", 200))
	if defaults.Registration || defaults.Mail.SMTPPort != 465 || defaults.Mail.SMTPSecurity != "tls" || defaults.MailReady {
		t.Fatalf("default settings %+v", defaults)
	}

	for name, body := range map[string]string{
		"site url scheme":        strings.Replace(settingsBody(true, "secret"), "https://cards.example.test/", "ftp://cards.example.test", 1),
		"site url query":         strings.Replace(settingsBody(true, "secret"), "https://cards.example.test/", "https://cards.example.test/?next=evil", 1),
		"mail needs a site url":  strings.Replace(settingsBody(true, "secret"), "https://cards.example.test/", "", 1),
		"bad sender":             strings.Replace(settingsBody(true, "secret"), "noreply@example.test", "noreply", 1),
		"bad port":               strings.Replace(settingsBody(true, "secret"), `"smtpPort":465`, `"smtpPort":0`, 1),
		"bad security":           strings.Replace(settingsBody(true, "secret"), `"smtpSecurity":"tls"`, `"smtpSecurity":"ssl"`, 1),
		"plaintext password":     strings.Replace(settingsBody(true, "secret"), `"smtpSecurity":"tls"`, `"smtpSecurity":"none"`, 1),
		"unknown provider":       strings.Replace(settingsBody(true, "secret"), `"provider":"smtp"`, `"provider":"sendgrid"`, 1),
		"cloudflare account":     strings.Replace(strings.Replace(settingsBody(true, ""), `"provider":"smtp"`, `"provider":"cloudflare"`, 1), `"cfAccount":""`, `"cfAccount":"123"`, 1),
		"cloudflare needs token": strings.Replace(strings.Replace(settingsBody(true, ""), `"provider":"smtp"`, `"provider":"cloudflare"`, 1), `"cfAccount":""`, `"cfAccount":"`+strings.Repeat("a", 32)+`"`, 1),
	} {
		t.Run(name, func(t *testing.T) { call(admin, "PUT", "/api/admin/settings", body, 400) })
	}

	saved := call(admin, "PUT", "/api/admin/settings", settingsBody(true, "hunter2-secret"), 200)
	if strings.Contains(string(saved), "hunter2") {
		t.Fatal("the SMTP password was sent back")
	}
	view := decode[settingsView](t, saved)
	if view.SiteURL != "https://cards.example.test" || !view.Registration || !view.SMTPPasswordSet || !view.MailReady || view.Mail.FromName != "卡组" {
		t.Fatalf("saved settings %+v", view)
	}
	call(member, "POST", "/api/register", `{"email":"member@example.test","password":"member-password"}`, 200) // open now
	// Saving the form again without the password keeps it.
	call(admin, "PUT", "/api/admin/settings", settingsBody(false, ""), 200)
	raw := call(admin, "GET", "/api/admin/settings", "", 200)
	if v := decode[settingsView](t, raw); !v.SMTPPasswordSet || strings.Contains(string(raw), "hunter2") {
		t.Fatalf("password lost or leaked: %s", raw)
	}
	if c := decode[config](t, call(anon, "GET", "/api/config", "", 200)); c.Registration || !c.Mail {
		t.Fatalf("config %+v", c)
	}

	call(admin, "POST", "/api/admin/mail/test", "", 200)
	if m := receive(t, sent); m.To != "admin@example.test" || !strings.Contains(m.Subject, "测试") {
		t.Fatalf("test email %+v", m)
	}

	// With registration closed, an emailed invite link still lets its holder sign up.
	call(anon, "POST", "/api/register", `{"email":"stranger@example.test","password":"stranger-password"}`, 403)
	call(admin, "PUT", "/api/me/wallet", `{"data":`+mustJSON(t, wallettest.Sample())+`}`, 200)
	sentInvite := decode[issuedLink](t, call(admin, "PUT", "/api/me/split/links/fam", `{"email":"fam@example.test"}`, 200))
	token := linkToken(t, sentInvite, "/invite/")
	if !sentInvite.Emailed || sentInvite.URL != "https://cards.example.test/invite/"+token {
		t.Fatalf("invite %+v", sentInvite)
	}
	invite := receive(t, sent)
	if invite.To != "fam@example.test" || !strings.Contains(invite.Subject, "admin@example.test") || strings.Contains(invite.Text, "家人") || !strings.Contains(invite.Text, sentInvite.URL) {
		t.Fatalf("invite email %+v", invite)
	}
	call(browser(), "POST", "/api/register", `{"email":"fam@example.test","password":"fam-password"}`, 403)
	call(browser(), "POST", "/api/register", `{"email":"fam@example.test","password":"fam-password","invite":"`+token+`"}`, 200)

	// Forgotten passwords: same answer for every address, one email per minute per account.
	call(anon, "POST", "/api/password/forgot", `{"email":" Member@Example.test "}`, 200)
	token = resetToken(t, receive(t, sent))
	call(anon, "POST", "/api/password/forgot", `{"email":"member@example.test"}`, 200)
	call(anon, "POST", "/api/password/forgot", `{"email":"nobody@example.test"}`, 200)
	quiet(t, sent)

	call(anon, "POST", "/api/password/reset", `{"token":"`+token+`","password":"short"}`, 400)
	call(anon, "POST", "/api/password/reset", `{"token":"not-a-token","password":"member-new-password"}`, 400)
	if got := decode[struct{ Email string }](t, call(anon, "POST", "/api/password/reset", `{"token":"`+token+`","password":"member-new-password"}`, 200)); got.Email != "member@example.test" {
		t.Fatalf("reset signed in as %q", got.Email)
	}
	call(anon, "GET", "/api/me/wallet", "", 200)
	call(member, "GET", "/api/me/wallet", "", 401) // other sessions are signed out
	call(browser(), "POST", "/api/password/reset", `{"token":"`+token+`","password":"another-password"}`, 400)
	call(browser(), "POST", "/api/login", `{"email":"member@example.test","password":"member-new-password"}`, 200)

	// A new account gets a three-day link to set its password; asking for a reset right away still works.
	created := decode[issuedLink](t, call(admin, "POST", "/api/admin/users", `{"email":"new@example.test"}`, 200))
	if !created.Emailed || created.Path != "" || created.URL != "" {
		t.Fatalf("created with email %+v", created) // the administrator never sees the link when it was emailed
	}
	welcome := receive(t, sent)
	if welcome.To != "new@example.test" || !strings.Contains(welcome.Text, "admin@example.test") || !strings.Contains(welcome.Text, "3 天") {
		t.Fatalf("welcome email %+v", welcome)
	}
	first := resetToken(t, welcome)
	call(anon, "POST", "/api/password/forgot", `{"email":"new@example.test"}`, 200)
	second := resetToken(t, receive(t, sent))
	call(browser(), "POST", "/api/password/reset", `{"token":"`+first+`","password":"new-user-password"}`, 400) // replaced by the newer link
	call(browser(), "POST", "/api/password/reset", `{"token":"`+second+`","password":"new-user-password"}`, 200)

	// With email, an administrator reset sends a link instead of showing a password.
	if raw := call(admin, "POST", "/api/admin/users/2/reset", "", 200); !strings.Contains(string(raw), `"emailed":true`) || strings.Contains(string(raw), "/reset/") {
		t.Fatalf("admin reset %s", raw)
	}
	if m := receive(t, sent); m.To != "member@example.test" || resetToken(t, m) == token || !strings.Contains(m.Text, "24 小时") {
		t.Fatalf("admin reset email %+v", m)
	}
}
