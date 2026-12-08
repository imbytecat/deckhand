package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
)

// The v1 API edits one account's wallet on the server, authenticated by an API key.
// Writes go through the same full-wallet validation as the web client.

type statusError struct {
	status  int
	message string
}

func (e statusError) Error() string { return e.message }

var errConflict = statusError{409, "卡包正在被其他请求修改，请稍后重试"}

// loadWallet reads the stored wallet; anything that is not schema 2 counts as empty.
func (s server) loadWallet(userID int64) (Wallet, int64, error) {
	var raw string
	var version int64
	if err := s.db.QueryRow("SELECT version,data FROM wallets WHERE user_id=?", userID).Scan(&version, &raw); err != nil {
		return Wallet{}, 0, err
	}
	var w Wallet
	if json.Unmarshal([]byte(raw), &w) != nil || w.Schema != walletSchema {
		w = emptyWallet()
	}
	return w, version, nil
}

// updateWallet applies change to the latest wallet and saves it, replaying the change
// when another writer (the web client or another call) saved first.
func (s server) updateWallet(userID int64, change func(*Wallet) error) error {
	for range 5 {
		w, version, err := s.loadWallet(userID)
		if err != nil {
			return err
		}
		if err = change(&w); err != nil {
			return err
		}
		if !w.valid() {
			return statusError{400, "数据未通过校验"}
		}
		data, _ := json.Marshal(w)
		res, err := s.db.Exec("UPDATE wallets SET data=?,version=version+1 WHERE user_id=? AND version=?", string(data), userID, version)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return nil
		}
	}
	return errConflict
}

// newID matches the ids the web client generates (24 hex characters).
func newID() string {
	var b [12]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func replyError(w http.ResponseWriter, err error) {
	if se, ok := errors.AsType[statusError](err); ok {
		fail(w, se.status, se.message)
		return
	}
	internal(w, err)
}

// keyed wraps a v1 handler with bearer-token authentication.
func (s server) keyed(next func(http.ResponseWriter, *http.Request, account)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if a, ok := s.keyAccount(w, bearer(r)); ok {
			next(w, r, a)
		}
	}
}

type cardSummary struct {
	ID         string   `json:"id"`
	Bank       string   `json:"bank"`
	Name       string   `json:"name"`
	Network    string   `json:"network"`
	Last4      string   `json:"last4"`
	Currencies []string `json:"currencies"`
}

