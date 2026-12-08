package server

import (
	"net/http"

	"deckhand/internal/wallet"
)

func (s server) fx(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	base, date := q.Get("base"), q.Get("date")
	if !wallet.UnitOK(base) || !wallet.DateOK(date) {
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
