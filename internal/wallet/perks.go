package wallet

import (
	"slices"
	"strings"
)

// A perk is either a quota consumed over a period (lounge visits, ride credits),
// a goal reached by spending (fee waivers, welcome offers) or plain coverage info.
var (
	perkTypes = []string{"quota", "goal", "info"}
	perkIcons = []string{"lounge", "flight", "hotel", "dining", "ride", "travel", "insurance", "health", "gift", "cashback", "points", "fee", "shopping", "other"}
	cadences  = []string{"none", "month", "quarter", "half", "year"}
	anchors   = []string{"calendar", "card"}
)

type Cap struct {
	Count   int64  `json:"count"`
	Amount  int64  `json:"amount"`
	Cadence string `json:"cadence"`
}

type PerkSpec struct {
	Type     string `json:"type"`
	Name     string `json:"name"`
	Icon     string `json:"icon"`
	Count    int64  `json:"count"`
	Unit     string `json:"unit"`
	Amount   int64  `json:"amount"`
	Currency string `json:"currency"`
	Logic    string `json:"logic"`
	Cadence  string `json:"cadence"`
	Anchor   string `json:"anchor"`
	Cap      Cap    `json:"cap"`
	Auto     bool   `json:"auto"`
	// WaivesFee marks a goal whose completion waives the card's annual fee.
	WaivesFee bool   `json:"waivesFee"`
	MinSpend  int64  `json:"minSpend"`
	Value     int64  `json:"value"`
	Notes     string `json:"notes"`
	Source    string `json:"source"`
	Start     string `json:"start"`
	End       string `json:"end"`
}

type PerkLog struct {
	ID     string `json:"id"`
	Date   string `json:"date"`
	Count  int64  `json:"count"`
	Amount int64  `json:"amount"`
	Note   string `json:"note"`
	Done   bool   `json:"done"`
}

type Perk struct {
	PerkSpec
	ID       string    `json:"id"`
	CardIDs  []string  `json:"cardIds"`
	Excluded []string  `json:"excluded"`
	Logs     []PerkLog `json:"logs"`
}

type Source struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

type Template struct {
	Key        string     `json:"key"`
	Bank       string     `json:"bank"`
	Name       string     `json:"name"`
	Alias      string     `json:"alias"`
	Region     string     `json:"region"`
	Network    string     `json:"network"`
	Currencies []string   `json:"currencies"`
	Fee        *int64     `json:"fee"`
	FeeNote    string     `json:"feeNote"`
	Sources    []Source   `json:"sources"`
	Perks      []PerkSpec `json:"perks"`
}

// valid checks a definition. Templates may leave the start date open; tracked perks may not.
func (s PerkSpec) valid(currencies []string, template bool) bool {
	if !slices.Contains(perkTypes, s.Type) || !label(s.Name, 240) || !slices.Contains(perkIcons, s.Icon) || !amount(s.Count) || !amount(s.Amount) || len(s.Unit) > 48 || (s.Count > 0 && strings.TrimSpace(s.Unit) == "") {
		return false
	}
	if !slices.Contains(currencies, s.Currency) || (s.Logic != "any" && s.Logic != "all") || !slices.Contains(cadences, s.Cadence) || !slices.Contains(anchors, s.Anchor) {
		return false
	}
	if !amount(s.Cap.Count) || !amount(s.Cap.Amount) || !slices.Contains(cadences, s.Cap.Cadence) || !amount(s.MinSpend) || !amount(s.Value) || len(s.Notes) > 12000 || (s.Source != "" && !webURL(s.Source)) {
		return false
	}
	if s.WaivesFee && s.Type != "goal" {
		return false
	}
	switch s.Type {
	case "quota":
		if (s.Count > 0) == (s.Amount > 0) {
			return false
		}
	case "goal":
		if s.Count == 0 && s.Amount == 0 {
			return false
		}
	case "info":
		if s.Count != 0 || s.Amount != 0 || s.Cap.Count != 0 || s.Cap.Amount != 0 {
			return false
		}
	}
	if template {
		return optionalDate(s.Start) && optionalDate(s.End) && (s.Start == "" || s.End == "" || s.End >= s.Start)
	}
	return DateOK(s.Start) && optionalDate(s.End) && (s.End == "" || s.End >= s.Start)
}

func (p Perk) valid(cards map[string]Card) bool {
	if len(p.CardIDs) == 0 || len(p.CardIDs) > 50 || p.Excluded == nil || len(p.Excluded) > 10000 || p.Logs == nil || len(p.Logs) > 5000 {
		return false
	}
	var currencies []string
	for i, id := range p.CardIDs {
		card, ok := cards[id]
		if !ok || slices.Contains(p.CardIDs[:i], id) {
			return false
		}
		currencies = append(currencies, card.Currencies...)
	}
	if !p.PerkSpec.valid(currencies, false) {
		return false
	}
	for _, id := range p.Excluded {
		if !keyPattern.MatchString(id) {
			return false
		}
	}
	seen := map[string]bool{}
	for _, l := range p.Logs {
		if !keyPattern.MatchString(l.ID) || seen[l.ID] || !DateOK(l.Date) || l.Date < p.Start || (p.End != "" && l.Date > p.End) || !amount(l.Count) || !amount(l.Amount) || len(l.Note) > 1200 {
			return false
		}
		if l.Done && (l.Count != 0 || l.Amount != 0) {
			return false
		}
		seen[l.ID] = true
	}
	return true
}

func (t Template) valid() bool {
	if !strings.HasPrefix(t.Key, "user-") || !label(t.Bank, 180) || !label(t.Name, 240) || len(t.Alias) > 360 || !regionOK(t.Region) || !slices.Contains(networks, t.Network) || !currenciesOK(t.Currencies) {
		return false
	}
	if (t.Fee != nil && !amount(*t.Fee)) || len(t.FeeNote) > 600 || len(t.Sources) > 100 || len(t.Perks) > 100 {
		return false
	}
	for _, s := range t.Sources {
		if !label(s.Label, 400) || !webURL(s.URL) {
			return false
		}
	}
	for _, p := range t.Perks {
		if !p.valid(t.Currencies, true) {
			return false
		}
	}
	return true
}
