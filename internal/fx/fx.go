// Package fx fetches reference exchange rates and keeps them in the database.
//
// Reference rates move as the day goes on, so every quote that is fetched is stored: the next
// request for the same base and date answers from the database, and when the rate service cannot be
// reached the stored quote is used instead of failing. Today's quotes are refreshed when they are
// stale, in the background, so the app does not depend on someone opening it. Dates that have
// passed are stored once and never fetched again.
package fx

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"deckhand/internal/wallet"
)

// Quote is one reference rate: how many units of Quote one unit of Base was worth on Date.
type Quote struct {
	Base  string  `json:"base"`
	Quote string  `json:"quote"`
	Date  string  `json:"date"`
	Rate  float64 `json:"rate"`
}

// ErrUnavailable means there is neither a fresh quote nor a stored one.
var ErrUnavailable = errors.New("no reference rates")

// RefreshAfter is how long today's stored quotes stay current before the next request refreshes them.
const RefreshAfter = 6 * time.Hour

// service is the rates API.
const service = "https://api.frankfurter.dev/v2/rates"

// fetch returns the quotes of a base for a date, as the rates service publishes them.
func fetch(ctx context.Context, base, date string) (map[string]Quote, error) {
	params := url.Values{"base": {base}, "date": {date}}
	req, err := http.NewRequestWithContext(ctx, "GET", service+"?"+params.Encode(), nil)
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
		return nil, ErrUnavailable
	}
	out := make(map[string]Quote)
	for _, quote := range quotes {
		if quote.Base == base && wallet.UnitOK(quote.Quote) && wallet.DateOK(quote.Date) && quote.Rate > 0 {
			out[quote.Quote] = quote
		}
	}
	if len(out) == 0 {
		return nil, ErrUnavailable
	}
	return out, nil
}

// Rates answers rate requests from the database, asking the rates service only for what is missing
// or stale. A service failure falls back to what is stored.
type Rates struct {
	db *sql.DB
	// now and fetch are the clock and the rates service; tests replace both.
	now   func() time.Time
	fetch func(ctx context.Context, base, date string) (map[string]Quote, error)
}

// New returns a store backed by db.
func New(db *sql.DB) *Rates { return &Rates{db: db, now: time.Now, fetch: fetch} }

// stored returns the stored quotes of a base and date.
func (r *Rates) stored(ctx context.Context, base, date string) (map[string]Quote, error) {
	rows, err := r.db.QueryContext(ctx, "SELECT quote, quoted, rate FROM fx_rates WHERE base=? AND date=?", base, date)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]Quote{}
	for rows.Next() {
		var q Quote
		if err = rows.Scan(&q.Quote, &q.Date, &q.Rate); err != nil {
			return nil, err
		}
		q.Base = base
		out[q.Quote] = q
	}
	return out, rows.Err()
}

// save records the quotes of a base as the answer for date, replacing an earlier answer.
func (r *Rates) save(ctx context.Context, base, date string, quotes map[string]Quote) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "DELETE FROM fx_rates WHERE base=? AND date=?", base, date); err != nil {
		return err
	}
	for _, q := range quotes {
		if _, err = tx.ExecContext(ctx,
			"INSERT INTO fx_rates(base, date, quote, rate, quoted, fetched) VALUES(?, ?, ?, ?, ?, ?)",
			base, date, q.Quote, q.Rate, q.Date, r.now().Unix()); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// asked reports when the answer for a base and date was last fetched.
func (r *Rates) asked(ctx context.Context, base, date string) (time.Time, error) {
	var at int64
	err := r.db.QueryRowContext(ctx, "SELECT COALESCE(MAX(fetched), 0) FROM fx_rates WHERE base=? AND date=?", base, date).Scan(&at)
	return time.Unix(at, 0), err
}

// bases lists the base currencies quotes have been asked for.
func (r *Rates) bases(ctx context.Context) ([]string, error) {
	rows, err := r.db.QueryContext(ctx, "SELECT DISTINCT base FROM fx_rates")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var base string
		if err = rows.Scan(&base); err == nil {
			out = append(out, base)
		}
	}
	return out, rows.Err()
}

// For answers one request for the rates of a base on a date. A date that has passed is fetched once
// and then read from the database; today's quote is refreshed when it is older than RefreshAfter.
// When the rates service is unreachable, the stored quote is returned instead of an error.
func (r *Rates) For(ctx context.Context, base, date string) (map[string]Quote, error) {
	today := r.now().Format(time.DateOnly)
	// A date that has not arrived yet has no quote; ask for the latest the service has.
	asked := date
	if asked > today {
		asked = today
	}
	stored, err := r.stored(ctx, base, asked)
	if err != nil {
		return nil, err
	}
	current := false
	if at, err := r.asked(ctx, base, asked); err == nil && !at.IsZero() {
		current = asked < today || r.now().Sub(at) < RefreshAfter
	}
	if len(stored) > 0 && current {
		return stored, nil
	}
	quotes, err := r.fetch(ctx, base, asked)
	if err == nil {
		err = r.save(ctx, base, asked, quotes)
	}
	if err != nil {
		if len(stored) > 0 {
			return stored, nil
		}
		return nil, ErrUnavailable
	}
	return quotes, nil
}

// RunOnce refreshes the base currencies quoted today whose rates have gone stale, so an installation
// that nobody opens still has current rates. It reports how many bases were refreshed.
func (r *Rates) RunOnce(ctx context.Context) int {
	bases, err := r.bases(ctx)
	if err != nil {
		slog.Error("refresh rates", "err", err)
		return 0
	}
	today := r.now().Format(time.DateOnly)
	refreshed := 0
	for _, base := range bases {
		if at, err := r.asked(ctx, base, today); err == nil && !at.IsZero() && r.now().Sub(at) < RefreshAfter {
			continue
		}
		quotes, err := r.fetch(ctx, base, today)
		if err == nil {
			err = r.save(ctx, base, today, quotes)
		}
		if err != nil {
			slog.Warn("refresh rates for "+base, "err", err)
			continue
		}
		refreshed++
	}
	return refreshed
}

// Watch refreshes rates once at startup and then at every interval until ctx is done.
func (r *Rates) Watch(ctx context.Context, every time.Duration) {
	ticker := time.NewTicker(every)
	defer ticker.Stop()
	for {
		if n := r.RunOnce(ctx); n > 0 {
			slog.Info("reference rates refreshed", "bases", n)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
