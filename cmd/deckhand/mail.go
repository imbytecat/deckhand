package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	gomail "github.com/wneessen/go-mail"
)

type Message struct{ To, Subject, Text, HTML string }

var errMailOff = errors.New("邮件服务未配置")

// send delivers one message with the configured provider.
func (s server) send(ctx context.Context, m Message) error {
	cfg, err := s.settings()
	if err != nil {
		return err
	}
	if !cfg.mailReady() {
		return errMailOff
	}
	if s.deliver != nil {
		return s.deliver(ctx, cfg.Mail, m)
	}
	if cfg.Mail.Provider == "smtp" {
		return sendSMTP(ctx, cfg.Mail, m)
	}
	return sendCloudflare(ctx, cfg.Mail, m)
}

// sendLater delivers in the background, so responses never wait on or reveal delivery.
func (s server) sendLater(m Message) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		defer cancel()
		if err := s.send(ctx, m); err != nil {
			slog.Error("send mail", "to", m.To, "err", err)
		}
	}()
}

// oneTimeLink tells how a single-use link reached its recipient. When it was not emailed,
// Path (and URL, once the site address is set) come back so the sender can pass the link on.
type oneTimeLink struct {
	Emailed   bool   `json:"emailed"`
	Path      string `json:"path,omitempty"`
	URL       string `json:"url,omitempty"`
	MailError string `json:"mailError,omitempty"`
}

// deliverLink emails m when mail works; otherwise, or when sending fails, it returns the link instead.
func (s server) deliverLink(ctx context.Context, cfg Settings, path string, m Message) oneTimeLink {
	if !cfg.mailReady() {
		return oneTimeLink{Path: path, URL: cfg.link(path)}
	}
	if err := s.send(ctx, m); err != nil {
		return oneTimeLink{Path: path, URL: cfg.link(path), MailError: err.Error()}
	}
	return oneTimeLink{Emailed: true}
}

func (m MailSettings) sender() string {
	if m.FromName != "" {
		return m.FromName
	}
	return "Deckhand 卡组"
}

func sendSMTP(ctx context.Context, cfg MailSettings, m Message) error {
	msg := gomail.NewMsg()
	if err := msg.FromFormat(cfg.sender(), cfg.From); err != nil {
		return err
	}
	if err := msg.To(m.To); err != nil {
		return err
	}
	msg.Subject(m.Subject)
	msg.SetDate()
	msg.SetMessageID()
	msg.SetBodyString(gomail.TypeTextPlain, m.Text)
	if m.HTML != "" {
		msg.AddAlternativeString(gomail.TypeTextHTML, m.HTML)
	}
	opts := []gomail.Option{gomail.WithPort(cfg.SMTPPort), gomail.WithTimeout(20 * time.Second)}
	switch cfg.SMTPSecurity {
	case "tls":
		opts = append(opts, gomail.WithSSL())
	case "starttls":
		opts = append(opts, gomail.WithTLSPolicy(gomail.TLSMandatory))
	default:
		opts = append(opts, gomail.WithTLSPolicy(gomail.NoTLS))
	}
	if cfg.SMTPUser != "" {
		opts = append(opts, gomail.WithSMTPAuth(gomail.SMTPAuthAutoDiscover), gomail.WithUsername(cfg.SMTPUser), gomail.WithPassword(cfg.SMTPPassword))
	}
	client, err := gomail.NewClient(cfg.SMTPHost, opts...)
	if err != nil {
		return err
	}
	return client.DialAndSendWithContext(ctx, msg)
}

// cloudflareAPI is a variable so tests can point it at a local server.
var cloudflareAPI = "https://api.cloudflare.com/client/v4"

