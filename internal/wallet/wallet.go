package wallet

import (
	"bytes"
	"encoding/base64"
	"image/jpeg"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"golang.org/x/text/language"
)

// Schema 3 is the only wallet shape the server accepts; migrations upgrade stored wallets.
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
)

func DateOK(s string) bool {
	t, err := time.Parse(time.DateOnly, s)
	return err == nil && t.Year() > 1900
}
func optionalDate(s string) bool   { return s == "" || DateOK(s) }
func label(s string, max int) bool { return strings.TrimSpace(s) != "" && len(s) <= max }
func amount(n int64) bool          { return n >= 0 && n <= maxAmount }
func regionOK(s string) bool {
	r, err := language.ParseRegion(s)
	return len(s) == 2 && err == nil && r.String() == s && s != "ZZ"
}
func webURL(s string) bool {
	u, err := url.Parse(s)
	return len(s) <= 1200 && err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != "" && u.User == nil
}

// currenciesOK requires 1–12 distinct supported codes; the first is the card's primary account.
func currenciesOK(codes []string) bool {
	if len(codes) == 0 || len(codes) > 12 {
		return false
	}
	for i, c := range codes {
		if !UnitOK(c) || slices.Contains(codes[:i], c) {
			return false
		}
	}
	return true
}

// imageOK accepts the client's re-encoded JPEG thumbnails only.
func imageOK(image string) bool {
	if image == "" {
		return true
	}
	const prefix = "data:image/jpeg;base64,"
	if len(image) > 65536 || !strings.HasPrefix(image, prefix) {
		return false
	}
	raw, err := base64.StdEncoding.DecodeString(image[len(prefix):])
	if err != nil {
		return false
	}
	meta, err := jpeg.DecodeConfig(bytes.NewReader(raw))
	return err == nil && meta.Width > 0 && meta.Width <= 960 && meta.Height > 0 && meta.Height <= 960
}

func (c Card) valid() bool {
	if !keyPattern.MatchString(c.ID) || !label(c.Bank, 180) || !label(c.Name, 240) || !slices.Contains(networks, c.Network) || !regionOK(c.Region) || !currenciesOK(c.Currencies) {
		return false
	}
	if (c.Last4 != "" && !lastFour.MatchString(c.Last4)) || !slices.Contains(themes, c.Theme) || !imageOK(c.Image) {
		return false
	}
	dueMax := 31
	switch c.DueMode {
	case "day":
	case "after":
		dueMax = 60
	default:
		return false
	}
	if c.StatementDay < 0 || c.StatementDay > 31 || c.DueDay < 0 || c.DueDay > dueMax || (c.Fee != nil && !amount(*c.Fee)) || !optionalDate(c.Anniversary) {
		return false
	}
	if len(c.FeeNote) > 600 || len(c.Note) > 1200 || (c.Product != "" && !keyPattern.MatchString(c.Product)) || c.FeeLog == nil || len(c.FeeLog) > 100 {
		return false
	}
	for i, r := range c.FeeLog {
		if !DateOK(r.Date) || !slices.Contains(outcomes, r.Outcome) || !amount(r.Amount) || slices.ContainsFunc(c.FeeLog[:i], func(o FeeRecord) bool { return o.Date == r.Date }) {
			return false
		}
	}
	return true
}

func (w Wallet) Valid() bool {
	if w.Schema != Schema || !UnitOK(w.HomeCurrency) || len(w.Cards) > 300 || len(w.Sims) > 100 || len(w.Bills) > 5000 || len(w.Expenses) > 10000 || len(w.Perks) > 1000 || len(w.Templates) > 300 {
		return false
	}
	// Lists are always present, even when empty: the client reads them without checking.
	if w.Cards == nil || w.Sims == nil || w.Bills == nil || w.Expenses == nil || w.Perks == nil || w.Templates == nil || w.Split.People == nil || w.Split.Settlements == nil {
		return false
	}
	cards := map[string]Card{}
	for _, c := range w.Cards {
		if _, dup := cards[c.ID]; dup || !c.valid() {
			return false
		}
		cards[c.ID] = c
	}
	// IDs must be unique within each collection.
	type key struct{ kind, id string }
	ids := map[key]bool{}
	fresh := func(kind, id string) bool {
		k := key{kind, id}
		if !keyPattern.MatchString(id) || ids[k] {
			return false
		}
		ids[k] = true
		return true
	}
	for _, b := range w.Bills {
		card, ok := cards[b.CardID]
		if !fresh("bill", b.ID) || !ok || !slices.Contains(card.Currencies, b.Currency) || b.Amount <= 0 || !amount(b.Amount) || !DateOK(b.Statement) || !DateOK(b.Due) || b.Due < b.Statement || !optionalDate(b.PaidOn) || (!b.Paid && b.PaidOn != "") {
			return false
		}
	}
	people := map[string]bool{}
	if len(w.Split.People) > 20 || len(w.Split.Settlements) > 5000 {
		return false
	}
	for i, p := range w.Split.People {
		if !fresh("person", p.ID) || !label(p.Name, 60) || !slices.Contains(colors, p.Color) || slices.ContainsFunc(w.Split.People[:i], func(o Person) bool { return o.Name == p.Name }) {
			return false
		}
		people[p.ID] = true
	}
	for _, s := range w.Split.Settlements {
		if !fresh("settlement", s.ID) || !people[s.PersonID] || !DateOK(s.Date) || !UnitOK(s.Currency) || s.Amount <= 0 || !amount(s.Amount) || len(s.Note) > 280 {
			return false
		}
	}
	spent := map[string]bool{}
	for _, e := range w.Expenses {
		card, ok := cards[e.CardID]
		if !fresh("expense", e.ID) || !ok || !slices.Contains(card.Currencies, e.To) || !e.valid() || !sharesOK(e, people) {
			return false
		}
		spent[e.ID] = true
	}
	if !simsValid(w.Sims, cards, spent, fresh) {
		return false
	}
	for _, p := range w.Perks {
		if !fresh("perk", p.ID) || !p.valid(cards) {
			return false
		}
	}
	for _, t := range w.Templates {
		if !fresh("template", t.Key) || !t.valid() {
			return false
		}
	}
	return true
}

// sharesOK requires each share to name a known person once, and the shares to fit within the billed amount.
func sharesOK(e Expense, people map[string]bool) bool {
	if len(e.Shares) > 20 {
		return false
	}
	total := int64(0)
	for i, s := range e.Shares {
		if !people[s.PersonID] || s.Amount <= 0 || slices.ContainsFunc(e.Shares[:i], func(o Share) bool { return o.PersonID == s.PersonID }) {
			return false
		}
		total += s.Amount
	}
	return total <= e.Settled
}
