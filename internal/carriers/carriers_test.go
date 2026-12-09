package carriers

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"deckhand/internal/store"
)

// Trimmed copies of catalogs from operator-icons.
var catalogs = map[string]string{
	"234": `mcc = "234"
country = "United Kingdom"
iso = "GB"

[[operators]]
mnc = "03"
operator = "Guernsey Airtel Ltd"
brand = "Airtel-Vodafone"
icon = "airtel"
icon_scope = "234"

[[operators]]
mnc = "10"
operator = "Telefónica Europe"
brand = "O2 (UK)"
icon = "o2"
icon_scope = "234"

[[operators.gids]]
gid1 = "0affffffffff544553434f202020202020202020"
gid2 = "ffffffffffff2020202020202020202020202020"
profile_provider_names = ["TESCO"]
profile_names = ["O2 - UK"]

[[operators.gids]]
gid1 = "508fffffffff4d564e4520202020202020202020"
gid2 = "ffffffffffff2020202020202020202020202020"
profile_provider_names = ["giffgaff"]
profile_names = ["giffgaff"]
icon = "giffgaff"
icon_scope = "234"
`,
	"454": `mcc = "454"
country = "Hong Kong"
iso = "HK"

[[operators]]
mnc = "00"
operator = "CSL Limited"
brand = "1O1O / One2Free / New World Mobility / SUNMobile"
icon = "csl"
icon_scope = "454"

[[operators.gids]]
gid1 = ""
gid2 = ""
profile_provider_names = ["eSIM", "Redtea Mobile"]
profile_names = ["Lucky2"]

[[operators.gids]]
gid1 = "01050000ffffffff"
gid2 = "ffffffffffffffff"
profile_provider_names = ["Club", "Club Sim"]
profile_names = ["Club"]
`,
	"310": `mcc = "310"
country = "United States of America"
iso = "US"

[[operators]]
mnc = "020"
operator = "Union Telephone Company"
brand = "Union Wireless"
icon = "union-wireless"
icon_scope = "310"

[[operators]]
mnc = "84"
brand = "telna Mobile"
icon = "telna-mobile"
icon_scope = "310"
`,
	"311": `mcc = "311"
country = "United States of America"
iso = "US"

[[operators]]
mnc = "230"
operator = "Cellular South"
brand = "C Spire"
icon = "c-spire"
icon_scope = "311"
`,
}

var pngBytes = append([]byte("\x89PNG\r\n\x1a\n"), "pixels"...)

type upstream struct {
	*httptest.Server
	mu   sync.Mutex
	hits map[string]int
	down atomic.Bool
}

func newUpstream(t *testing.T) *upstream {
	t.Helper()
	u := &upstream{hits: map[string]int{}}
	u.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u.mu.Lock()
		u.hits[r.URL.Path]++
		u.mu.Unlock()
		if u.down.Load() {
			http.Error(w, "down", http.StatusServiceUnavailable)
			return
		}
		switch {
		case strings.HasPrefix(r.URL.Path, "/catalog/"):
			mcc := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/catalog/"), ".toml")
			if body, ok := catalogs[mcc]; ok {
				fmt.Fprint(w, body)
				return
			}
			http.NotFound(w, r)
		case r.URL.Path == "/icons/234/giffgaff.png", strings.HasPrefix(r.URL.Path, "/icons/999/"):
			w.Write(pngBytes)
		case r.URL.Path == "/icons/234/o2.png":
			w.Write([]byte("<html>not a png</html>"))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(u.Close)
	return u
}

func openDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "deckhand.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func (u *upstream) total() int {
	u.mu.Lock()
	defer u.mu.Unlock()
	n := 0
	for _, c := range u.hits {
		n += c
	}
	return n
}

func TestSearchFindsGidIcon(t *testing.T) {
	d := New(newUpstream(t).URL, openDB(t))
	got, err := d.Search(context.Background(), "GB", "giffgaff")
	if err != nil || len(got) != 1 || got[0] != (Match{"234/giffgaff", "giffgaff"}) {
		t.Fatalf("giffgaff: %v %v", got, err)
	}
	// The gid's names point at the gid's own icon, not the operator's.
	got, _ = d.Search(context.Background(), "gb", "tesco")
	if len(got) != 1 || got[0] != (Match{"234/o2", "TESCO"}) {
		t.Fatalf("tesco: %v", got)
	}
	// Matching through the icon stem falls back to the first brand.
	got, _ = d.Search(context.Background(), "GB", "O2")
	if len(got) != 1 || got[0] != (Match{"234/o2", "O2 (UK)"}) {
		t.Fatalf("o2: %v", got)
	}
}

