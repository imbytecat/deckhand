package server

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"deckhand/internal/wallet"
)

// The v1 API edits one account's wallet on the server, authenticated by an API key.
// Writes go through the same full-wallet validation as the web client.

type statusError struct {
	status  int
	message string
}

func (e statusError) Error() string { return e.message }

var errConflict = statusError{409, "数据正在被其他请求修改，请稍后重试"}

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
	doc, _, err := s.loadWallet(a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	cards := make([]cardSummary, 0, len(doc.Cards))
	for _, c := range doc.Cards {
		cards = append(cards, cardSummary{c.ID, c.Bank, c.Name, c.Network, c.Last4, c.Currencies})
	}
	reply(w, 200, cards)
}

func (s server) apiExpenses(w http.ResponseWriter, r *http.Request, a account) {
	doc, _, err := s.loadWallet(a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	q := r.URL.Query()
	from, to, card := q.Get("from"), q.Get("to"), q.Get("card")
	out := []wallet.Expense{}
	for _, e := range doc.Expenses {
		if (from == "" || e.Date >= from) && (to == "" || e.Date <= to) && (card == "" || e.CardID == card) {
			out = append(out, e)
		}
	}
	slices.SortStableFunc(out, func(x, y wallet.Expense) int { return strings.Compare(y.Date, x.Date) })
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
	case wallet.DateOK(text):
		return text, true
	}
	t, err := time.Parse(time.RFC3339, text)
	return t.Format(time.DateOnly), err == nil
}

func findCard(cards []wallet.Card, key string) (wallet.Card, error) {
	key = strings.TrimSpace(key)
	if i := slices.IndexFunc(cards, func(c wallet.Card) bool { return c.ID == key }); i >= 0 {
		return cards[i], nil
	}
	var hits []wallet.Card
	for _, c := range cards {
		if key != "" && c.Last4 == key {
			hits = append(hits, c)
		}
	}
	switch len(hits) {
	case 1:
		return hits[0], nil
	case 0:
		return wallet.Card{}, statusError{404, "找不到 card 对应的卡片：" + key + "（填 GET /api/v1/cards 返回的 id，或卡号后四位）"}
	default:
		return wallet.Card{}, statusError{409, "卡号后四位 " + key + " 对应多张卡，card 请改填 GET /api/v1/cards 返回的 id"}
	}
}

func (s server) apiCreateExpense(w http.ResponseWriter, r *http.Request, a account) {
	var in expenseInput
	if !readBody(w, r, &in) {
		return
	}
	name := strings.TrimSpace(in.Name)
	date, ok := expenseDate(strings.TrimSpace(in.Date))
	switch {
	case name == "" || utf8.RuneCountInString(name) > 240:
		fail(w, 400, "name 不能为空，最多 240 个字")
		return
	case !ok:
		fail(w, 400, "date 要写成 YYYY-MM-DD（如 2026-07-01）或带时区的 RFC 3339 时间（如 2026-07-01T12:30:00+08:00）")
		return
	case len(in.Ref) > 128:
		fail(w, 400, "ref 最多 128 个字符")
		return
	}
	var saved wallet.Expense
	created := true
	err := s.updateWallet(a.ID, func(doc *wallet.Wallet) error {
		if in.Ref != "" {
			if i := slices.IndexFunc(doc.Expenses, func(e wallet.Expense) bool { return e.Ref == in.Ref }); i >= 0 {
				saved, created = doc.Expenses[i], false
				return nil
			}
		}
		card, err := findCard(doc.Cards, in.Card)
		if err != nil {
			return err
		}
		e, err := s.buildExpense(r, card, in, name, date)
		if err != nil {
			return err
		}
		if person := strings.TrimSpace(in.Person); person != "" {
			i := slices.IndexFunc(doc.Split.People, func(p wallet.Person) bool { return p.ID == person || p.Name == person })
			if i < 0 {
				return statusError{404, "找不到 person 对应的分账成员：" + person + "（填成员的名字）"}
			}
			e.Shares = []wallet.Share{{PersonID: doc.Split.People[i].ID, Amount: e.Settled}}
		}
		doc.Expenses = append(doc.Expenses, e)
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
func (s server) buildExpense(r *http.Request, card wallet.Card, in expenseInput, name, date string) (wallet.Expense, error) {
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
	if !wallet.UnitOK(from) || !slices.Contains(card.Currencies, to) {
		return wallet.Expense{}, statusError{400, "currency 或 account 无效：currency 要是 3 位币种代码（如 USD），account 须是这张卡的结算币种（" + strings.Join(card.Currencies, "、") + "）"}
	}
	original, ok := wallet.ParseMinor(string(in.Amount), from)
	if !ok || original == 0 {
		return wallet.Expense{}, statusError{400, "amount 无效：要填大于 0 的数字，小数位不超过该币种的位数，例如 12.50"}
	}
	e := wallet.Expense{ID: newID(), CardID: card.ID, Name: name, Date: date, From: from, To: to, Original: original, Settled: original, Rate: "1", RateDate: date, Source: "same", Ref: in.Ref}
	if e.Ref == "" {
		e.Ref = "api-" + e.ID // every pushed expense carries a ref, so the app can tell it came from the API
	}
	switch {
	case from == to:
	case in.Settled != "":
		settled, ok := wallet.ParseMinor(string(in.Settled), to)
		rate, found := wallet.RateFor(original, settled, from, to)
		if !ok || !found {
			return wallet.Expense{}, statusError{400, "settled 无效：要填账单上的入账金额（大于 0 的数字，小数位不超过入账币种的位数），例如 12.50"}
		}
		e.Settled, e.Rate, e.Source = settled, rate, "manual"
	default:
		quotes, err := s.rates.For(r.Context(), from, date)
		quote, found := quotes[to]
		if err != nil || !found {
			return wallet.Expense{}, statusError{422, "暂无 " + from + "/" + to + " 参考汇率，请在 settled 里填账单上的实际入账金额"}
		}
		e.Rate = wallet.DecimalRate(quote.Rate)
		e.Settled, ok = wallet.ConvertMinor(original, from, to, e.Rate)
		if !ok {
			return wallet.Expense{}, statusError{422, "参考汇率无效，请在 settled 里填账单上的实际入账金额"}
		}
		e.RateDate, e.Source = quote.Date, "market"
	}
	return e, nil
}

func (s server) apiDeleteExpense(w http.ResponseWriter, r *http.Request, a account) {
	id := r.PathValue("id")
	err := s.updateWallet(a.ID, func(doc *wallet.Wallet) error {
		if !doc.RemoveExpense(id) {
			return statusError{404, "找不到这笔消费，可能已被删除"}
		}
		return nil
	})
	if err != nil {
		replyError(w, err)
		return
	}
	reply(w, 200, struct{}{})
}
