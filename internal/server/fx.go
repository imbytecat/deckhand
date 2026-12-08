package server

import (
	"context"
	"net/http"

	"deckhand/internal/fx"
	"deckhand/internal/wallet"
)

// rateBook answers reference-rate requests; the server stores them in the database.
type rateBook interface {
	For(ctx context.Context, base, date string) (map[string]fx.Quote, error)
}

// fx answers reference-rate requests. Today's quotes are stored in the database and refreshed when
// they are stale; dates that have passed are stored once. When the rates service is unreachable the
// stored quote is served, so expenses still convert.
func (s server) fx(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	base, date := q.Get("base"), q.Get("date")
	if !wallet.UnitOK(base) || !wallet.DateOK(date) {
		fail(w, 400, "汇率币种或日期无效")
		return
	}
	quotes, err := s.rates.For(r.Context(), base, date)
	if err != nil {
		fail(w, 502, "暂时无法获取参考汇率")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=600")
	reply(w, 200, quotes)
}

// fakeRates adapts a plain function to rateBook in tests.
type fakeRates func(ctx context.Context, base, date string) (map[string]fx.Quote, error)

func (f fakeRates) For(ctx context.Context, base, date string) (map[string]fx.Quote, error) {
	return f(ctx, base, date)
}
