package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"deckhand/web"
)

// currencyDigits is shared with the web client through web/src/data/currencies.json.
var currencyDigits = web.Currencies()

func unitOK(code string) bool {
	_, ok := currencyDigits[code]
	return ok
}
func minorScale(code string) int64 {
	scale := int64(1)
	for range currencyDigits[code] {
		scale *= 10
	}
	return scale
}

var (
	ratePattern   = regexp.MustCompile(`^(0|[1-9][0-9]{0,9})(\.[0-9]{1,12})?$`)
	amountPattern = regexp.MustCompile(`^([0-9]{1,12})(?:\.([0-9]+))?$`)
)

type Expense struct {
	ID       string `json:"id"`
	CardID   string `json:"cardId"`
	Name     string `json:"name"`
	Date     string `json:"date"`
	From     string `json:"from"`
	To       string `json:"to"`
	Original int64  `json:"original"`
	Settled  int64  `json:"settled"`
	Rate     string `json:"rate"`
	RateDate string `json:"rateDate"`
	Source   string `json:"source"`
	// Ref marks expenses pushed through the API: the caller's id (repeats are ignored) or "api-<id>".
	Ref string `json:"ref,omitempty"`
	// Shares assigns parts of the billed amount to people in the split ledger.
	Shares []Share `json:"shares,omitempty"`
}

func (e Expense) valid() bool {
	if !label(e.Name, 240) || !dateOK(e.Date) || !dateOK(e.RateDate) || !unitOK(e.From) || !unitOK(e.To) || !amount(e.Original) || e.Original == 0 || !amount(e.Settled) || len(e.Ref) > 128 {
		return false
	}
	if e.Source != "manual" && e.Source != "market" && e.Source != "same" || (e.Source == "same") != (e.From == e.To) || (e.From == e.To && e.Rate != "1") {
		return false
	}
	settled, ok := convertMinor(e.Original, e.From, e.To, e.Rate)
	return ok && settled == e.Settled
}

// convertMinor converts minor units with half-up rounding, exactly like the web client.
func convertMinor(minor int64, from, to, rate string) (int64, bool) {
	r, ok := new(big.Rat).SetString(rate)
	if !ratePattern.MatchString(rate) || !ok || r.Sign() <= 0 || minor < 0 {
		return 0, false
	}
	r.Mul(r, big.NewRat(minor*minorScale(to), minorScale(from)))
	r.Add(r, big.NewRat(1, 2))
	rounded := new(big.Int).Quo(r.Num(), r.Denom())
	return rounded.Int64(), rounded.IsInt64()
}

// rateFor finds a rate with at most 12 decimals that reproduces `settled` exactly.
func rateFor(original, settled int64, from, to string) (string, bool) {
	if original <= 0 || settled <= 0 {
		return "", false
	}
	num := new(big.Int).Mul(big.NewInt(settled*minorScale(from)), big.NewInt(1_000_000_000_000))
	den := big.NewInt(original * minorScale(to))
	base := new(big.Int).Quo(new(big.Int).Add(new(big.Int).Lsh(num, 1), den), new(big.Int).Lsh(den, 1))
	for _, delta := range []int64{0, 1, -1, 2, -2} {
		units := new(big.Int).Add(base, big.NewInt(delta))
		if units.Sign() <= 0 {
			continue
		}
		text := units.String()
		if len(text) < 13 {
			text = strings.Repeat("0", 13-len(text)) + text
		}
		whole := strings.TrimLeft(text[:len(text)-12], "0")
		if whole == "" {
			whole = "0"
		}
		rate := strings.TrimRight(strings.TrimRight(whole+"."+text[len(text)-12:], "0"), ".")
		if got, ok := convertMinor(original, from, to, rate); ok && got == settled {
			return rate, true
		}
	}
	return "", false
}

// decimalRate formats a float quote the way the server stores rates (≤ 12 decimals).
func decimalRate(rate float64) string {
	return strings.TrimRight(strings.TrimRight(strconv.FormatFloat(rate, 'f', 12, 64), "0"), ".")
}

// parseMinor reads a decimal amount such as "1,234.5" into minor units of the currency.
func parseMinor(text, code string) (int64, bool) {
	m := amountPattern.FindStringSubmatch(strings.ReplaceAll(strings.TrimSpace(text), ",", ""))
	digits := currencyDigits[code]
	if m == nil || len(m[2]) > digits {
		return 0, false
	}
	whole, _ := strconv.ParseInt(m[1], 10, 64)
	frac := m[2] + strings.Repeat("0", digits-len(m[2]))
	fraction := int64(0)
	if frac != "" {
		fraction, _ = strconv.ParseInt(frac, 10, 64)
	}
	minor := whole*minorScale(code) + fraction
	return minor, amount(minor)
}

type fxQuote struct {
	Base  string  `json:"base"`
	Quote string  `json:"quote"`
	Date  string  `json:"date"`
	Rate  float64 `json:"rate"`
}

var errNoRates = errors.New("no reference rates")

// fetchRates loads reference rates for one base currency and date from Frankfurter.
func fetchRates(ctx context.Context, base, date string) (map[string]fxQuote, error) {
	params := url.Values{"base": {base}, "date": {date}}
	req, err := http.NewRequestWithContext(ctx, "GET", "https://api.frankfurter.dev/v2/rates?"+params.Encode(), nil)
	if err != nil {
		return nil, err
	}
	client := http.Client{Timeout: 8 * time.Second}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var quotes []fxQuote
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&quotes) != nil {
		return nil, errNoRates
	}
	out := make(map[string]fxQuote)
	for _, quote := range quotes {
		if quote.Base == base && unitOK(quote.Quote) && dateOK(quote.Date) && quote.Rate > 0 {
			out[quote.Quote] = quote
		}
	}
	return out, nil
}

func (s server) fx(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	base, date := q.Get("base"), q.Get("date")
	if !unitOK(base) || !dateOK(date) {
		fail(w, 400, "汇率币种或日期无效")
		return
	}
	quotes, err := s.rates(r.Context(), base, date)
	if err != nil {
		fail(w, 502, "暂时无法获取参考汇率")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	reply(w, 200, quotes)
}
