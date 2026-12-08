package main

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func fee(n int64) *int64 { return &n }

func sampleWallet() Wallet {
	w := emptyWallet()
	w.Cards = []Card{
		{ID: "icbc", Bank: "工商银行", Name: "牡丹万事达白金", Network: "Mastercard", Region: "CN", Currencies: []string{"CNY", "USD"}, Last4: "8888", Theme: "obsidian", StatementDay: 5, DueDay: 25, DueMode: "day", Fee: fee(200000), Anniversary: "2026-03-01", FeeLog: []FeeRecord{{Date: "2026-03-01", Outcome: "waived"}}},
		{ID: "hsbc", Bank: "HSBC", Name: "Elite", Network: "Mastercard", Region: "US", Currencies: []string{"USD"}, Theme: "midnight", StatementDay: 12, DueDay: 25, DueMode: "after", FeeLog: []FeeRecord{}},
	}
	w.Bills = []Bill{{ID: "b1", CardID: "icbc", Currency: "CNY", Amount: 328800, Statement: "2026-11-05", Due: "2026-11-25"}}
	w.Expenses = []Expense{{ID: "e1", CardID: "icbc", Name: "东京晚餐", Date: "2026-11-20", From: "JPY", To: "USD", Original: 12800, Settled: 8532, Rate: "0.006666", RateDate: "2026-11-20", Source: "manual"}}
	w.Perks = []Perk{
		{ID: "lounge", CardIDs: []string{"icbc"}, PerkSpec: PerkSpec{Type: "quota", Name: "机场贵宾厅", Icon: "lounge", Count: 6, Unit: "次", Currency: "CNY", Logic: "any", Cadence: "year", Anchor: "calendar", Cap: Cap{Cadence: "none"}, Value: 20000, Start: "2026-01-01"}, Logs: []PerkLog{{ID: "l1", Date: "2026-05-01", Count: 1}}},
		{ID: "waiver", CardIDs: []string{"icbc"}, PerkSpec: PerkSpec{Type: "goal", Name: "年费刷免", Icon: "fee", Count: 15, Unit: "笔", Amount: 1000000, Currency: "CNY", Logic: "any", Cadence: "year", Anchor: "card", Cap: Cap{Cadence: "none"}, Auto: true, WaivesFee: true, Start: "2026-03-01"}, Excluded: []string{"e1"}},
		{ID: "rescue", CardIDs: []string{"icbc", "hsbc"}, PerkSpec: PerkSpec{Type: "info", Name: "道路救援", Icon: "insurance", Currency: "USD", Logic: "any", Cadence: "none", Anchor: "calendar", Cap: Cap{Cadence: "none"}, Start: "2026-01-01"}},
	}
	w.Split = Split{Enabled: true, People: []Person{{ID: "fam", Name: "家人", Color: "rose"}}, Settlements: []Settlement{{ID: "s1", PersonID: "fam", Date: "2026-11-21", Currency: "USD", Amount: 5000}}}
	w.Expenses[0].Shares = []Share{{PersonID: "fam", Amount: 8532}}
	w.Templates = []Template{{Key: "user-icbc", Bank: "工商银行", Name: "牡丹万事达白金", Region: "CN", Network: "Mastercard", Currencies: []string{"CNY"}, Fee: fee(200000), Sources: []Source{{Label: "产品页", URL: "https://www.icbc.com.cn/"}}, Perks: []PerkSpec{{Type: "quota", Name: "贵宾厅", Icon: "lounge", Count: 6, Unit: "次", Currency: "CNY", Logic: "any", Cadence: "year", Anchor: "card", Cap: Cap{Cadence: "none"}}}}}
	return w
}

