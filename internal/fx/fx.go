// Package fx fetches reference exchange rates.
package fx

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"time"

	"deckhand/internal/wallet"
)

type Quote struct {
	Base  string  `json:"base"`
	Quote string  `json:"quote"`
	Date  string  `json:"date"`
	Rate  float64 `json:"rate"`
}

var errNoRates = errors.New("no reference rates")

// Fetch loads reference rates for one base currency and date from Frankfurter.
func Fetch(ctx context.Context, base, date string) (map[string]Quote, error) {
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
	var quotes []Quote
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&quotes) != nil {
		return nil, errNoRates
	}
	out := make(map[string]Quote)
	for _, quote := range quotes {
		if quote.Base == base && wallet.UnitOK(quote.Quote) && wallet.DateOK(quote.Date) && quote.Rate > 0 {
			out[quote.Quote] = quote
		}
	}
	return out, nil
}
