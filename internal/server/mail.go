package server

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"deckhand/internal/mail"
)

var errMailOff = errors.New("邮件服务未配置")

// send delivers one message with the configured provider.
func (s server) send(ctx context.Context, m mail.Message) error {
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
	return mail.Send(ctx, cfg.Mail, m)
}

// sendLater delivers in the background, so responses never wait on or reveal delivery.
func (s server) sendLater(m mail.Message) {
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
func (s server) deliverLink(ctx context.Context, cfg siteSettings, path string, m mail.Message) oneTimeLink {
	if !cfg.mailReady() {
		return oneTimeLink{Path: path, URL: cfg.link(path)}
	}
	if err := s.send(ctx, m); err != nil {
		return oneTimeLink{Path: path, URL: cfg.link(path), MailError: err.Error()}
	}
	return oneTimeLink{Emailed: true}
}
