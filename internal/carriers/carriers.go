// Package carriers finds mobile carrier icons in the NekokoLPA operator-icons catalog.
// The icons have no license, so nothing is bundled: catalogs are fetched per region while the user
// searches and stored in the database. Search keeps working for a region once it has been searched,
// even when the icon site cannot be reached.
package carriers

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/BurntSushi/toml"

	"deckhand/internal/wallet"
)

const (
	defaultBase = "https://operator-icons.pages.dev"
	// catalogTTL is how long a stored catalog answers before upstream is asked for a newer one.
	catalogTTL   = 24 * time.Hour
	maxMatches   = 12
	maxListing   = 60
	maxCatalog   = 1 << 20
	maxIconBytes = 256 << 10
)

// regionMCCs maps an ISO 3166 alpha-2 region to the mobile country codes of its catalogs.
// It is derived from the `iso` and `mcc` headers of the catalogs (catalog/{mcc}.toml) in
// the operator-icons repository, since upstream has no index file.
const regionMCCs = `AD:213 AE:424 AL:276 AM:283 AO:631 AR:722 AT:232 AU:505 AW:363 AZ:400 BA:218 BD:470 BE:206 BG:284 BH:426 BN:528 BO:736 BR:724 BS:364 BY:257 BZ:702 CA:302 CD:630 CH:228 CL:730 CN:460 CO:732 CR:712 CV:625 CY:280 CZ:230 DE:262 DK:238 DO:370 EC:740 EE:248 EG:602 ES:214 FI:244 FO:288 FR:208 GB:234 GE:282,289 GI:266 GL:290 GM:607 GR:202 GY:738 HK:454 HR:219 HU:216 ID:510 IE:272 IL:425 IN:404,405 IQ:418 IS:274 IT:222 JM:338 JO:416 JP:440 KE:639 KG:437 KH:456 KM:654 KP:467 KR:450 KW:419 KZ:401 LA:457 LB:415 LI:295 LK:413 LT:246 LU:270 LV:247 MA:604 MD:255,259 ME:297 MK:294 MM:414 MN:428 MO:455 MT:278 MU:617 MV:472 MX:334 MY:502 NG:621 NL:204 NO:242 NP:429 NZ:530 OM:422 PE:716 PF:547 PH:515 PK:410 PL:260 PT:268 PW:552 PY:744 QA:427 RO:226 RS:220 RU:250 RW:635 SA:420 SC:633 SE:240 SG:525 SI:293 SK:231 SV:706 SY:417 TH:520 TJ:436 TR:286 TT:374 TW:466 TZ:640 UG:641 US:310,311,312,313 UY:748 UZ:434 VE:734 VN:452 WS:549 ZA:655 ZM:645 ZW:648`

var mccsByRegion = func() map[string][]string {
	out := map[string][]string{}
	for _, field := range strings.Fields(regionMCCs) {
		region, codes, _ := strings.Cut(field, ":")
		out[region] = strings.Split(codes, ",")
	}
	return out
}()

// ErrNotFound means the icon reference is invalid or upstream has no such icon.
var ErrNotFound = errors.New("carrier icon not found")

// Match is one icon that fits a search. Icon is "<scope>/<name>".
type Match struct {
	Icon string `json:"icon"`
	Name string `json:"name"`
}

// Directory looks up carrier icons upstream, keeping the catalogs it fetches in the database.
type Directory struct {
	base   string
	client *http.Client
	db     *sql.DB
}

type operator struct {
	Operator  string `toml:"operator"`
	Brand     string `toml:"brand"`
	Icon      string `toml:"icon"`
	IconScope string `toml:"icon_scope"`
	Gids      []gid  `toml:"gids"`
}

type gid struct {
	ProviderNames []string `toml:"profile_provider_names"`
	ProfileNames  []string `toml:"profile_names"`
	Icon          string   `toml:"icon"`
	IconScope     string   `toml:"icon_scope"`
}