func TestWalletValidation(t *testing.T) {
	if w := sampleWallet(); !w.valid() {
		t.Fatal("sample wallet rejected")
	}
	if w := emptyWallet(); !w.valid() {
		t.Fatal("empty wallet rejected")
	}
	cases := map[string]func(*Wallet){
		"old schema":              func(w *Wallet) { w.Schema = 1 },
		"unknown home currency":   func(w *Wallet) { w.HomeCurrency = "XXX" },
		"duplicate card currency": func(w *Wallet) { w.Cards[0].Currencies = []string{"CNY", "CNY"} },
		"retired currency":        func(w *Wallet) { w.Cards[0].Currencies = []string{"BGN"} },
		"unknown network":         func(w *Wallet) { w.Cards[0].Network = "Maestro" },
		"unknown theme":           func(w *Wallet) { w.Cards[0].Theme = "forest" },
		"due after too long":      func(w *Wallet) { w.Cards[1].DueDay = 61 },
		"duplicate fee year": func(w *Wallet) {
			w.Cards[0].FeeLog = append(w.Cards[0].FeeLog, FeeRecord{Date: "2026-03-01", Outcome: "paid"})
		},
		"bill in foreign currency":   func(w *Wallet) { w.Bills[0].Currency = "HKD" },
		"unpaid bill with paid date": func(w *Wallet) { w.Bills[0].PaidOn = "2026-11-20" },
		"expense to other currency":  func(w *Wallet) { w.Expenses[0].To = "HKD" },
		"quota with two measures":    func(w *Wallet) { w.Perks[0].Amount = 100 },
		"goal without target":        func(w *Wallet) { w.Perks[1].Count, w.Perks[1].Amount = 0, 0 },
		"info with a counter":        func(w *Wallet) { w.Perks[2].Count = 1 },
		"quota waiving the fee":      func(w *Wallet) { w.Perks[0].WaivesFee = true },
		"perk currency not on card":  func(w *Wallet) { w.Perks[0].Currency = "JPY" },
		"perk on missing card":       func(w *Wallet) { w.Perks[0].CardIDs = []string{"gone"} },
		"log before start":           func(w *Wallet) { w.Perks[0].Logs[0].Date = "2025-12-31" },
		"done log with usage":        func(w *Wallet) { w.Perks[0].Logs[0].Done = true },
		"duplicate perk id":          func(w *Wallet) { w.Perks[1].ID = "lounge" },
		"template without prefix":    func(w *Wallet) { w.Templates[0].Key = "icbc" },
		"template perk currency":     func(w *Wallet) { w.Templates[0].Perks[0].Currency = "USD" },
		"template bad source":        func(w *Wallet) { w.Templates[0].Sources[0].URL = "javascript:alert(1)" },
		"share above billed amount":  func(w *Wallet) { w.Expenses[0].Shares[0].Amount = 8533 },
		"share to unknown person":    func(w *Wallet) { w.Expenses[0].Shares[0].PersonID = "nobody" },
		"same person twice": func(w *Wallet) {
			w.Expenses[0].Shares = append(w.Expenses[0].Shares, Share{PersonID: "fam", Amount: 1})
		},
		"duplicate person name": func(w *Wallet) {
			w.Split.People = append(w.Split.People, Person{ID: "fam2", Name: "家人", Color: "sky"})
		},
		"unknown person color":      func(w *Wallet) { w.Split.People[0].Color = "pink" },
		"settlement unknown person": func(w *Wallet) { w.Split.Settlements[0].PersonID = "nobody" },
		"settlement without amount": func(w *Wallet) { w.Split.Settlements[0].Amount = 0 },
	}
	for name, mutate := range cases {
		w := sampleWallet()
		mutate(&w)
		if w.valid() {
			t.Errorf("%s: accepted invalid wallet", name)
		}
	}
	w := sampleWallet()
	w.Bills[0].ID = "lounge" // the same ID may appear in different collections
	if !w.valid() {
		t.Fatal("ids should be scoped per collection")
	}
}

func TestSPAFallback(t *testing.T) {
	assets := fstest.MapFS{
		"index.html":    {Data: []byte("<!doctype html>app")},
		"assets/app.js": {Data: []byte("console.log(1)")},
		"favicon.svg":   {Data: []byte("<svg/>")},
	}
	var _ fs.FS = assets
	h := spa(assets)
	get := func(path string) *httptest.ResponseRecorder {
		res := httptest.NewRecorder()
		h.ServeHTTP(res, httptest.NewRequest(http.MethodGet, path, nil))
		return res
	}
	if res := get("/cards/abc"); res.Code != 200 || !strings.Contains(res.Body.String(), "app") {
		t.Fatalf("client route not served: %d", res.Code)
	}
	if res := get("/favicon.svg"); !strings.Contains(res.Body.String(), "<svg/>") {
		t.Fatal("static file not served")
	}
	if res := get("/assets/missing.js"); res.Code != 404 {
		t.Fatalf("missing asset should 404, got %d", res.Code)
	}
}
