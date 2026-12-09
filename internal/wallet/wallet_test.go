package wallet_test

import (
	"strings"
	"testing"

	"deckhand/internal/wallet"
	"deckhand/internal/wallet/wallettest"
)

func TestWalletValidation(t *testing.T) {
	if err := wallettest.Sample().Validate(); err != nil {
		t.Fatalf("sample wallet rejected: %v", err)
	}
	if err := wallet.Empty().Validate(); err != nil {
		t.Fatalf("empty wallet rejected: %v", err)
	}
	cases := map[string]func(*wallet.Wallet){
		"old schema":              func(w *wallet.Wallet) { w.Schema = 1 },
		"unknown home currency":   func(w *wallet.Wallet) { w.HomeCurrency = "XXX" },
		"duplicate card currency": func(w *wallet.Wallet) { w.Cards[0].Currencies = []string{"CNY", "CNY"} },
		"retired currency":        func(w *wallet.Wallet) { w.Cards[0].Currencies = []string{"BGN"} },
		"unknown network":         func(w *wallet.Wallet) { w.Cards[0].Network = "Maestro" },
		"unknown theme":           func(w *wallet.Wallet) { w.Cards[0].Theme = "forest" },
		"due after too long":      func(w *wallet.Wallet) { w.Cards[1].DueDay = 61 },
		"duplicate fee year": func(w *wallet.Wallet) {
			w.Cards[0].FeeLog = append(w.Cards[0].FeeLog, wallet.FeeRecord{Date: "2026-03-01", Outcome: "paid"})
		},
		"bill in foreign currency":   func(w *wallet.Wallet) { w.Bills[0].Currency = "HKD" },
		"unpaid bill with paid date": func(w *wallet.Wallet) { w.Bills[0].PaidOn = "2026-11-20" },
		"expense to other currency":  func(w *wallet.Wallet) { w.Expenses[0].To = "HKD" },
		"quota with two measures":    func(w *wallet.Wallet) { w.Perks[0].Amount = 100 },
		"goal without target":        func(w *wallet.Wallet) { w.Perks[1].Count, w.Perks[1].Amount = 0, 0 },
		"info with a counter":        func(w *wallet.Wallet) { w.Perks[2].Count = 1 },
		"quota waiving the fee":      func(w *wallet.Wallet) { w.Perks[0].WaivesFee = true },
		"perk currency not on card":  func(w *wallet.Wallet) { w.Perks[0].Currency = "JPY" },
		"perk on missing card":       func(w *wallet.Wallet) { w.Perks[0].CardIDs = []string{"gone"} },
		"log before start":           func(w *wallet.Wallet) { w.Perks[0].Logs[0].Date = "2025-12-31" },
		"done log with usage":        func(w *wallet.Wallet) { w.Perks[0].Logs[0].Done = true },
		"duplicate perk id":          func(w *wallet.Wallet) { w.Perks[1].ID = "lounge" },
		"template without prefix":    func(w *wallet.Wallet) { w.Templates[0].Key = "icbc" },
		"template perk currency":     func(w *wallet.Wallet) { w.Templates[0].Perks[0].Currency = "USD" },
		"template bad source":        func(w *wallet.Wallet) { w.Templates[0].Sources[0].URL = "javascript:alert(1)" },
		"share above billed amount":  func(w *wallet.Wallet) { w.Expenses[0].Shares[0].Amount = 8533 },
		"share to unknown person":    func(w *wallet.Wallet) { w.Expenses[0].Shares[0].PersonID = "nobody" },
		"same person twice": func(w *wallet.Wallet) {
			w.Expenses[0].Shares = append(w.Expenses[0].Shares, wallet.Share{PersonID: "fam", Amount: 1})
		},
		"duplicate person name": func(w *wallet.Wallet) {
			w.Split.People = append(w.Split.People, wallet.Person{ID: "fam2", Name: "家人", Color: "sky"})
		},
		"unknown person color":        func(w *wallet.Wallet) { w.Split.People[0].Color = "pink" },
		"settlement unknown person":   func(w *wallet.Wallet) { w.Split.Settlements[0].PersonID = "nobody" },
		"settlement without amount":   func(w *wallet.Wallet) { w.Split.Settlements[0].Amount = 0 },
		"sim bound to missing card":   func(w *wallet.Wallet) { w.Sims[0].CardIDs = []string{"gone"} },
		"autopay from missing card":   func(w *wallet.Wallet) { w.Sims[0].Keep.CardID = "gone" },
		"cycle without fee":           func(w *wallet.Wallet) { w.Sims[0].Keep.Fee = 0 },
		"cycle of 37 months":          func(w *wallet.Wallet) { w.Sims[0].Keep.Every, w.Sims[0].Keep.Unit = 37, "month" },
		"use rule counting nothing":   func(w *wallet.Wallet) { w.Sims[1].Keep.Counts = nil },
		"use rule counting balance":   func(w *wallet.Wallet) { w.Sims[1].Keep.Counts = []string{"balance"} },
		"use rule without date":       func(w *wallet.Wallet) { w.Sims[1].Keep.Since = "" },
		"validity with a period":      func(w *wallet.Wallet) { w.Sims[3].Keep.Every = 30 },
		"validity without date":       func(w *wallet.Wallet) { w.Sims[3].Keep.Until = "" },
		"no rule with grace":          func(w *wallet.Wallet) { w.Sims[2].Keep = wallet.Keep{Kind: "none", Unit: "day", Grace: 5} },
		"number without plus":         func(w *wallet.Wallet) { w.Sims[0].Number = "12025550123" },
		"short iccid":                 func(w *wallet.Wallet) { w.Sims[1].ICCID = "8944" },
		"unknown sim form":            func(w *wallet.Wallet) { w.Sims[0].Form = "nano" },
		"icon path traversal":         func(w *wallet.Wallet) { w.Sims[1].Icon = "../etc/passwd" },
		"icon in upper case":          func(w *wallet.Wallet) { w.Sims[1].Icon = "234/Giffgaff" },
		"icon without scope":          func(w *wallet.Wallet) { w.Sims[1].Icon = "giffgaff" },
		"unknown sim theme":           func(w *wallet.Wallet) { w.Sims[0].Theme = "neon" },
		"duplicate service":           func(w *wallet.Wallet) { w.Sims[0].Services = []string{"Apple ID", "Apple ID"} },
		"log paid by missing expense": func(w *wallet.Wallet) { w.Sims[0].Logs[1].ExpenseID = "gone" },
		"expense paying two logs":     func(w *wallet.Wallet) { w.Sims[3].Logs[0].ExpenseID = "e2" },
		"plan paid by card and balance": func(w *wallet.Wallet) {
			w.Sims[0].Logs[1].ExpenseID = ""
			w.Sims[3].Logs[1].ExpenseID = "e2"
		},
		"top-up from the balance":  func(w *wallet.Wallet) { w.Sims[0].Logs[1].FromBalance = true },
		"top-up of nothing":        func(w *wallet.Wallet) { w.Sims[3].Logs[0].Amount = 0 },
		"top-up with a data quota": func(w *wallet.Wallet) { w.Sims[3].Logs[0].Data = 100 },
		"expiry before the entry":  func(w *wallet.Wallet) { w.Sims[3].Logs[0].Until = "2026-11-30" },
		"use with an expiry":       func(w *wallet.Wallet) { w.Sims[1].Logs[0].Until = "2027-01-01" },
		"use paid by card": func(w *wallet.Wallet) {
			w.Sims[0].Logs[1].ExpenseID = ""
			w.Sims[1].Logs[0].FromBalance, w.Sims[1].Logs[0].ExpenseID = false, "e2"
		},
		"null wallet list":         func(w *wallet.Wallet) { w.Sims = nil },
		"null sim list":            func(w *wallet.Wallet) { w.Sims[0].Services = nil },
		"null rule counts":         func(w *wallet.Wallet) { w.Sims[0].Keep.Counts = nil },
		"null plan regions":        func(w *wallet.Wallet) { w.Sims[0].Logs[0].Regions = nil },
		"null card fee log":        func(w *wallet.Wallet) { w.Cards[1].FeeLog = nil },
		"null perk exclusions":     func(w *wallet.Wallet) { w.Perks[0].Excluded = nil },
		"null settlements":         func(w *wallet.Wallet) { w.Split.Settlements = nil },
		"plan without name":        func(w *wallet.Wallet) { w.Sims[2].Logs[0].Name = "" },
		"plan ending before start": func(w *wallet.Wallet) { w.Sims[3].Logs[1].End = "2026-12-01" },
		"plan region twice":        func(w *wallet.Wallet) { w.Sims[2].Logs[0].Regions = []string{"JP", "JP"} },
		"unknown log kind":         func(w *wallet.Wallet) { w.Sims[1].Logs[0].Kind = "call" },
		"duplicate sim log id":     func(w *wallet.Wallet) { w.Sims[1].Logs[0].ID = "u1" },
		"duplicate sim id":         func(w *wallet.Wallet) { w.Sims[1].ID = "ultra" },
	}
	for name, mutate := range cases {
		w := wallettest.Sample()
		mutate(&w)
		if w.Validate() == nil {
			t.Errorf("%s: accepted invalid wallet", name)
		}
	}
	w := wallettest.Sample()
	w.Bills[0].ID = "lounge" // the same ID may appear in different collections
	if err := w.Validate(); err != nil {
		t.Fatalf("ids should be scoped per collection: %v", err)
	}
}

