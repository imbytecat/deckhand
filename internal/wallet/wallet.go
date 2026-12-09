package wallet

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"deckhand/web"
)

// Schema 3 is the only wallet shape the server accepts.
const Schema = 3

type Card struct {
	ID           string      `json:"id"`
	Bank         string      `json:"bank"`
	Name         string      `json:"name"`
	Network      string      `json:"network"`
	Region       string      `json:"region"`
	Currencies   []string    `json:"currencies"`
	Last4        string      `json:"last4"`
	Theme        string      `json:"theme"`
	Image        string      `json:"image"`
	StatementDay int         `json:"statementDay"`
	DueDay       int         `json:"dueDay"`
	DueMode      string      `json:"dueMode"`
	Fee          *int64      `json:"fee"`
	Anniversary  string      `json:"anniversary"`
	FeeNote      string      `json:"feeNote"`
	FeeLog       []FeeRecord `json:"feeLog"`
	Product      string      `json:"product"`
	Note         string      `json:"note"`
}

type FeeRecord struct {
	Date    string `json:"date"`
	Outcome string `json:"outcome"`
	Amount  int64  `json:"amount"`
}

type Bill struct {
	ID        string `json:"id"`
	CardID    string `json:"cardId"`
	Currency  string `json:"currency"`
	Amount    int64  `json:"amount"`
	Statement string `json:"statement"`
	Due       string `json:"due"`
	Paid      bool   `json:"paid"`
	PaidOn    string `json:"paidOn"`
}

type Wallet struct {
	Schema       int        `json:"schema"`
	HomeCurrency string     `json:"homeCurrency"`
	Cards        []Card     `json:"cards"`
	Sims         []Sim      `json:"sims"`
	Bills        []Bill     `json:"bills"`
	Expenses     []Expense  `json:"expenses"`
	Perks        []Perk     `json:"perks"`
	Templates    []Template `json:"templates"`
	Split        Split      `json:"split"`
}

// Split is the optional cost-sharing ledger: expenses (or parts of them) charged to
// your card but owed by someone else, such as a supplementary card holder.
type Split struct {
	Enabled     bool         `json:"enabled"`
	People      []Person     `json:"people"`
	Settlements []Settlement `json:"settlements"`
}

type Person struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

// Settlement records money a person paid back.
type Settlement struct {
	ID       string `json:"id"`
	PersonID string `json:"personId"`
	Date     string `json:"date"`
	Currency string `json:"currency"`
	Amount   int64  `json:"amount"`
	Note     string `json:"note"`
}

// Share assigns part of an expense, in its settlement currency, to a person.
type Share struct {
	PersonID string `json:"personId"`
	Amount   int64  `json:"amount"`
}

func Empty() Wallet {
	return Wallet{Schema: Schema, HomeCurrency: "CNY", Cards: []Card{}, Sims: []Sim{}, Bills: []Bill{}, Expenses: []Expense{}, Perks: []Perk{}, Templates: []Template{},
		Split: Split{People: []Person{}, Settlements: []Settlement{}}}
}

// RemoveExpense deletes an expense and every reference to it: perks stop excluding it and the SIM
// log entry it paid for stays, no longer linked to a card. It reports whether the expense existed.
func (w *Wallet) RemoveExpense(id string) bool {
	i := slices.IndexFunc(w.Expenses, func(e Expense) bool { return e.ID == id })
	if i < 0 {
		return false
	}
	w.Expenses = slices.Delete(w.Expenses, i, i+1)
	for p := range w.Perks {
		w.Perks[p].Excluded = slices.DeleteFunc(w.Perks[p].Excluded, func(x string) bool { return x == id })
	}
	for s := range w.Sims {
		for l := range w.Sims[s].Logs {
			if w.Sims[s].Logs[l].ExpenseID == id {
				w.Sims[s].Logs[l].ExpenseID = ""
			}
		}
	}
	return true
}

const maxAmount = 99_999_999_999

var (
	keyPattern = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")
	lastFour   = regexp.MustCompile("^[0-9]{4}$")
	networks   = []string{"Visa", "Mastercard", "Amex", "UnionPay", "JCB", "Discover", "Diners", "Other"}
	themes     = []string{"obsidian", "graphite", "titanium", "midnight", "ocean", "emerald", "burgundy", "copper", "champagne", "aurora", "sakura"}
	outcomes   = []string{"paid", "waived", "points"}
	colors     = []string{"rose", "amber", "emerald", "sky", "violet", "slate"}
	// regions maps every region the app offers to its local currency; the web client reads the same file.
	regions = web.Regions()
	// facePath is where a stored card face is served: `/api/images/<SHA-256 of the file>.webp`.
	facePath = regexp.MustCompile(`^/api/images/[0-9a-f]{64}\.webp$`)
)