func TestSearchInheritedIcon(t *testing.T) {
	d := New(newUpstream(t).URL, openDB(t))
	got, err := d.Search(context.Background(), "HK", "Club SIM")
	if err != nil || len(got) != 1 || got[0] != (Match{"454/csl", "Club Sim"}) {
		t.Fatalf("Club SIM: %v %v", got, err)
	}
	got, _ = d.Search(context.Background(), "HK", "one2free")
	if len(got) != 1 || got[0].Icon != "454/csl" || got[0].Name != "One2Free" {
		t.Fatalf("brand segment: %v", got)
	}
}

func TestSearchMergesMCCsAndLists(t *testing.T) {
	d := New(newUpstream(t).URL, openDB(t))
	got, err := d.Search(context.Background(), "US", "")
	var icons []string
	for _, m := range got {
		icons = append(icons, m.Icon)
	}
	if err != nil || !slices.Equal(icons, []string{"311/c-spire", "310/telna-mobile", "310/union-wireless"}) {
		t.Fatalf("US listing: %v %v", got, err)
	}
	if got, _ = d.Search(context.Background(), "US", "spire"); len(got) != 1 || got[0].Icon != "311/c-spire" {
		t.Fatalf("US search across MCCs: %v", got)
	}
	if got, _ = d.Search(context.Background(), "HK", "  "); len(got) != 1 || got[0].Icon != "454/csl" {
		t.Fatalf("blank name lists the region: %v", got)
	}
}

func TestSearchEmptyResults(t *testing.T) {
	d := New(newUpstream(t).URL, openDB(t))
	for _, c := range [][2]string{{"ZZ", ""}, {"ZZ", "x"}, {"CA", ""}, {"GB", "nobody-at-all"}, {"GB", "!!"}} {
		got, err := d.Search(context.Background(), c[0], c[1])
		if err != nil || got == nil || len(got) != 0 {
			t.Fatalf("%v: %#v %v", c, got, err)
		}
	}
}

func TestCatalogCaching(t *testing.T) {
	u := newUpstream(t)
	db := openDB(t)
	d := New(u.URL, db)
	ctx := context.Background()
	if _, err := d.Search(ctx, "US", "union"); err != nil {
		t.Fatal(err)
	}
	first := u.total() // four catalogs, two of them missing
	if first != 4 {
		t.Fatalf("first search made %d requests", first)
	}
	// Another search, even by a later run, answers from the database, missing catalogs included.
	if _, err := New(u.URL, db).Search(ctx, "US", "spire"); err != nil || u.total() != first {
		t.Fatalf("second search hit upstream: %d requests, %v", u.total(), err)
	}

	// Stale copies keep working while upstream is down; the failure is not stored.
	u.down.Store(true)
	if _, err := db.Exec("UPDATE carrier_catalogs SET fetched=fetched-2*86400"); err != nil {
		t.Fatal(err)
	}
	if got, err := d.Search(ctx, "US", "union"); err != nil || len(got) != 1 {
		t.Fatalf("stale search: %v %v", got, err)
	}
	if got, err := d.Search(ctx, "GB", "giffgaff"); err == nil || got != nil {
		t.Fatalf("unsearched region with upstream down: %v %v", got, err)
	}
	u.down.Store(false)
	if got, err := d.Search(ctx, "GB", "giffgaff"); err != nil || len(got) != 1 {
		t.Fatalf("recovered search: %v %v", got, err)
	}
	// Once upstream answers again, stale copies are replaced.
	before := u.total()
	if _, err := d.Search(ctx, "US", "union"); err != nil || u.total() != before+4 {
		t.Fatalf("stale catalogs were not refreshed: %d requests, %v", u.total()-before, err)
	}
}

func TestIcon(t *testing.T) {
	u := newUpstream(t)
	d := New(u.URL, openDB(t))
	ctx := context.Background()
	png, err := d.Icon(ctx, "234/giffgaff")
	if err != nil || string(png) != string(pngBytes) {
		t.Fatalf("icon: %q %v", png, err)
	}
	before := u.total()
	for _, ref := range []string{"", "giffgaff", "../etc/passwd", "234/Giffgaff", "23/x", "worldwide/", "234/giffgaff/x", "234/" + strings.Repeat("a", 65)} {
		if _, err = d.Icon(ctx, ref); !errors.Is(err, ErrNotFound) {
			t.Errorf("%q: %v", ref, err)
		}
	}
	if u.total() != before {
		t.Fatal("a malformed reference reached upstream")
	}
	if _, err = d.Icon(ctx, "234/missing"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("upstream 404: %v", err)
	}
	if _, err = d.Icon(ctx, "234/o2"); err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("non-PNG body accepted: %v", err)
	}
	u.down.Store(true)
	if _, err = d.Icon(ctx, "999/other"); err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("upstream failure: %v", err)
	}
}