// A refusal is shown as is, so it names the item and the field the way the forms do.
func TestValidationExplains(t *testing.T) {
	cases := map[string]func(*wallet.Wallet){
		"信用卡「HSBC Elite」的发卡地区无效，请重新选择":                        func(w *wallet.Wallet) { w.Cards[1].Region = "XX" },
		"信用卡「工商银行 牡丹万事达白金」的币种 CNY 不受支持，或在「主结算币种」和「外币账户」中选重复了": func(w *wallet.Wallet) { w.Cards[0].Currencies = []string{"CNY", "CNY"} },
		"信用卡「工商银行 牡丹万事达白金」的年费记录中 2026-03-01 这一条的日期和另一条重复，同一天只能记一条": func(w *wallet.Wallet) {
			w.Cards[0].FeeLog = append(w.Cards[0].FeeLog, wallet.FeeRecord{Date: "2026-03-01", Outcome: "paid"})
		},
		"信用卡「工商银行 牡丹万事达白金」的账单中 2026-11-05 这一条的还款日不能早于账单日":       func(w *wallet.Wallet) { w.Bills[0].Due = "2026-11-01" },
		"消费「东京晚餐」（2026-11-20）的入账金额和按汇率换算的结果对不上，请重新填写入账金额":       func(w *wallet.Wallet) { w.Expenses[0].Settled++ },
		"权益「机场贵宾厅」的使用记录中 2025-12-31 这一条的使用日期不在这项权益的生效日期和截止日期之间": func(w *wallet.Wallet) { w.Perks[0].Logs[0].Date = "2025-12-31" },
		"手机卡「CelcomDigi」的充值记录中 2026-12-01 这一条的新有效期至不能早于这条记录的日期": func(w *wallet.Wallet) { w.Sims[3].Logs[0].Until = "2026-11-30" },
		"手机卡「Ultra Mobile PayGo」的扣费周期应在 1–1100 天或 1–36 个月之间":    func(w *wallet.Wallet) { w.Sims[0].Keep.Every, w.Sims[0].Keep.Unit = 37, "month" },
		"还款记录中 2026-11-21 这一条的还款金额要大于 0，且不超过 10 亿":              func(w *wallet.Wallet) { w.Split.Settlements[0].Amount = 0 },
		"模板「工商银行 牡丹万事达白金」的权益「贵宾厅」的币种 USD 不是适用卡片的结算币种，请重新选择币种":   func(w *wallet.Wallet) { w.Templates[0].Perks[0].Currency = "USD" },
		"数据来自其他版本的 Deckhand，请刷新页面后再保存":                          func(w *wallet.Wallet) { w.Schema = 2 },
	}
	for want, mutate := range cases {
		w := wallettest.Sample()
		mutate(&w)
		if err := w.Validate(); err == nil || err.Error() != want {
			t.Errorf("got %v, want %s", err, want)
		}
	}
	// Limits count characters, as the form fields do, not the bytes Chinese text takes.
	w := wallettest.Sample()
	w.Sims[2].Logs[0].Name = strings.Repeat("漫", 120)
	if err := w.Validate(); err != nil {
		t.Fatalf("120 characters rejected: %v", err)
	}
	w.Sims[2].Logs[0].Name += "游"
	if err := w.Validate(); err == nil || err.Error() != "手机卡「Club SIM」的套餐记录中 2026-07-01 这一条的套餐名称太长，最多 120 个字" {
		t.Fatalf("121 characters: %v", err)
	}
}

func TestRemoveExpense(t *testing.T) {
	w := wallettest.Sample()
	if w.RemoveExpense("missing") {
		t.Fatal("removed an expense that does not exist")
	}
	// The Ultra top-up stays on the SIM, unlinked; the goal perk stops excluding the dinner.
	if !w.RemoveExpense("e2") || !w.RemoveExpense("e1") || len(w.Expenses) != 0 {
		t.Fatalf("expenses left: %+v", w.Expenses)
	}
	if top := w.Sims[0].Logs[1]; top.Kind != "topup" || top.ExpenseID != "" {
		t.Fatalf("top-up still linked: %+v", top)
	}
	if err := w.Validate(); len(w.Perks[1].Excluded) != 0 || err != nil {
		t.Fatalf("references left behind: %+v (%v)", w.Perks[1].Excluded, err)
	}
}
