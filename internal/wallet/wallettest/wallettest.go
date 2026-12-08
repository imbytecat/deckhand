// Package wallettest provides a populated wallet for tests in other packages.
package wallettest

import "deckhand/internal/wallet"

func fee(n int64) *int64 { return &n }

// Sample returns a valid wallet that exercises every collection: cards, bills, expenses,
// perks, templates, the split ledger and one SIM per keep-alive rule.
func Sample() wallet.Wallet {
	w := wallet.Empty()
	w.Cards = []wallet.Card{
		{ID: "icbc", Bank: "工商银行", Name: "牡丹万事达白金", Network: "Mastercard", Region: "CN", Currencies: []string{"CNY", "USD"}, Last4: "8888", Theme: "obsidian", StatementDay: 5, DueDay: 25, DueMode: "day", Fee: fee(200000), Anniversary: "2026-03-01", FeeLog: []wallet.FeeRecord{{Date: "2026-03-01", Outcome: "waived"}}},
		{ID: "hsbc", Bank: "HSBC", Name: "Elite", Network: "Mastercard", Region: "US", Currencies: []string{"USD"}, Theme: "midnight", StatementDay: 12, DueDay: 25, DueMode: "after", FeeLog: []wallet.FeeRecord{}},
	}
	w.Bills = []wallet.Bill{{ID: "b1", CardID: "icbc", Currency: "CNY", Amount: 328800, Statement: "2026-11-05", Due: "2026-11-25"}}
	w.Expenses = []wallet.Expense{{ID: "e1", CardID: "icbc", Name: "东京晚餐", Date: "2026-11-20", From: "JPY", To: "USD", Original: 12800, Settled: 8532, Rate: "0.006666", RateDate: "2026-11-20", Source: "manual"}}
	w.Perks = []wallet.Perk{
		{ID: "lounge", CardIDs: []string{"icbc"}, PerkSpec: wallet.PerkSpec{Type: "quota", Name: "机场贵宾厅", Icon: "lounge", Count: 6, Unit: "次", Currency: "CNY", Logic: "any", Cadence: "year", Anchor: "calendar", Cap: wallet.Cap{Cadence: "none"}, Value: 20000, Start: "2026-01-01"}, Excluded: []string{}, Logs: []wallet.PerkLog{{ID: "l1", Date: "2026-05-01", Count: 1}}},
		{ID: "waiver", CardIDs: []string{"icbc"}, PerkSpec: wallet.PerkSpec{Type: "goal", Name: "年费刷免", Icon: "fee", Count: 15, Unit: "笔", Amount: 1000000, Currency: "CNY", Logic: "any", Cadence: "year", Anchor: "card", Cap: wallet.Cap{Cadence: "none"}, Auto: true, WaivesFee: true, Start: "2026-03-01"}, Excluded: []string{"e1"}, Logs: []wallet.PerkLog{}},
		{ID: "rescue", CardIDs: []string{"icbc", "hsbc"}, PerkSpec: wallet.PerkSpec{Type: "info", Name: "道路救援", Icon: "insurance", Currency: "USD", Logic: "any", Cadence: "none", Anchor: "calendar", Cap: wallet.Cap{Cadence: "none"}, Start: "2026-01-01"}, Excluded: []string{}, Logs: []wallet.PerkLog{}},
	}
	w.Split = wallet.Split{Enabled: true, People: []wallet.Person{{ID: "fam", Name: "家人", Color: "rose"}}, Settlements: []wallet.Settlement{{ID: "s1", PersonID: "fam", Date: "2026-11-21", Currency: "USD", Amount: 5000}}}
	w.Expenses[0].Shares = []wallet.Share{{PersonID: "fam", Amount: 8532}}
	w.Templates = []wallet.Template{{Key: "user-icbc", Bank: "工商银行", Name: "牡丹万事达白金", Region: "CN", Network: "Mastercard", Currencies: []string{"CNY"}, Fee: fee(200000), Sources: []wallet.Source{{Label: "产品页", URL: "https://www.icbc.com.cn/"}}, Perks: []wallet.PerkSpec{{Type: "quota", Name: "贵宾厅", Icon: "lounge", Count: 6, Unit: "次", Currency: "CNY", Logic: "any", Cadence: "year", Anchor: "card", Cap: wallet.Cap{Cadence: "none"}}}}}
	// One number per keep-alive rule; the US top-up was paid with the icbc card (expense e2).
	w.Expenses = append(w.Expenses, wallet.Expense{ID: "e2", CardID: "icbc", Name: "Ultra 充值", Date: "2026-11-20", From: "USD", To: "USD", Original: 1500, Settled: 1500, Rate: "1", RateDate: "2026-11-20", Source: "same"})
	w.Sims = []wallet.Sim{
		{ID: "ultra", Carrier: "Ultra Mobile", Name: "PayGo", Region: "US", Number: "+12025550123", Form: "physical", Currency: "USD", Theme: "aurora", CardIDs: []string{"icbc", "hsbc"}, Services: []string{"Apple ID"},
			Keep: wallet.Keep{Kind: "cycle", Fee: 300, Every: 30, Unit: "day", Since: "2026-11-01", Grace: 30, Counts: []string{}},
			Logs: []wallet.SimLog{
				{ID: "u1", Kind: "balance", Date: "2026-11-01", Amount: 600, Regions: []string{}},
				{ID: "u2", Kind: "topup", Date: "2026-11-20", Amount: 1500, ExpenseID: "e2", Regions: []string{}},
			}},
		{ID: "giff", Carrier: "giffgaff", Region: "GB", Number: "+447700900123", Form: "esim", ICCID: "8944110012345678901", Currency: "GBP", Theme: "graphite", Icon: "234/giffgaff", CardIDs: []string{}, Services: []string{},
			Keep: wallet.Keep{Kind: "use", Every: 6, Unit: "month", Since: "2026-06-15", Grace: 30, Counts: []string{"topup", "plan", "use"}},
			Logs: []wallet.SimLog{{ID: "g1", Kind: "use", Date: "2026-09-01", Amount: 30, FromBalance: true, Name: "发短信", Regions: []string{}}}},
		{ID: "club", Carrier: "Club SIM", Region: "HK", Form: "esim", Currency: "HKD", Theme: "ocean", CardIDs: []string{}, Services: []string{},
			Keep: wallet.Keep{Kind: "use", Every: 365, Unit: "day", Since: "2026-01-10", Counts: []string{"plan"}},
			Logs: []wallet.SimLog{{ID: "c1", Kind: "plan", Date: "2026-07-01", Amount: 1500, Name: "亚太漫游 1 天", Start: "2026-07-01", End: "2026-07-02", Data: 500, Regions: []string{"JP", "KR"}}}},
		{ID: "celcom", Carrier: "CelcomDigi", Region: "MY", Number: "+60123456789", Form: "physical", Currency: "MYR", Theme: "emerald", CardIDs: []string{}, Services: []string{},
			Keep: wallet.Keep{Kind: "validity", Unit: "day", Until: "2027-01-10", Grace: 50, Counts: []string{}},
			Logs: []wallet.SimLog{
				{ID: "m1", Kind: "topup", Date: "2026-12-01", Amount: 3000, Until: "2027-01-10", Regions: []string{}},
				{ID: "m2", Kind: "plan", Date: "2026-12-02", Amount: 3500, FromBalance: true, Name: "漫游 7 天 5GB", Start: "2026-12-02", End: "2026-12-09", Data: 5120, Regions: []string{"CN"}},
			}},
	}
	return w
}
