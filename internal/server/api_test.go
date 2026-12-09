package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"deckhand/internal/fx"
	"deckhand/internal/store"
	"deckhand/internal/wallet"
	"deckhand/internal/wallet/wallettest"
)

func TestExpenseDate(t *testing.T) {
	if d, ok := expenseDate("2026-11-28T23:30:00+08:00"); !ok || d != "2026-11-28" {
		t.Fatalf("RFC 3339 date kept the sender's day: %q", d)
	}
}

// fakeRates adapts a plain function to rateBook.
type fakeRates func(ctx context.Context, base, date string) (map[string]fx.Quote, error)

func (f fakeRates) For(ctx context.Context, base, date string) (map[string]fx.Quote, error) {
	return f(ctx, base, date)
}

func TestAPIKeysAndExpenses(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "api.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	rates := fakeRates(func(_ context.Context, base, date string) (map[string]fx.Quote, error) {
		return map[string]fx.Quote{"USD": {Base: base, Quote: "USD", Date: date, Rate: 0.0066}}, nil
	})
	srv := httptest.NewServer(server{db: db, rates: rates}.handler())
	defer srv.Close()
	jar, _ := cookiejar.New(nil)
	browser := &http.Client{Jar: jar}
	call := func(c *http.Client, method, path, body, token string, want int) map[string]json.RawMessage {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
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
		out := map[string]json.RawMessage{}
		_ = json.Unmarshal(raw, &out)
		return out
	}
	text := func(raw json.RawMessage) string {
		var s string
		_ = json.Unmarshal(raw, &s)
		return s
	}

	account := call(browser, "POST", "/api/register", `{"email":"api@example.test","password":"test-password"}`, "", 200)
	w := wallettest.Sample()
	twin := wallet.Card{ID: "twin", Bank: "B", Name: "Twin", Network: "Visa", Region: "CN", Currencies: []string{"CNY"}, Last4: "5555", Theme: "graphite", DueMode: "day", FeeLog: []wallet.FeeRecord{}}
	other := twin
	other.ID = "twin2"
	w.Cards = append(w.Cards, twin, other)
	w.Split = wallet.Split{Enabled: true, People: []wallet.Person{{ID: "fam", Name: "家人", Color: "rose"}}, Settlements: []wallet.Settlement{}}
	put, _ := http.NewRequest("PUT", srv.URL+"/api/me/wallet", strings.NewReader(`{"data":`+mustJSON(t, w)+`}`))
	put.Header.Set("Content-Type", "application/json")
	put.Header.Set("If-Match", text(account["revision"]))
	if res, err := browser.Do(put); err != nil || res.StatusCode != 200 {
		t.Fatalf("seed wallet: %v %v", err, res.Status)
	}

	call(browser, "POST", "/api/me/keys", `{"name":" "}`, "", 400)
	created := call(browser, "POST", "/api/me/keys", `{"name":"快捷指令"}`, "", 201)
	token := text(created["token"])
	if !strings.HasPrefix(token, "dh_") || len(token) != keyLength {
		t.Fatalf("token %q", token)
	}
	var keys []apiKey
	listed, _ := browser.Get(srv.URL + "/api/me/keys")
	_ = json.NewDecoder(listed.Body).Decode(&keys)
	listed.Body.Close()
	if len(keys) != 1 || keys[0].Name != "快捷指令" || !strings.HasPrefix(token, keys[0].Prefix) {
		t.Fatalf("keys %+v", keys)
	}

	anon := http.DefaultClient
	call(anon, "GET", "/api/v1/cards", "", "", 401)
	call(anon, "GET", "/api/v1/cards", "", "dh_"+strings.Repeat("0", 64), 401)
	call(anon, "GET", "/api/me/keys", "", token, 401) // keys never reach session endpoints

	expense := func(res map[string]json.RawMessage) wallet.Expense {
		var e wallet.Expense
		if err := json.Unmarshal(res["expense"], &e); err != nil {
			t.Fatal(err)
		}
		return e
	}
	same := expense(call(anon, "POST", "/api/v1/expenses", `{"card":"8888","amount":"128.50","name":"星巴克","date":"2026-11-27","ref":"sms-1"}`, token, 201))
	if same.CardID != "icbc" || same.From != "CNY" || same.Settled != 12850 || same.Source != "same" {
		t.Fatalf("same-currency expense %+v", same)
	}
	again := call(anon, "POST", "/api/v1/expenses", `{"card":"8888","amount":999,"name":"重复投递","ref":"sms-1"}`, token, 200)
	if expense(again).ID != same.ID || string(again["created"]) != "false" {
		t.Fatal("repeated ref created a second expense")
	}
	billed := expense(call(anon, "POST", "/api/v1/expenses", `{"card":"icbc","amount":1000,"currency":"jpy","account":"USD","settled":"6.67","name":"东京","date":"2026-11-26T21:00:00+09:00"}`, token, 201))
	if billed.To != "USD" || billed.Settled != 667 || billed.Source != "manual" || billed.Date != "2026-11-26" || billed.Ref != "api-"+billed.ID || same.Ref != "sms-1" {
		t.Fatalf("billed expense %+v", billed)
	}
	market := expense(call(anon, "POST", "/api/v1/expenses", `{"card":"icbc","amount":"1000","currency":"JPY","account":"USD","name":"大阪"}`, token, 201))
	if market.Rate != "0.0066" || market.Settled != 660 || market.Source != "market" {
		t.Fatalf("market expense %+v", market)
	}
	call(anon, "POST", "/api/v1/expenses", `{"card":"0000","amount":1,"name":"x"}`, token, 404)
	call(anon, "POST", "/api/v1/expenses", `{"card":"icbc","amount":"1.234","name":"x"}`, token, 400)
	call(anon, "POST", "/api/v1/expenses", `{"card":"icbc","amount":1,"account":"HKD","name":"x"}`, token, 400)
	call(anon, "POST", "/api/v1/expenses", `{"card":"5555","amount":1,"name":"x"}`, token, 409)
	call(anon, "POST", "/api/v1/expenses", `{"card":"twin","amount":"8","name":"便利店"}`, token, 201)
	shared := expense(call(anon, "POST", "/api/v1/expenses", `{"card":"twin","amount":"66.60","name":"奶茶","person":"家人"}`, token, 201))
	if len(shared.Shares) != 1 || shared.Shares[0].PersonID != "fam" || shared.Shares[0].Amount != 6660 {
		t.Fatalf("person share %+v", shared.Shares)
	}
	call(anon, "POST", "/api/v1/expenses", `{"card":"twin","amount":"1","name":"x","person":"路人"}`, token, 404)
	call(anon, "POST", "/api/v1/expenses", `{"card":"twin","amount":"8","name":"便利店","amout":"9"}`, token, 400) // typos are rejected, not ignored

	listedExpenses, _ := http.NewRequest("GET", srv.URL+"/api/v1/expenses?card=icbc&from=2026-11-26", nil)
	listedExpenses.Header.Set("Authorization", "Bearer "+token)
	res, _ := anon.Do(listedExpenses)
	var list []wallet.Expense
	_ = json.NewDecoder(res.Body).Decode(&list)
	res.Body.Close()
	if len(list) != 3 || list[0].Date < list[len(list)-1].Date {
		t.Fatalf("filtered list %+v", list)
	}

	// The browser's revision is stale now; the server kept every write and the wallet is still valid.
	stored, _, _ := server{db: db}.loadWallet(1)
	if len(stored.Expenses) != 2+5 || stored.Validate() != nil {
		t.Fatalf("stored %d expenses", len(stored.Expenses))
	}
	call(anon, "DELETE", "/api/v1/expenses/"+same.ID, "", token, 200)
	call(anon, "DELETE", "/api/v1/expenses/"+same.ID, "", token, 404)
	call(anon, "DELETE", "/api/v1/expenses/e2", "", token, 200) // the SIM top-up it paid for stays, unlinked
	if after, _, _ := (server{db: db}).loadWallet(1); after.Sims[0].Logs[1].ExpenseID != "" || after.Validate() != nil {
		t.Fatalf("top-up still linked: %+v", after.Sims[0].Logs[1])
	}

	call(browser, "DELETE", "/api/me/keys/999", "", "", 404)
	call(browser, "DELETE", "/api/me/keys/"+string(created["id"]), "", "", 200)
	call(anon, "GET", "/api/v1/cards", "", token, 401)
}