// New returns a directory backed by the operator-icons site at base, an empty base meaning the
// public one, that stores catalogs in db.
func New(base string, db *sql.DB) *Directory {
	if base == "" {
		base = defaultBase
	}
	return &Directory{base: strings.TrimRight(base, "/"), client: &http.Client{Timeout: 8 * time.Second}, db: db}
}

func (d *Directory) get(ctx context.Context, path string, limit int64) (body []byte, status int, err error) {
	req, err := http.NewRequestWithContext(ctx, "GET", d.base+path, nil)
	if err != nil {
		return nil, 0, err
	}
	res, err := d.client.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, res.StatusCode, nil
	}
	body, err = io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err == nil && int64(len(body)) > limit {
		err = errors.New("response too large")
	}
	return body, 200, err
}

// catalog returns the operators of one MCC. The stored copy answers for a day; after that upstream
// is asked again, and when it cannot be reached the old copy still answers. A region upstream has
// no catalog for is stored empty, so it is not asked about again for a day either.
func (d *Directory) catalog(ctx context.Context, mcc string) ([]operator, error) {
	var body []byte
	var fetched int64
	err := d.db.QueryRowContext(ctx, "SELECT body, fetched FROM carrier_catalogs WHERE mcc=?", mcc).Scan(&body, &fetched)
	stored := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if !stored || time.Since(time.Unix(fetched, 0)) >= catalogTTL {
		fresh, err := d.fetchCatalog(ctx, mcc)
		switch {
		case err == nil:
			body = fresh
			if _, err = d.db.ExecContext(ctx, `INSERT INTO carrier_catalogs(mcc, body, fetched) VALUES(?, ?, ?)
				ON CONFLICT(mcc) DO UPDATE SET body=excluded.body, fetched=excluded.fetched`, mcc, body, time.Now().Unix()); err != nil {
				return nil, err
			}
		case !stored:
			return nil, err
		}
	}
	return parseCatalog(body)
}

// fetchCatalog downloads one catalog; a 404 is a region without one, an empty catalog.
func (d *Directory) fetchCatalog(ctx context.Context, mcc string) ([]byte, error) {
	body, status, err := d.get(ctx, "/catalog/"+mcc+".toml", maxCatalog)
	switch {
	case err != nil:
		return nil, err
	case status == 404:
		return []byte{}, nil
	case status != 200:
		return nil, fmt.Errorf("catalog %s: status %d", mcc, status)
	}
	if _, err = parseCatalog(body); err != nil {
		return nil, fmt.Errorf("catalog %s: %w", mcc, err)
	}
	return body, nil
}

// parseCatalog reads one catalog file; an empty body is a region with no operators.
func parseCatalog(body []byte) ([]operator, error) {
	if !bytes.ContainsFunc(body, func(r rune) bool { return !unicode.IsSpace(r) }) {
		return nil, nil
	}
	var file struct {
		Operators []operator `toml:"operators"`
	}
	if err := toml.Unmarshal(body, &file); err != nil {
		return nil, err
	}
	return file.Operators, nil
}

// candidate is a name an icon can be found by. Display names may be shown to the user.
type candidate struct {
	text    string
	norm    string
	display bool
}

type entry struct {
	ref        string
	operator   string
	candidates []candidate
}