func DateOK(s string) bool {
	t, err := time.Parse(time.DateOnly, s)
	return err == nil && t.Year() > 1900
}
func feeOr(f *int64) int64 {
	if f == nil {
		return 0
	}
	return *f
}
func amount(n int64) bool { return n >= 0 && n <= maxAmount }
func regionOK(s string) bool {
	_, ok := regions[s]
	return ok
}
func webURL(s string) bool {
	u, err := url.Parse(s)
	return len(s) <= 1200 && err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != "" && u.User == nil
}

// FacePath is the address a stored card face is served at; a card keeps it as its image.
func FacePath(name string) string { return "/api/images/" + name }

// FaceOK reports whether path is an address FacePath hands out for a stored face.
func FaceOK(path string) bool { return facePath.MatchString(path) }

// A refused wallet is explained in the words the app shows: which item and which of its fields,
// such as 信用卡「HSBC Elite」的地区无效, so whoever entered it can find what to fix.

// first returns the first problem, so a check reads as a list of rules.
func first(problems ...error) error {
	for _, p := range problems {
		if p != nil {
			return p
		}
	}
	return nil
}

// incomplete is a list the client always sends, even empty, that is missing: the page is out of date.
const incomplete = "数据不完整，请刷新页面后再保存"

// stale is a stored reference the user never sees (a record key) that has gone missing or doubled.
const stale = "这条记录出现了重复或损坏，请刷新页面后再保存"

// rule reports problem unless ok.
func rule(ok bool, problem string) error {
	if ok {
		return nil
	}
	return errors.New(problem)
}

// pick reports a choice field (a selector, not typed text) as invalid unless ok.
func pick(ok bool, field string) error { return rule(ok, field+"无效，请重新选择") }

// day reports a date field that is not a real date. Every date in the app is picked from a calendar, never
// typed, so the fix is to pick it again rather than to learn a format.
func day(s, field string, optional bool) error {
	return rule(DateOK(s) || (optional && s == ""), field+"不是有效日期，请重新选择")
}

// money reports an amount that is negative or too large to be one; positive also refuses zero.
func money(n int64, field string, positive bool) error {
	if positive {
		return rule(n > 0 && amount(n), field+"要大于 0，且不超过 10 亿")
	}
	return rule(amount(n), field+"不能为负数，且不超过 10 亿")
}

// text limits a free-text field to max characters, the way the form fields count them.
func text(field, s string, max int) error {
	return rule(utf8.RuneCountInString(s) <= max, fmt.Sprintf("%s太长，最多 %d 个字", field, max))
}

// label is a text field that must be filled in.
func label(field, s string, max int) error {
	return first(rule(strings.TrimSpace(s) != "", field+"不能为空"), text(field, s, max))
}

// atMost limits how many entries a list holds.
func atMost(n, limit int, what, unit string) error {
	return rule(n <= limit, fmt.Sprintf("%s最多 %d %s", what, limit, unit))
}

// in prefixes a problem with the item it was found in.
func in(item string, problem error) error {
	if problem == nil {
		return nil
	}
	return fmt.Errorf("%s的%w", item, problem)
}

// entry names a dated record in a list, such as 使用记录中 2026-11-01 这一条.
func entry(list, date string, problem error) error {
	which := list + "中 " + date + " 这一条"
	if date == "" {
		which = list + "中有一条"
	}
	return in(which, problem)
}

// named labels an item by the name its owner gave it, shortened to stay readable.
func named(kind, name string) string {
	name = strings.Join(strings.Fields(name), " ")
	if name == "" {
		return "未命名的" + kind
	}
	if r := []rune(name); len(r) > 24 {
		name = string(r[:24]) + "…"
	}
	return kind + "「" + name + "」"
}

// ids keeps the ids of each collection unique; the same id may appear in different collections.
type ids map[[2]string]bool

func (seen ids) fresh(kind, id string) error {
	key := [2]string{kind, id}
	if !keyPattern.MatchString(id) || seen[key] {
		return errors.New(stale)
	}
	seen[key] = true
	return nil
}

