package server

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"deckhand/internal/mail"
)

// Site settings live in the database so administrators can change them from the admin page.

type siteSettings struct {
	// SiteURL is the public address used in links. It is never taken from request
	// headers, so a forged Host cannot redirect password reset links.
	SiteURL string `json:"siteURL"`
	// Registration opens sign-up to anyone. It is off by default: after the first account,
	// people join through an account an administrator creates or a split invite link.
	Registration bool          `json:"registration"`
	Mail         mail.Settings `json:"mail"`
}

func defaultSettings() siteSettings {
	return siteSettings{Mail: mail.Settings{SMTPPort: 465, SMTPSecurity: "tls"}}
}

// link turns a path into an absolute URL on the site address, or "" while that is unset.
func (c siteSettings) link(path string) string {
	if c.SiteURL == "" {
		return ""
	}
	return c.SiteURL + path
}

func (s server) settings() (siteSettings, error) {
	cfg := defaultSettings()
	var raw string
	err := s.db.QueryRow("SELECT value FROM settings WHERE key='site'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return cfg, nil
	}
	if err != nil {
		return cfg, err
	}
	return cfg, json.Unmarshal([]byte(raw), &cfg)
}

func (s server) saveSettings(cfg siteSettings) error {
	data, err := json.Marshal(cfg)
	if err == nil {
		_, err = s.db.Exec("INSERT INTO settings(key,value) VALUES('site',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", string(data))
	}
	return err
}

// mailReady reports whether emails can go out: a provider with credentials, a sender and a site address for links.
func (c siteSettings) mailReady() bool {
	m := c.Mail
	if c.SiteURL == "" || m.From == "" {
		return false
	}
	switch m.Provider {
	case "smtp":
		return m.SMTPHost != "" && m.SMTPPort > 0
	case "cloudflare":
		return m.CFAccount != "" && m.CFToken != ""
	}
	return false
}

// publicConfig tells the sign-in page what to offer. Setup means there is no account yet:
// the page then creates the first one, which becomes the administrator.
func (s server) publicConfig(w http.ResponseWriter, _ *http.Request) {
	cfg, err := s.settings()
	var setup bool
	if err == nil {
		err = s.db.QueryRow("SELECT NOT EXISTS(SELECT 1 FROM accounts)").Scan(&setup)
	}
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, map[string]bool{"setup": setup, "registration": cfg.Registration, "mail": cfg.mailReady()})
}

type settingsView struct {
	siteSettings
	SMTPPasswordSet bool `json:"smtpPasswordSet"`
	CFTokenSet      bool `json:"cfTokenSet"`
	MailReady       bool `json:"mailReady"`
}

// view hides stored secrets; the admin page only learns whether they are set.
func (c siteSettings) view() settingsView {
	v := settingsView{siteSettings: c, SMTPPasswordSet: c.Mail.SMTPPassword != "", CFTokenSet: c.Mail.CFToken != "", MailReady: c.mailReady()}
	v.Mail.SMTPPassword, v.Mail.CFToken = "", ""
	return v
}

func (s server) adminSettings(w http.ResponseWriter, _ *http.Request, _ account) {
	cfg, err := s.settings()
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, cfg.view())
}

var cfAccountPattern = regexp.MustCompile(`^[0-9a-fA-F]{32}$`)

// updateSettings saves the admin form. Blank secrets keep the stored ones.
func (s server) updateSettings(w http.ResponseWriter, r *http.Request, _ account) {
	var in siteSettings
	if !readBody(w, r, &in) {
		return
	}
	cfg, err := s.settings()
	if err != nil {
		internal(w, err)
		return
	}
	m := &in.Mail
	in.SiteURL = strings.TrimRight(strings.TrimSpace(in.SiteURL), "/")
	m.From, m.FromName, m.SMTPHost, m.SMTPUser, m.CFAccount = strings.TrimSpace(m.From), strings.TrimSpace(m.FromName), strings.TrimSpace(m.SMTPHost), strings.TrimSpace(m.SMTPUser), strings.TrimSpace(m.CFAccount)
	if m.SMTPPassword == "" {
		m.SMTPPassword = cfg.Mail.SMTPPassword
	}
	if m.CFToken == "" {
		m.CFToken = cfg.Mail.CFToken
	}
	if in.SiteURL != "" {
		u, err := url.Parse(in.SiteURL)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || len(in.SiteURL) > 300 {
			fail(w, 400, "「站点地址」要以 http:// 或 https:// 开头，不能带 ? 或 # 后面的内容，最多 300 个字符，例如 https://cards.example.com")
			return
		}
	}
	switch {
	case m.From != "" && !validAddress(m.From):
		fail(w, 400, "「发件地址」不是有效邮箱，请填写如 noreply@example.com 的地址")
		return
	case utf8.RuneCountInString(m.FromName) > 60:
		fail(w, 400, "「发件人名称」最多 60 个字")
		return
	case len(m.SMTPHost) > 255 || len(m.SMTPUser) > 255 || len(m.SMTPPassword) > 1024 || len(m.CFToken) > 512:
		fail(w, 400, "服务器、用户名、密码或 API Token 太长，请检查是否粘贴了多余内容")
		return
	}
	switch m.Provider {
	case "":
	case "smtp":
		if m.SMTPHost == "" || m.SMTPPort < 1 || m.SMTPPort > 65535 || (m.SMTPSecurity != "tls" && m.SMTPSecurity != "starttls" && m.SMTPSecurity != "none") {
			fail(w, 400, "请填写「SMTP 服务器」、「端口」（1–65535）并选择「加密方式」")
			return
		}
		if m.SMTPSecurity == "none" && m.SMTPUser != "" {
			fail(w, 400, "「加密方式」选了不加密时不能发送密码，请改用 SSL/TLS 或 STARTTLS，或清空「用户名」")
			return
		}
	case "cloudflare":
		if !cfAccountPattern.MatchString(m.CFAccount) || m.CFToken == "" {
			fail(w, 400, "请填写 Cloudflare 的「账户 ID」（32 位字母和数字）和「API Token」")
			return
		}
	default:
		fail(w, 400, "发信方式只能选 SMTP 或 Cloudflare")
		return
	}
	if m.Provider != "" && (m.From == "" || in.SiteURL == "") {
		fail(w, 400, "启用邮件需要先填写「发件地址」，并在「站点」里设置站点地址（邮件里的链接会指向站点地址）")
		return
	}
	if err = s.saveSettings(in); err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, in.view())
}

// testMail sends a test message to the administrator with the saved settings.
func (s server) testMail(w http.ResponseWriter, r *http.Request, a account) {
	if err := s.send(r.Context(), mail.TestEmail(a.Email)); err != nil {
		if errors.Is(err, errMailOff) {
			fail(w, 400, "邮件还没有设置好，请先填完并保存邮件设置，再发测试邮件")
			return
		}
		fail(w, 502, "测试邮件发送失败，请检查邮件设置。服务商返回："+err.Error())
		return
	}
	reply(w, 200, struct{}{})
}
