package carriers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"deckhand/internal/cache"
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
		case strings.HasPrefix(r.URL.Path, "/icons/worldwide/many-"):
			w.Write(pngBytes)
		case strings.HasPrefix(r.URL.Path, "/icons/worldwide/big-"):
			w.Write(append(append([]byte{}, pngBytes...), make([]byte, 200<<10)...))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(u.Close)
	return u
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
	d := New(newUpstream(t).URL, nil)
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
	d := New(newUpstream(t).URL, nil)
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
	d := New(newUpstream(t).URL, nil)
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
	d := New(newUpstream(t).URL, nil)
	for _, c := range [][2]string{{"ZZ", ""}, {"ZZ", "x"}, {"CA", ""}, {"GB", "nobody-at-all"}, {"GB", "!!"}} {
		got, err := d.Search(context.Background(), c[0], c[1])
		if err != nil || got == nil || len(got) != 0 {
			t.Fatalf("%v: %#v %v", c, got, err)
		}
	}
}

func TestCatalogCaching(t *testing.T) {
	u := newUpstream(t)
	d := New(u.URL, nil)
	if _, err := d.Search(context.Background(), "US", "union"); err != nil {
		t.Fatal(err)
	}
	first := u.total() // four catalogs, two of them missing
	if first != 4 {
		t.Fatalf("first search made %d requests", first)
	}
	if _, err := d.Search(context.Background(), "US", "spire"); err != nil || u.total() != first {
		t.Fatalf("second search hit upstream: %d requests, %v", u.total(), err)
	}

	// Stale copies keep working while upstream is down; the failure is not cached.
	u.down.Store(true)
	d.mu.Lock()
	for mcc, e := range d.catalogs {
		e.fetched = time.Now().Add(-2 * catalogTTL)
		d.catalogs[mcc] = e
	}
	d.mu.Unlock()
	if got, err := d.Search(context.Background(), "US", "union"); err != nil || len(got) != 1 {
		t.Fatalf("stale search: %v %v", got, err)
	}
	if got, err := d.Search(context.Background(), "GB", "giffgaff"); err == nil || got != nil {
		t.Fatalf("uncached region with upstream down: %v %v", got, err)
	}
	u.down.Store(false)
	if got, err := d.Search(context.Background(), "GB", "giffgaff"); err != nil || len(got) != 1 {
		t.Fatalf("recovered search: %v %v", got, err)
	}
}

func TestIcon(t *testing.T) {
	u := newUpstream(t)
	d := New(u.URL, nil)
	ctx := context.Background()
	png, err := d.Icon(ctx, "234/giffgaff")
	if err != nil || string(png) != string(pngBytes) {
		t.Fatalf("icon: %q %v", png, err)
	}
	before := u.total()
	if _, err = d.Icon(ctx, "234/giffgaff"); err != nil || u.total() != before {
		t.Fatalf("icon was not cached: %v", err)
	}
	for _, ref := range []string{"", "giffgaff", "../etc/passwd", "234/Giffgaff", "23/x", "worldwide/", "234/giffgaff/x", "234/" + strings.Repeat("a", 65)} {
		if _, err = d.Icon(ctx, ref); !errors.Is(err, ErrNotFound) {
			t.Errorf("%q: %v", ref, err)
		}
	}
	if _, err = d.Icon(ctx, "234/missing"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("upstream 404: %v", err)
	}
	before = u.total()
	if _, err = d.Icon(ctx, "234/missing"); !errors.Is(err, ErrNotFound) || u.total() != before {
		t.Fatalf("missing icon asked upstream again: %v", err)
	}
	if _, err = d.Icon(ctx, "234/o2"); err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("non-PNG body accepted: %v", err)
	}
	u.down.Store(true)
	if _, err = d.Icon(ctx, "999/other"); err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("upstream failure: %v", err)
	}
}

func TestIconCacheEvictsOldest(t *testing.T) {
	d := New(newUpstream(t).URL, nil)
	for i := range maxIcons + 1 {
		if _, err := d.Icon(context.Background(), fmt.Sprintf("worldwide/many-%d", i)); err != nil {
			t.Fatal(err)
		}
	}
	_, oldest := d.icons["worldwide/many-0"]
	_, newest := d.icons[fmt.Sprintf("worldwide/many-%d", maxIcons)]
	if len(d.icons) != maxIcons || len(d.order) != maxIcons || oldest || !newest {
		t.Fatalf("cache holds %d icons, oldest kept: %v", len(d.icons), oldest)
	}
}

func TestIconCacheIsBoundedInBytes(t *testing.T) {
	d := New(newUpstream(t).URL, nil)
	for i := range 100 {
		if _, err := d.Icon(context.Background(), fmt.Sprintf("worldwide/big-%d", i)); err != nil {
			t.Fatal(err)
		}
	}
	_, newest := d.icons["worldwide/big-99"]
	if d.size > maxCacheBytes || len(d.icons) >= 100 || len(d.icons) != len(d.order) || !newest {
		t.Fatalf("cache holds %d icons in %d bytes", len(d.icons), d.size)
	}
}

func TestCatalogsSurviveWithoutTheSite(t *testing.T) {
	u := newUpstream(t)
	store := cache.Open(t.TempDir(), 1<<20)
	ctx := context.Background()
	if _, err := New(u.URL, store).Search(ctx, "GB", "giffgaff"); err != nil {
		t.Fatal(err)
	}
	// A later run, with the icon site unreachable and the stored catalog too old to trust, still
	// answers from the copy: searching a region a number already lives in never stops working.
	u.down.Store(true)
	got, err := New(u.URL, store).Search(ctx, "GB", "giffgaff")
	if err != nil || len(got) != 1 || got[0].Icon != "234/giffgaff" {
		t.Fatalf("stored catalog: %v %v", got, err)
	}
	if got, err = New(u.URL, store).Search(ctx, "US", "spire"); err == nil {
		t.Fatalf("a region never searched should fail while upstream is down: %v", got)
	}
}