// currencies requires 1–12 distinct supported codes; the first is the card's primary account.
func currencies(codes []string) error {
	if len(codes) == 0 {
		return errors.New("主结算币种不能为空，请至少选一个币种")
	}
	if len(codes) > 12 {
		return errors.New("主结算币种和外币账户加起来最多 12 种")
	}
	for i, c := range codes {
		if !UnitOK(c) || slices.Contains(codes[:i], c) {
			return errors.New("币种 " + c + " 不受支持，或在「主结算币种」和「外币账户」中选重复了")
		}
	}
	return nil
}

func (c Card) check() error {
	dueMax, dueRange := 31, "还款日应在每月 1–31 日之间"
	if c.DueMode == "after" {
		dueMax, dueRange = 60, "还款日应在账单日后 1–60 天之间"
	}
	if err := first(
		label("发卡银行", c.Bank, 180),
		label("卡片名称", c.Name, 240),
		pick(slices.Contains(networks, c.Network), "卡组织"),
		pick(regionOK(c.Region), "发卡地区"),
		currencies(c.Currencies),
		rule(c.Last4 == "" || lastFour.MatchString(c.Last4), "卡号后四位应为 4 位数字"),
		pick(slices.Contains(themes, c.Theme), "卡面颜色"),
		rule(c.Image == "" || FaceOK(c.Image), "卡面图片无效，请重新选择或上传"),
		rule(c.StatementDay >= 0 && c.StatementDay <= 31, "账单日应在每月 1–31 日之间"),
		rule((c.DueMode == "day" || c.DueMode == "after") && c.DueDay >= 0 && c.DueDay <= dueMax, dueRange),
		money(feeOr(c.Fee), "年费金额", false),
		day(c.Anniversary, "年费日", true),
		text("减免政策", c.FeeNote, 600),
		text("备注", c.Note, 1200),
		rule(c.Product == "" || keyPattern.MatchString(c.Product), "所用模板的标记无效，请刷新页面后再保存"),
		rule(c.FeeLog != nil, incomplete),
		atMost(len(c.FeeLog), 100, "年费记录", "条"),
	); err != nil {
		return err
	}
	for i, r := range c.FeeLog {
		if err := first(
			day(r.Date, "日期", false),
			rule(!slices.ContainsFunc(c.FeeLog[:i], func(o FeeRecord) bool { return o.Date == r.Date }), "日期和另一条重复，同一天只能记一条"),
			pick(slices.Contains(outcomes, r.Outcome), "年费结果"),
			money(r.Amount, "实缴金额", false),
		); err != nil {
			return entry("年费记录", r.Date, err)
		}
	}
	return nil
}

