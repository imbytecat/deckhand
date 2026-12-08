package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strings"
)

// Site settings live in the database so administrators can change them from the admin page.

type MailSettings struct {
	// Provider is "" (no email), "smtp" or "cloudflare" (Cloudflare Email Service REST API).
	Provider     string `json:"provider"`
	From         string `json:"from"`
	FromName     string `json:"fromName"`
	SMTPHost     string `json:"smtpHost"`
	SMTPPort     int    `json:"smtpPort"`
	SMTPUser     string `json:"smtpUser"`
	SMTPPassword string `json:"smtpPassword"`
	// SMTPSecurity is "tls" (implicit, usually 465), "starttls" (usually 587) or "none".
	SMTPSecurity string `json:"smtpSecurity"`
	CFAccount    string `json:"cfAccount"`
	CFToken      string `json:"cfToken"`
}

type Settings struct {
	// SiteURL is the public address used in links. It is never taken from request
	// headers, so a forged Host cannot redirect password reset links.
	SiteURL string `json:"siteURL"`
	// Registration opens sign-up to anyone. It is off by default: after the first account,
	// people join through an account an administrator creates or a split invite link.
	Registration bool         `json:"registration"`
	Mail         MailSettings `json:"mail"`
}

func defaultSettings() Settings {
	return Settings{Mail: MailSettings{SMTPPort: 465, SMTPSecurity: "tls"}}
}

// link turns a path into an absolute URL on the site address, or "" while that is unset.
func (c Settings) link(path string) string {
	if c.SiteURL == "" {
		return ""
	}
	return c.SiteURL + path
}

func (s server) settings() (Settings, error) {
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

func (s server) saveSettings(cfg Settings) error {
	data, err := json.Marshal(cfg)
	if err == nil {
		_, err = s.db.Exec("INSERT INTO settings(key,value) VALUES('site',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", string(data))
	}
	return err
}

// mailReady reports whether emails can go out: a provider with credentials, a sender and a site address for links.
func (c Settings) mailReady() bool {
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
	Settings
	SMTPPasswordSet bool `json:"smtpPasswordSet"`
	CFTokenSet      bool `json:"cfTokenSet"`
	MailReady       bool `json:"mailReady"`
}

// view hides stored secrets; the admin page only learns whether they are set.
func (c Settings) view() settingsView {
	v := settingsView{Settings: c, SMTPPasswordSet: c.Mail.SMTPPassword != "", CFTokenSet: c.Mail.CFToken != "", MailReady: c.mailReady()}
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

func validAddress(s string) bool {
	addr, err := mail.ParseAddress(s)
	return err == nil && addr.Address == s && len(s) <= 254
}

// updateSettings saves the admin form. Blank secrets keep the stored ones.
func (s server) updateSettings(w http.ResponseWriter, r *http.Request, _ account) {
	var in Settings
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
			fail(w, 400, "站点地址须为 http(s) 网址，例如 https://cards.example.com")
			return
		}
	}
	if (m.From != "" && !validAddress(m.From)) || len(m.FromName) > 60 || len(m.SMTPHost) > 255 || len(m.SMTPUser) > 255 || len(m.SMTPPassword) > 1024 || len(m.CFToken) > 512 {
		fail(w, 400, "请检查发件地址和服务器信息")
		return
	}
	switch m.Provider {
	case "":
	case "smtp":
		if m.SMTPHost == "" || m.SMTPPort < 1 || m.SMTPPort > 65535 || (m.SMTPSecurity != "tls" && m.SMTPSecurity != "starttls" && m.SMTPSecurity != "none") {
			fail(w, 400, "请填写 SMTP 服务器、端口和加密方式")
			return
		}
		if m.SMTPSecurity == "none" && m.SMTPUser != "" {
			fail(w, 400, "不加密的连接不能发送密码，请改用 SSL/TLS 或 STARTTLS，或清空用户名")
			return
		}
	case "cloudflare":
		if !cfAccountPattern.MatchString(m.CFAccount) || m.CFToken == "" {
			fail(w, 400, "请填写 Cloudflare 账户 ID（32 位）和 API Token")
			return
		}
	default:
		fail(w, 400, "不支持的邮件服务")
		return
	}
	if m.Provider != "" && (m.From == "" || in.SiteURL == "") {
		fail(w, 400, "启用邮件需要发件地址和站点地址（邮件里的链接会指向站点地址）")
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
	if err := s.send(r.Context(), testEmail(a.Email)); err != nil {
		if errors.Is(err, errMailOff) {
			fail(w, 400, "请先保存完整的邮件设置")
			return
		}
		fail(w, 502, "发送失败："+err.Error())
		return
	}
	reply(w, 200, struct{}{})
}
