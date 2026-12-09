package server

import (
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"deckhand/internal/store"
	"deckhand/internal/wallet"
	"deckhand/internal/wallet/wallettest"
)

// openRegistration turns on public sign-up, which is off by default, so a test can register several accounts.
func openRegistration(t *testing.T, db *sql.DB) {
	t.Helper()
	cfg := defaultSettings()
	cfg.Registration = true
	if err := (server{db: db}).saveSettings(cfg); err != nil {
		t.Fatal(err)
	}
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestWalletSync(t *testing.T) {
	path := filepath.Join(t.TempDir(), "wallet.db")
	db, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	openRegistration(t, db)
	s := httptest.NewServer((server{db: db}).handler())
	defer s.Close()
	client := func() *http.Client { jar, _ := cookiejar.New(nil); return &http.Client{Jar: jar} }
	phone, desktop, other := client(), client(), client()
	call := func(c *http.Client, method, route, body, tag string, want int) map[string]json.RawMessage {
		t.Helper()
		req, err := http.NewRequest(method, s.URL+"/api/"+route, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		if tag != "" {
			req.Header.Set("If-Match", tag)
		}
		res, err := c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want {
			t.Fatalf("%s %s: got %d, want %d: %s", method, route, res.StatusCode, want, b)
		}
		var out map[string]json.RawMessage
		if err = json.Unmarshal(b, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	empty := mustJSON(t, wallet.Empty())
	const creds = `"email":"owner@example.com","password":"test-password"`
	data := mustJSON(t, wallettest.Sample())
	call(phone, "GET", "me/wallet", "", "", 401)
	first := call(phone, "POST", "register", "{"+creds+"}", "", 200)
	call(desktop, "POST", "login", "{"+creds+"}", "", 200)
	var tag string
	if err := json.Unmarshal(first["revision"], &tag); err != nil {
		t.Fatal(err)
	}
	call(phone, "PUT", "me/wallet", `{"data":`+data+"}", tag, 200)
	call(desktop, "PUT", "me/wallet", `{"data":`+data+"}", tag, 409)
	response := call(desktop, "GET", "me/wallet", "", "", 200)
	if string(response["revision"]) != `"\"wallet-1-2\""` {
		t.Fatalf("revision after the save: %s", response["revision"])
	}
	var got wallet.Wallet
	if err := json.Unmarshal(response["data"], &got); err != nil || len(got.Bills) != 1 || got.Bills[0].Amount != 328800 || len(got.Perks) != 3 {
		t.Fatal("missing synced wallet")
	}
	call(other, "POST", "register", `{"email":"otname@example.com","password":"test-password"}`, "", 200)
	if res := call(other, "GET", "me/wallet", "", "", 200); string(res["data"]) != empty {
		t.Fatalf("account isolation failed: %s", res["data"])
	}
	current := `"wallet-1-2"`
	refused := call(phone, "PUT", "me/wallet", `{"data":`+strings.Replace(data, `"cardId":"icbc"`, `"cardId":"missing"`, 1)+"}", current, 400)
	if string(refused["error"]) != `"保存失败：账单中 2026-11-05 这一条的所属卡片不存在，请重新选择卡片"` {
		t.Fatalf("refusal: %s", refused["error"])
	}
	call(phone, "PUT", "me/wallet", `{"data":`+strings.Replace(data, `"schema":3`, `"schema":2`, 1)+"}", current, 400)
	call(phone, "PUT", "me/wallet", `{"data":`+data+"}", "", 428)
	// A page still showing another account cannot save into this one, nor retry into it.
	call(phone, "PUT", "me/wallet", `{"data":`+data+"}", `"wallet-2-1"`, 412)
	call(phone, "POST", "logout", "", "", 200)
	call(phone, "GET", "me/wallet", "", "", 401)
	call(desktop, "GET", "me/wallet", "", "", 200)
	second, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer second.Close()
	var stored string
	if err = second.QueryRow("SELECT w.data FROM wallets w JOIN accounts a ON w.user_id=a.id WHERE a.email='owner@example.com'").Scan(&stored); err != nil || !strings.Contains(stored, "328800") {
		t.Fatal("wallet not persisted")
	}
}

func TestHeadersAndHealth(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "headers.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, tc := range []struct {
		secure bool
		path   string
		want   int
	}{{false, "/healthz", 200}, {false, "/api/config", 200}, {true, "/api/config", 200}} {
		res := httptest.NewRecorder()
		server{db: db, secure: tc.secure}.handler().ServeHTTP(res, httptest.NewRequest("GET", tc.path, nil))
		h := res.Header()
		if res.Code != tc.want || !strings.Contains(h.Get("Content-Security-Policy"), "frame-ancestors 'none'") || h.Get("X-Content-Type-Options") != "nosniff" ||
			h.Get("X-Frame-Options") != "DENY" || h.Get("Referrer-Policy") != "same-origin" || (h.Get("Strict-Transport-Security") != "") != tc.secure {
			t.Fatalf("%s secure=%v: %d %v", tc.path, tc.secure, res.Code, h)
		}
	}
}
