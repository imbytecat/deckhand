// Package mail sends email through SMTP or the Cloudflare Email Service and builds the messages Deckhand sends.
package mail

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	gomail "github.com/wneessen/go-mail"
)

type Message struct{ To, Subject, Text, HTML string }

// Settings selects and configures the mail provider.
type Settings struct {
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

// Send delivers one message with the configured provider.
func Send(ctx context.Context, cfg Settings, m Message) error {
	if cfg.Provider == "smtp" {
		return sendSMTP(ctx, cfg, m)
	}
	return sendCloudflare(ctx, cloudflareAPI, cfg, m)
}

func (m Settings) sender() string {
	if m.FromName != "" {
		return m.FromName
	}
	return "Deckhand 卡组"
}

func sendSMTP(ctx context.Context, cfg Settings, m Message) error {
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

const cloudflareAPI = "https://api.cloudflare.com/client/v4"

// sendCloudflare uses the Cloudflare Email Service REST API at api over HTTPS, which also works
// on hosts that block outbound SMTP. The sending domain must be onboarded in Cloudflare.
func sendCloudflare(ctx context.Context, api string, cfg Settings, m Message) error {
	payload := map[string]any{"from": map[string]string{"address": cfg.From, "name": cfg.sender()}, "to": []string{m.To}, "subject": m.Subject, "text": m.Text}
	if m.HTML != "" {
		payload["html"] = m.HTML
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, "POST", api+"/accounts/"+url.PathEscape(cfg.CFAccount)+"/email/sending/send", bytes.NewReader(body))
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
			return fmt.Errorf("没有投递到 %s：这个地址被退回过，或在 Cloudflare 的抑制名单里，请换一个邮箱，或到 Cloudflare 里把它移出名单", m.To)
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
	return fmt.Errorf("发信请求被 Cloudflare 拒绝（%s），请检查「账户 ID」「API Token」和发信域名", strings.Join(reasons, "; "))
}
