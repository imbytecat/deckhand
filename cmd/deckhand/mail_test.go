package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCloudflareMail(t *testing.T) {
	var path, auth string
	var body map[string]any
	status, answer := 200, `{"success":true,"errors":[],"messages":[],"result":{"message_id":"<m@example.test>","delivered":["to@example.test"],"permanent_bounces":[],"queued":[],"suppressed_recipients":[]}}`
	cf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, auth, body = r.URL.Path, r.Header.Get("Authorization"), nil
		_ = json.NewDecoder(r.Body).Decode(&body)
		w.WriteHeader(status)
		io.WriteString(w, answer)
	}))
	defer cf.Close()
	defer func(api string) { cloudflareAPI = api }(cloudflareAPI)
	cloudflareAPI = cf.URL + "/client/v4"
	account := strings.Repeat("0f", 16)
	cfg := MailSettings{Provider: "cloudflare", From: "noreply@example.test", FromName: "卡组", CFAccount: account, CFToken: "cf-token"}

	if err := sendCloudflare(context.Background(), cfg, resetEmail("https://cards.example.test", "to@example.test", "abc", "1 小时")); err != nil {
		t.Fatal(err)
	}
	if path != "/client/v4/accounts/"+account+"/email/sending/send" || auth != "Bearer cf-token" {
		t.Fatalf("request %s %q", path, auth)
	}
	from, _ := body["from"].(map[string]any)
	if from["address"] != "noreply@example.test" || from["name"] != "卡组" || fmt.Sprint(body["to"]) != "[to@example.test]" ||
		!strings.Contains(fmt.Sprint(body["text"]), "https://cards.example.test/reset/abc") || !strings.Contains(fmt.Sprint(body["html"]), "/reset/abc") || body["subject"] == "" {
		t.Fatalf("payload %v", body)
	}

	status, answer = 400, `{"success":false,"errors":[{"code":10001,"message":"email.sending.error.invalid_request_schema"}],"messages":[],"result":null}`
	if err := sendCloudflare(context.Background(), cfg, testEmail("to@example.test")); err == nil || !strings.Contains(err.Error(), "10001 email.sending.error.invalid_request_schema") {
		t.Fatalf("error %v", err)
	}
	status, answer = 403, `{"success":false,"code":10000,"message":"Authentication error","result":null}`
	if err := sendCloudflare(context.Background(), cfg, testEmail("to@example.test")); err == nil || !strings.Contains(err.Error(), "Authentication error") {
		t.Fatalf("error %v", err)
	}
	status, answer = 200, `{"success":true,"errors":[],"result":{"delivered":[],"permanent_bounces":["to@example.test"],"queued":[],"suppressed_recipients":[]}}`
	if err := sendCloudflare(context.Background(), cfg, testEmail("to@example.test")); err == nil || !strings.Contains(err.Error(), "退回") {
		t.Fatalf("bounce %v", err)
	}
}

// fakeSMTP accepts one connection, answers like a plain SMTP server and reports the session.
func fakeSMTP(t *testing.T) (int, chan string) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	done := make(chan string, 1)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		var log strings.Builder
		defer func() { done <- log.String() }()
		r := bufio.NewReader(conn)
		fmt.Fprint(conn, "220 fake ESMTP\r\n")
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			command := strings.ToUpper(line)
			switch {
			case strings.HasPrefix(command, "EHLO"):
				fmt.Fprint(conn, "250-fake\r\n250 8BITMIME\r\n")
			case strings.HasPrefix(command, "MAIL FROM"), strings.HasPrefix(command, "RCPT TO"):
				log.WriteString(line)
				fmt.Fprint(conn, "250 ok\r\n")
			case strings.HasPrefix(command, "DATA"):
				fmt.Fprint(conn, "354 go ahead\r\n")
				for {
					data, err := r.ReadString('\n')
					if err != nil || data == ".\r\n" {
						break
					}
					log.WriteString(data)
				}
				fmt.Fprint(conn, "250 queued\r\n")
			case strings.HasPrefix(command, "QUIT"):
				fmt.Fprint(conn, "221 bye\r\n")
				return
			default: // NOOP, RSET
				fmt.Fprint(conn, "250 ok\r\n")
			}
		}
	}()
	return ln.Addr().(*net.TCPAddr).Port, done
}

func TestSMTPMail(t *testing.T) {
	port, session := fakeSMTP(t)
	cfg := MailSettings{Provider: "smtp", From: "noreply@example.test", FromName: "卡组", SMTPHost: "127.0.0.1", SMTPPort: port, SMTPSecurity: "none"}
	if err := sendSMTP(context.Background(), cfg, inviteEmail("https://cards.example.test", "to@example.test", "owner@example.test", "abc")); err != nil {
		t.Fatal(err)
	}
	got := <-session
	if strings.Contains(got, "AUTH") {
		t.Fatalf("authenticated without credentials:\n%s", got)
	}
	for _, want := range []string{"MAIL FROM:<noreply@example.test>", "RCPT TO:<to@example.test>", "<noreply@example.test>", "To: <to@example.test>", "text/plain", "text/html"} {
		if !strings.Contains(got, want) {
			t.Fatalf("SMTP session lacks %q:\n%s", want, got)
		}
	}
}