func (s server) apiCards(w http.ResponseWriter, _ *http.Request, a account) {
	wallet, _, err := s.loadWallet(a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	cards := make([]cardSummary, 0, len(wallet.Cards))
	for _, c := range wallet.Cards {
		cards = append(cards, cardSummary{c.ID, c.Bank, c.Name, c.Network, c.Last4, c.Currencies})
	}
	reply(w, 200, cards)
}

func (s server) apiExpenses(w http.ResponseWriter, r *http.Request, a account) {
	wallet, _, err := s.loadWallet(a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	q := r.URL.Query()
	from, to, card := q.Get("from"), q.Get("to"), q.Get("card")
	out := []Expense{}
	for _, e := range wallet.Expenses {
		if (from == "" || e.Date >= from) && (to == "" || e.Date <= to) && (card == "" || e.CardID == card) {
			out = append(out, e)
		}
	}
	slices.SortStableFunc(out, func(x, y Expense) int { return strings.Compare(y.Date, x.Date) })
	reply(w, 200, out)
}

// amountText accepts a JSON number or string and keeps its exact decimal text.
type amountText string

func (t *amountText) UnmarshalJSON(b []byte) error {
	text := string(b)
	if strings.HasPrefix(text, `"`) {
		if err := json.Unmarshal(b, &text); err != nil {
			return err
		}
	}
	*t = amountText(strings.TrimSpace(text))
	return nil
}

type expenseInput struct {
	Card     string     `json:"card"`
	Amount   amountText `json:"amount"`
	Currency string     `json:"currency"`
	Account  string     `json:"account"`
	Settled  amountText `json:"settled"`
	Name     string     `json:"name"`
	Date     string     `json:"date"`
	Ref      string     `json:"ref"`
	Person   string     `json:"person"`
}

// expenseDate accepts YYYY-MM-DD or an RFC 3339 timestamp, keeping the sender's own calendar day.
func expenseDate(text string) (string, bool) {
	switch {
	case text == "":
		return time.Now().Format(time.DateOnly), true
	case dateOK(text):
		return text, true
	}
	t, err := time.Parse(time.RFC3339, text)
	return t.Format(time.DateOnly), err == nil
}

func findCard(cards []Card, key string) (Card, error) {
	key = strings.TrimSpace(key)
	if i := slices.IndexFunc(cards, func(c Card) bool { return c.ID == key }); i >= 0 {
		return cards[i], nil
	}
	var hits []Card
	for _, c := range cards {
		if key != "" && c.Last4 == key {
			hits = append(hits, c)
		}
	}
	switch len(hits) {
	case 1:
		return hits[0], nil
	case 0:
		return Card{}, statusError{404, "找不到卡片：" + key + "（填卡片 ID 或卡号后四位）"}
	default:
		return Card{}, statusError{409, "尾号 " + key + " 对应多张卡，请改用卡片 ID"}
	}
}

func (s server) apiCreateExpense(w http.ResponseWriter, r *http.Request, a account) {
	var in expenseInput
	if !readBody(w, r, &in) {
		return
	}
	name := strings.TrimSpace(in.Name)
	date, ok := expenseDate(strings.TrimSpace(in.Date))
	if name == "" || len(name) > 240 || !ok || len(in.Ref) > 128 {
		fail(w, 400, "请提供消费说明 name，日期 date 须为 YYYY-MM-DD 或 RFC 3339，ref 不超过 128 字节")
		return
	}
	var saved Expense
	created := true
	err := s.updateWallet(a.ID, func(wallet *Wallet) error {
		if in.Ref != "" {
			if i := slices.IndexFunc(wallet.Expenses, func(e Expense) bool { return e.Ref == in.Ref }); i >= 0 {
				saved, created = wallet.Expenses[i], false
				return nil
			}
		}
		card, err := findCard(wallet.Cards, in.Card)
		if err != nil {
			return err
		}
		e, err := s.buildExpense(r, card, in, name, date)
		if err != nil {
			return err
		}
		if person := strings.TrimSpace(in.Person); person != "" {
			i := slices.IndexFunc(wallet.Split.People, func(p Person) bool { return p.ID == person || p.Name == person })
			if i < 0 {
				return statusError{404, "找不到分账成员：" + person}
			}
			e.Shares = []Share{{PersonID: wallet.Split.People[i].ID, Amount: e.Settled}}
		}
		wallet.Expenses = append(wallet.Expenses, e)
		saved, created = e, true
		return nil
	})
	if err != nil {
		replyError(w, err)
		return
	}
	status := 201
	if !created {
		status = 200
	}
	reply(w, status, map[string]any{"expense": saved, "created": created})
}

// buildExpense prices one expense: same currency, a billed amount the caller supplies, or the day's reference rate.
func (s server) buildExpense(r *http.Request, card Card, in expenseInput, name, date string) (Expense, error) {
	from := strings.ToUpper(strings.TrimSpace(in.Currency))
	if from == "" {
		from = card.Currencies[0]
	}
	to := strings.ToUpper(strings.TrimSpace(in.Account))
	if to == "" {
		to = card.Currencies[0]
		if slices.Contains(card.Currencies, from) {
			to = from
		}
	}
	if !unitOK(from) || !slices.Contains(card.Currencies, to) {
		return Expense{}, statusError{400, "币种无效，入账账户 account 须是这张卡的结算币种：" + strings.Join(card.Currencies, "、")}
	}
	original, ok := parseMinor(string(in.Amount), from)
	if !ok || original == 0 {
		return Expense{}, statusError{400, "金额 amount 无效"}
	}
	e := Expense{ID: newID(), CardID: card.ID, Name: name, Date: date, From: from, To: to, Original: original, Settled: original, Rate: "1", RateDate: date, Source: "same", Ref: in.Ref}
	if e.Ref == "" {
		e.Ref = "api-" + e.ID // every pushed expense carries a ref, so the app can tell it came from the API
	}
	switch {
	case from == to:
	case in.Settled != "":
		settled, ok := parseMinor(string(in.Settled), to)
		rate, found := rateFor(original, settled, from, to)
		if !ok || !found {
			return Expense{}, statusError{400, "入账金额 settled 无效"}
		}
		e.Settled, e.Rate, e.Source = settled, rate, "manual"
	default:
		quotes, err := s.rates(r.Context(), from, date)
		quote, found := quotes[to]
		if err != nil || !found {
			return Expense{}, statusError{422, "暂无 " + from + "/" + to + " 参考汇率，请提供实际入账金额 settled"}
		}
		e.Rate = decimalRate(quote.Rate)
		e.Settled, ok = convertMinor(original, from, to, e.Rate)
		if !ok {
			return Expense{}, statusError{422, "参考汇率无效，请提供实际入账金额 settled"}
		}
		e.RateDate, e.Source = quote.Date, "market"
	}
	return e, nil
}

func (s server) apiDeleteExpense(w http.ResponseWriter, r *http.Request, a account) {
	id := r.PathValue("id")
	err := s.updateWallet(a.ID, func(wallet *Wallet) error {
		i := slices.IndexFunc(wallet.Expenses, func(e Expense) bool { return e.ID == id })
		if i < 0 {
			return statusError{404, "找不到这笔消费"}
		}
		wallet.Expenses = slices.Delete(wallet.Expenses, i, i+1)
		for p := range wallet.Perks {
			wallet.Perks[p].Excluded = slices.DeleteFunc(wallet.Perks[p].Excluded, func(x string) bool { return x == id })
		}
		return nil
	})
	if err != nil {
		replyError(w, err)
		return
	}
	reply(w, 200, struct{}{})
}
