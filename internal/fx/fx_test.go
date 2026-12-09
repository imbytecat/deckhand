package fx

import (
	"context"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"deckhand/internal/store"
)

var day = time.Date(2026, 12, 8, 10, 0, 0, 0, time.UTC)

func open(t *testing.T) (*Rates, *atomic.Int64, *atomic.Bool) {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "rates.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	var hits atomic.Int64
	var down atomic.Bool
	r := New(db)
	r.now = func() time.Time { return day }
	r.fetch = func(_ context.Context, base, date string) (map[string]Quote, error) {
		if down.Load() {
			return nil, ErrUnavailable
		}
		hits.Add(1)
		return map[string]Quote{"USD": {Base: base, Quote: "USD", Date: date, Rate: 0.14}}, nil
	}
	return r, &hits, &down
}

func TestTodayIsFetchedOnceThenStored(t *testing.T) {
	r, hits, _ := open(t)
	ctx := context.Background()
	quotes, err := r.For(ctx, "CNY", "2026-12-08")
	if err != nil || quotes["USD"].Rate != 0.14 {
		t.Fatalf("first: %+v %v", quotes, err)
	}
	// Another request, even from another process, answers from the database.
	other := New(r.db)
	other.now, other.fetch = r.now, r.fetch
	quotes, err = other.For(ctx, "CNY", "2026-12-08")
	if err != nil || quotes["USD"].Rate != 0.14 || hits.Load() != 1 {
		t.Fatalf("second: %+v %v, %d requests", quotes, err, hits.Load())
	}
	// After the refresh window, today's quote is fetched again and replaces the stored one.
	r.now = func() time.Time { return day.Add(RefreshAfter + time.Minute) }
	if _, err = r.For(ctx, "CNY", "2026-12-08"); err != nil || hits.Load() != 2 {
		t.Fatalf("refresh: %v, %d requests", err, hits.Load())
	}
}

func TestPastDatesAreStoredForGood(t *testing.T) {
	r, hits, down := open(t)
	ctx := context.Background()
	if _, err := r.For(ctx, "CNY", "2026-12-01"); err != nil {
		t.Fatal(err)
	}
	down.Store(true)
	if _, err := r.For(ctx, "CNY", "2026-12-01"); err != nil || hits.Load() != 1 {
		t.Fatalf("stored past date: %v, %d requests", err, hits.Load())
	}
	// A date never fetched before needs the service, and fails when it is down.
	if _, err := r.For(ctx, "CNY", "2026-11-01"); err != ErrUnavailable {
		t.Fatalf("uncached past date while down: %v", err)
	}
}

func TestServiceFailureFallsBackToStoredRates(t *testing.T) {
	r, _, down := open(t)
	ctx := context.Background()
	if _, err := r.For(ctx, "CNY", "2026-12-08"); err != nil {
		t.Fatal(err)
	}
	down.Store(true)
	r.now = func() time.Time { return day.Add(RefreshAfter + time.Minute) }
	if quotes, err := r.For(ctx, "CNY", "2026-12-08"); err != nil || quotes["USD"].Rate != 0.14 {
		t.Fatalf("fallback: %+v %v", quotes, err)
	}
	// Nothing stored and no service means no rates, which the client reports as unavailable.
	if _, err := r.For(ctx, "EUR", "2026-12-08"); err != ErrUnavailable {
		t.Fatalf("no rates: %v", err)
	}
}

func TestRunOnceRefreshesStaleBases(t *testing.T) {
	r, hits, _ := open(t)
	ctx := context.Background()
	if _, err := r.For(ctx, "CNY", "2026-12-08"); err != nil {
		t.Fatal(err)
	}
	if n := r.RunOnce(ctx); n != 0 || hits.Load() != 1 {
		t.Fatalf("fresh base refreshed: %d, %d requests", n, hits.Load())
	}
	r.now = func() time.Time { return day.Add(RefreshAfter + time.Minute) }
	if n := r.RunOnce(ctx); n != 1 || hits.Load() != 2 {
		t.Fatalf("stale base: %d, %d requests", n, hits.Load())
	}
}

func TestWatchRefreshesInTheBackground(t *testing.T) {
	r, hits, _ := open(t)
	ctx := context.Background()
	if _, err := r.For(ctx, "CNY", "2026-12-08"); err != nil {
		t.Fatal(err)
	}
	r.now = func() time.Time { return day.Add(RefreshAfter + time.Minute) }
	stopped, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan struct{})
	go func() { r.Watch(stopped, time.Millisecond); close(done) }()
	deadline := time.After(2 * time.Second)
	for hits.Load() < 2 {
		select {
		case <-deadline:
			t.Fatal("rates were not refreshed in the background")
		case <-time.After(5 * time.Millisecond):
		}
	}
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("watch did not stop")
	}
	if quotes, err := r.stored(ctx, "CNY", "2026-12-08"); err != nil || quotes["USD"].Rate != 0.14 {
		t.Fatalf("stored after watch: %+v %v", quotes, err)
	}
}