// sendCloudflare uses the Cloudflare Email Service REST API over HTTPS, which also works
// on hosts that block outbound SMTP. The sending domain must be onboarded in Cloudflare.
func sendCloudflare(ctx context.Context, cfg MailSettings, m Message) error {
	payload := map[string]any{"from": map[string]string{"address": cfg.From, "name": cfg.sender()}, "to": []string{m.To}, "subject": m.Subject, "text": m.Text}
	if m.HTML != "" {
		payload["html"] = m.HTML
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, "POST", cloudflareAPI+"/accounts/"+url.PathEscape(cfg.CFAccount)+"/email/sending/send", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.CFToken)
	req.Header.Set("Content-Type", "application/json")
	res, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	type problem struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	}
	var out struct {
		Success bool      `json:"success"`
		Errors  []problem `json:"errors"`
		problem
		Result *struct {
			Bounced    []json.RawMessage `json:"permanent_bounces"`
			Suppressed []json.RawMessage `json:"suppressed_recipients"`
		} `json:"result"`
	}
	_ = json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out)
	if res.StatusCode/100 == 2 && out.Success {
		if out.Result != nil && len(out.Result.Bounced)+len(out.Result.Suppressed) > 0 {
			return fmt.Errorf("cloudflare: 收件地址 %s 被退回或在抑制列表中", m.To)
		}
		return nil
	}
	reasons := []string{res.Status}
	if out.Message != "" {
		out.Errors = append(out.Errors, out.problem)
	}
	for _, e := range out.Errors {
		reasons = append(reasons, fmt.Sprintf("%d %s", e.Code, e.Message))
	}
	return fmt.Errorf("cloudflare: %s", strings.Join(reasons, "; "))
}

// layout wraps a short message in a plain, client-safe HTML template.
func layout(lines []string, link, label string) string {
	var b strings.Builder
	b.WriteString(`<div style="font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#18181b;line-height:1.6">`)
	b.WriteString(`<p style="font-weight:600;font-size:16px">Deckhand 卡组</p>`)
	for _, l := range lines {
		b.WriteString("<p>" + html.EscapeString(l) + "</p>")
	}
	if link != "" {
		fmt.Fprintf(&b, `<p><a href="%s" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px">%s</a></p>`, html.EscapeString(link), html.EscapeString(label))
		fmt.Fprintf(&b, `<p style="font-size:12px;color:#71717a">如果按钮无法点击，请复制链接到浏览器打开：<br>%s</p>`, html.EscapeString(link))
	}
	b.WriteString(`</div>`)
	return b.String()
}

func resetEmail(siteURL, to, token, valid string) Message {
	link := siteURL + "/reset/" + token
	lines := []string{"你好，", "有人请求重置你在 Deckhand 的登录密码。点击下面的链接设置新密码，链接 " + valid + "内有效，只能使用一次。", "如果不是你本人操作，忽略这封邮件即可，密码不会改变。"}
	return Message{To: to, Subject: "重置你的 Deckhand 密码", Text: strings.Join(lines, "\n\n") + "\n\n" + link + "\n", HTML: layout(lines, link, "设置新密码")}
}

func welcomeEmail(siteURL, to, admin, token string) Message {
	link := siteURL + "/reset/" + token
	lines := []string{"你好，", admin + " 为你在 Deckhand 创建了账户，登录邮箱是 " + to + "。", "点击下面的链接设置密码，链接 3 天内有效，只能使用一次。过期的话，在登录页点“忘记密码？”重新获取。"}
	return Message{To: to, Subject: "你的 Deckhand 账户已创建", Text: strings.Join(lines, "\n\n") + "\n\n" + link + "\n", HTML: layout(lines, link, "设置密码")}
}

func inviteEmail(siteURL, to, owner, token string) Message {
	link := siteURL + "/invite/" + token
	lines := []string{"你好，", owner + " 在 Deckhand 邀请你查看 TA 记给你的分账。", "打开下面的链接，登录或注册后接受邀请，就能查看 TA 划给你的消费、你的还款和待还金额。链接 7 天内有效，只能使用一次。"}
	return Message{To: to, Subject: owner + " 邀请你查看分账", Text: strings.Join(lines, "\n\n") + "\n\n" + link + "\n", HTML: layout(lines, link, "查看邀请")}
}

func testEmail(to string) Message {
	lines := []string{"这是一封测试邮件。", "能收到它，说明 Deckhand 的邮件设置可以正常发信，找回密码和分账邀请都会通过这个渠道发送。"}
	return Message{To: to, Subject: "Deckhand 测试邮件", Text: strings.Join(lines, "\n\n") + "\n", HTML: layout(lines, "", "")}
}