// Validate checks a whole wallet before it is stored and explains the first problem it finds.
func (w Wallet) Validate() error {
	if w.Schema != Schema {
		return errors.New("数据来自其他版本的 Deckhand，请刷新页面后再保存")
	}
	// Lists are always present, even when empty: the client reads them without checking.
	if w.Cards == nil || w.Sims == nil || w.Bills == nil || w.Expenses == nil || w.Perks == nil || w.Templates == nil || w.Split.People == nil || w.Split.Settlements == nil {
		return errors.New(incomplete)
	}
	if err := first(
		rule(UnitOK(w.HomeCurrency), "本币设置无效，请刷新页面后再保存"),
		atMost(len(w.Cards), 300, "信用卡", "张"),
		atMost(len(w.Sims), 100, "手机卡", "张"),
		atMost(len(w.Bills), 5000, "账单", "笔"),
		atMost(len(w.Expenses), 10000, "消费", "笔"),
		atMost(len(w.Perks), 1000, "权益", "项"),
		atMost(len(w.Templates), 300, "模板", "个"),
		atMost(len(w.Split.People), 20, "分账成员", "人"),
		atMost(len(w.Split.Settlements), 5000, "还款记录", "条"),
	); err != nil {
		return err
	}
	seen := ids{}
	cards := map[string]Card{}
	for _, c := range w.Cards {
		if err := first(seen.fresh("card", c.ID), c.check()); err != nil {
			return in(named("信用卡", c.Bank+" "+c.Name), err)
		}
		cards[c.ID] = c
	}
	for _, b := range w.Bills {
		card, ok := cards[b.CardID]
		if err := entry("账单", b.Statement, first(
			seen.fresh("bill", b.ID),
			rule(ok, "所属卡片不存在，请重新选择卡片"),
			rule(!ok || slices.Contains(card.Currencies, b.Currency), "币种账户 "+b.Currency+" 不是这张卡的结算币种，请重新选择币种账户"),
			money(b.Amount, "账单金额", true),
			day(b.Statement, "账单日", false),
			day(b.Due, "还款日", false),
			rule(b.Due >= b.Statement, "还款日不能早于账单日"),
			day(b.PaidOn, "实际还款日期", true),
			rule(b.Paid || b.PaidOn == "", "实际还款日期只能填在已还清的账单上"),
		)); err != nil {
			if ok {
				return in(named("信用卡", card.Bank+" "+card.Name), err)
			}
			return err
		}
	}
	people := map[string]bool{}
	for i, p := range w.Split.People {
		if err := first(
			seen.fresh("person", p.ID),
			label("名字", p.Name, 60),
			pick(slices.Contains(colors, p.Color), "颜色"),
			rule(!slices.ContainsFunc(w.Split.People[:i], func(o Person) bool { return o.Name == p.Name }), "名字和另一位成员重复，请换一个"),
		); err != nil {
			return in(named("分账成员", p.Name), err)
		}
		people[p.ID] = true
	}
	for _, s := range w.Split.Settlements {
		if err := first(
			seen.fresh("settlement", s.ID),
			rule(people[s.PersonID], "「谁还的钱」选的人已不在分账成员中，请重新选择"),
			day(s.Date, "日期", false),
			pick(UnitOK(s.Currency), "币种"),
			money(s.Amount, "还款金额", true),
			text("备注", s.Note, 280),
		); err != nil {
			return entry("还款记录", s.Date, err)
		}
	}
	spent := map[string]bool{}
	for _, e := range w.Expenses {
		card, ok := cards[e.CardID]
		if err := first(
			seen.fresh("expense", e.ID),
			rule(ok, "付款卡片不存在，请重新选择付款卡片"),
			rule(!ok || slices.Contains(card.Currencies, e.To), "入账账户 "+e.To+" 不是付款卡片的结算币种，请重新选择入账账户"),
			e.check(),
			shares(e, people),
		); err != nil {
			return in(named("消费", e.Name)+"（"+e.Date+"）", err)
		}
		spent[e.ID] = true
	}
	paid := map[string]bool{} // an expense pays for at most one SIM log entry
	for _, s := range w.Sims {
		item := named("手机卡", s.Carrier+" "+s.Name)
		if err := first(seen.fresh("sim", s.ID), s.check(cards)); err != nil {
			return in(item, err)
		}
		for _, l := range s.Logs {
			if err := first(
				seen.fresh("simlog", l.ID),
				l.check(spent),
				rule(l.ExpenseID == "" || !paid[l.ExpenseID], "付款的信用卡消费已关联到另一条记录，一笔消费只能对应一条"),
			); err != nil {
				return in(item, entry(logKinds[l.Kind]+"记录", l.Date, err))
			}
			if l.ExpenseID != "" {
				paid[l.ExpenseID] = true
			}
		}
	}
	for _, p := range w.Perks {
		if err := first(seen.fresh("perk", p.ID), p.check(cards)); err != nil {
			return in(named("权益", p.Name), err)
		}
	}
	for _, t := range w.Templates {
		if err := first(seen.fresh("template", t.Key), t.check()); err != nil {
			return in(named("模板", t.Bank+" "+t.Name), err)
		}
	}
	return nil
}

// shares requires each share to name a known person once, and the shares to fit within the billed amount.
func shares(e Expense, people map[string]bool) error {
	if len(e.Shares) > 20 {
		return errors.New("一笔消费最多分给 20 人")
	}
	total := int64(0)
	for i, s := range e.Shares {
		if err := first(
			rule(people[s.PersonID], "「分账」选的人已不在分账成员中，请重新选择"),
			rule(s.Amount > 0, "每人分摊的金额要大于 0"),
			rule(!slices.ContainsFunc(e.Shares[:i], func(o Share) bool { return o.PersonID == s.PersonID }), "同一位成员被分账了两次，请合并成一笔"),
		); err != nil {
			return err
		}
		total += s.Amount
	}
	return rule(total <= e.Settled, "分给别人的金额合计超过了入账金额，请调低分账金额")
}