func normalize(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func (e *entry) add(text string, display bool) {
	if norm := normalize(text); norm != "" {
		e.candidates = append(e.candidates, candidate{text, norm, display})
	}
}

// label is the name shown when nothing in particular matched.
func (e *entry) label() string {
	for _, c := range e.candidates {
		if c.display {
			return c.text
		}
	}
	if e.operator != "" {
		return e.operator
	}
	_, stem, _ := strings.Cut(e.ref, "/")
	return stem
}

// score rates a query against one name: 3 exact, 2 containing (both at least 3 characters), else 0.
func score(query, name string) int {
	switch {
	case query == name:
		return 3
	case len(query) >= 3 && len(name) >= 3 && (strings.Contains(name, query) || strings.Contains(query, name)):
		return 2
	}
	return 0
}

func makeRef(scope, name, mcc string) string {
	if name == "" {
		return ""
	}
	if scope == "" {
		scope = mcc
	}
	if r := scope + "/" + name; wallet.IconOK(r) {
		return r
	}
	return ""
}

// index collects the distinct icons of the given operators with the names that lead to them.
func index(entries map[string]*entry, order *[]string, mcc string, operators []operator) {
	get := func(ref, operator string) *entry {
		e := entries[ref]
		if e == nil {
			e = &entry{ref: ref, operator: operator}
			entries[ref] = e
			*order = append(*order, ref)
		}
		return e
	}
	for _, op := range operators {
		own := makeRef(op.IconScope, op.Icon, mcc)
		if own != "" {
			e := get(own, op.Operator)
			for _, brand := range strings.Split(op.Brand, " / ") {
				e.add(strings.TrimSpace(brand), true)
			}
			e.add(op.Operator, false)
			_, stem, _ := strings.Cut(own, "/")
			e.add(stem, false)
		}
		for _, g := range op.Gids {
			target := own
			if r := makeRef(g.IconScope, g.Icon, mcc); r != "" {
				target = r
			}
			if target == "" {
				continue
			}
			e := get(target, op.Operator)
			for _, name := range g.ProviderNames {
				e.add(strings.TrimSpace(name), true)
			}
			for _, name := range g.ProfileNames {
				e.add(strings.TrimSpace(name), false)
			}
		}
	}
}

// Search finds icons of a region (ISO alpha-2) by carrier name, best first; an empty name lists
// the region's icons. It fails only when upstream is unreachable and nothing is cached.
func (d *Directory) Search(ctx context.Context, region, name string) ([]Match, error) {
	entries := map[string]*entry{}
	var order []string
	var failure error
	loaded := false
	for _, mcc := range mccsByRegion[strings.ToUpper(strings.TrimSpace(region))] {
		operators, err := d.catalog(ctx, mcc)
		if err != nil {
			failure = err
			continue
		}
		loaded = true
		index(entries, &order, mcc, operators)
	}
	if failure != nil && !loaded {
		return nil, failure
	}

	type scored struct {
		Match
		score int
	}
	var found []scored
	query := normalize(name)
	listing := strings.TrimSpace(name) == ""
	for _, r := range order {
		e := entries[r]
		if listing {
			found = append(found, scored{Match{r, e.label()}, 0})
			continue
		}
		best, bestShown, shown := 0, 0, ""
		for _, c := range e.candidates {
			s := score(query, c.norm)
			if c.display && s > bestShown {
				bestShown, shown = s, c.text
			}
			best = max(best, s)
		}
		if best > 0 {
			if shown == "" {
				shown = e.label()
			}
			found = append(found, scored{Match{r, shown}, best})
		}
	}
	slices.SortStableFunc(found, func(a, b scored) int {
		if a.score != b.score {
			return b.score - a.score
		}
		if c := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		if c := strings.Compare(a.Name, b.Name); c != 0 {
			return c
		}
		return strings.Compare(a.Icon, b.Icon)
	})
	limit := maxMatches
	if listing {
		limit = maxListing
	}
	found = found[:min(len(found), limit)]
	out := make([]Match, len(found))
	for i, f := range found {
		out[i] = f.Match
	}
	return out, nil
}

var pngSignature = []byte("\x89PNG\r\n\x1a\n")

// Icon downloads the PNG for a "<scope>/<name>" reference. Icons never change upstream, so the
// server keeps each one it serves and asks for it only once.
func (d *Directory) Icon(ctx context.Context, ref string) ([]byte, error) {
	if !wallet.IconOK(ref) {
		return nil, ErrNotFound
	}
	body, status, err := d.get(ctx, "/icons/"+ref+".png", maxIconBytes)
	switch {
	case err != nil:
		return nil, err
	case status == 404:
		return nil, ErrNotFound
	case status != 200:
		return nil, fmt.Errorf("icon %s: status %d", ref, status)
	case !bytes.HasPrefix(body, pngSignature):
		return nil, fmt.Errorf("icon %s: not a PNG", ref)
	}
	return body, nil
}
