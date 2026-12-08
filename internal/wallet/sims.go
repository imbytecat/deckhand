package wallet

import (
	"regexp"
	"slices"
)

// A SIM is a phone number on a physical SIM or an eSIM. Its keep rule says what the
// carrier needs to keep the number alive; its log records top-ups, plans, use and
// balance readings, from which the client derives deadlines and the balance.
var (
	simForms  = []string{"physical", "esim"}
	keepKinds = []string{"none", "cycle", "use", "validity"}
	simKinds  = []string{"topup", "plan", "use", "balance"}
	units     = []string{"day", "month"}
	e164      = regexp.MustCompile(`^\+[1-9][0-9]{6,14}$`)
	iccidForm = regexp.MustCompile(`^[0-9]{18,22}$`)
	iconRef   = regexp.MustCompile(`^(worldwide|[0-9]{3})/[a-z0-9][a-z0-9._-]{0,63}$`)
)

// Keep is a keep-alive rule:
//   - none: nothing to do (postpaid, or not worth tracking);
//   - cycle: Fee is charged every Every Units from Since, from the balance or the card CardID;
//   - use: one of the Counts log kinds is needed every Every Units, last done on Since;
//   - validity: the number stays valid until Until, or the date the newest log entry reports;
//     top-ups add Extend days (0: typed each time).
//
// Grace is how many days after the deadline the number can still be saved.
type Keep struct {
	Kind   string   `json:"kind"`
	Fee    int64    `json:"fee"`
	Every  int      `json:"every"`
	Unit   string   `json:"unit"`
	Since  string   `json:"since"`
	Until  string   `json:"until"`
	Extend int      `json:"extend"`
	Grace  int      `json:"grace"`
	Counts []string `json:"counts"`
	CardID string   `json:"cardId"`
}

type SimLog struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	Date string `json:"date"`
	// Amount is in the SIM's currency: credit added, plan price, cost of use, or the balance read.
	Amount      int64 `json:"amount"`
	FromBalance bool  `json:"fromBalance"`
	// ExpenseID is the card expense that paid for this entry.
	ExpenseID string   `json:"expenseId"`
	Name      string   `json:"name"`
	Start     string   `json:"start"`
	End       string   `json:"end"`
	Data      int64    `json:"data"`
	Regions   []string `json:"regions"`
	// Until is the validity the carrier reported with a top-up, a plan or a balance reading.
	Until string `json:"until"`
	Note  string `json:"note"`
}

type Sim struct {
	ID       string `json:"id"`
	Carrier  string `json:"carrier"`
	Name     string `json:"name"`
	Region   string `json:"region"`
	Number   string `json:"number"`
	Form     string `json:"form"`
	ICCID    string `json:"iccid"`
	Currency string `json:"currency"`
	Theme    string `json:"theme"`
	// Icon is a carrier icon, "<scope>/<name>" with scope an MCC or "worldwide", or empty to show the region flag.
	Icon string `json:"icon"`
	Keep Keep   `json:"keep"`
	// CardIDs are the cards that send verification codes to this number.
	CardIDs  []string `json:"cardIds"`
	Services []string `json:"services"`
	Device   string   `json:"device"`
	Note     string   `json:"note"`
	Closed   string   `json:"closed"`
	Logs     []SimLog `json:"logs"`
}

// valid requires the fields a kind uses and zero values for the rest.
func (k Keep) valid(cards map[string]Card) bool {
	if !slices.Contains(keepKinds, k.Kind) || !slices.Contains(units, k.Unit) || k.Grace < 0 || k.Grace > 400 || k.Extend < 0 || k.Extend > 1100 || k.Counts == nil {
		return false
	}
	period := k.Every >= 1 && ((k.Unit == "day" && k.Every <= 1100) || (k.Unit == "month" && k.Every <= 36))
	switch k.Kind {
	case "none":
		return k.Fee == 0 && k.Every == 0 && k.Since == "" && k.Until == "" && k.Extend == 0 && k.Grace == 0 && len(k.Counts) == 0 && k.CardID == ""
	case "cycle":
		_, card := cards[k.CardID]
		return k.Fee > 0 && amount(k.Fee) && period && DateOK(k.Since) && k.Until == "" && k.Extend == 0 && len(k.Counts) == 0 && (k.CardID == "" || card)
	case "use":
		if len(k.Counts) == 0 || len(k.Counts) > 3 {
			return false
		}
		for i, c := range k.Counts {
			if !slices.Contains(simKinds[:3], c) || slices.Contains(k.Counts[:i], c) {
				return false
			}
		}
		return k.Fee == 0 && period && DateOK(k.Since) && k.Until == "" && k.Extend == 0 && k.CardID == ""
	case "validity":
		return k.Fee == 0 && k.Every == 0 && k.Since == "" && DateOK(k.Until) && len(k.Counts) == 0 && k.CardID == ""
	}
	return false
}

func (l SimLog) valid(expenses map[string]bool) bool {
	if !slices.Contains(simKinds, l.Kind) || !DateOK(l.Date) || !amount(l.Amount) || len(l.Name) > 120 || len(l.Note) > 600 || l.Regions == nil {
		return false
	}
	// A reported validity can only be read on or after the day of the entry.
	if l.Until != "" && (!DateOK(l.Until) || l.Until < l.Date) {
		return false
	}
	if l.ExpenseID != "" && (!expenses[l.ExpenseID] || l.FromBalance) {
		return false
	}
	if l.Kind != "plan" && (l.Start != "" || l.End != "" || l.Data != 0 || len(l.Regions) != 0) {
		return false
	}
	switch l.Kind {
	case "topup":
		return l.Amount > 0 && !l.FromBalance
	case "plan":
		if !label(l.Name, 120) || !DateOK(l.Start) || !optionalDate(l.End) || (l.End != "" && l.End < l.Start) || l.Data < 0 || l.Data > 100_000_000 || len(l.Regions) > 300 {
			return false
		}
		for i, r := range l.Regions {
			if !regionOK(r) || slices.Contains(l.Regions[:i], r) {
				return false
			}
		}
	case "use":
		// Use costs come out of the balance or are free; validity changes come with top-ups and plans.
		return l.ExpenseID == "" && l.Until == ""
	case "balance":
		return !l.FromBalance && l.ExpenseID == ""
	}
	return true
}

func (s Sim) valid(cards map[string]Card, expenses map[string]bool) bool {
	if !label(s.Carrier, 120) || len(s.Name) > 120 || !regionOK(s.Region) || (s.Number != "" && !e164.MatchString(s.Number)) || !slices.Contains(simForms, s.Form) {
		return false
	}
	if (s.ICCID != "" && !iccidForm.MatchString(s.ICCID)) || !UnitOK(s.Currency) || !slices.Contains(themes, s.Theme) || (s.Icon != "" && !IconOK(s.Icon)) || !s.Keep.valid(cards) {
		return false
	}
	if len(s.Device) > 120 || len(s.Note) > 1200 || !optionalDate(s.Closed) || s.CardIDs == nil || len(s.CardIDs) > 50 || s.Services == nil || len(s.Services) > 30 || s.Logs == nil || len(s.Logs) > 2000 {
		return false
	}
	for i, id := range s.CardIDs {
		if _, ok := cards[id]; !ok || slices.Contains(s.CardIDs[:i], id) {
			return false
		}
	}
	for i, name := range s.Services {
		if !label(name, 80) || slices.Contains(s.Services[:i], name) {
			return false
		}
	}
	for _, l := range s.Logs {
		if !l.valid(expenses) {
			return false
		}
	}
	return true
}

// simsValid checks every number and its log. An expense pays for at most one log entry.
func simsValid(sims []Sim, cards map[string]Card, expenses map[string]bool, fresh func(kind, id string) bool) bool {
	paid := map[string]bool{}
	for _, s := range sims {
		if !fresh("sim", s.ID) || !s.valid(cards, expenses) {
			return false
		}
		for _, l := range s.Logs {
			if !fresh("simlog", l.ID) || (l.ExpenseID != "" && paid[l.ExpenseID]) {
				return false
			}
			if l.ExpenseID != "" {
				paid[l.ExpenseID] = true
			}
		}
	}
	return true
}

// IconOK reports whether ref is a well-formed carrier icon reference such as "234/giffgaff".
func IconOK(ref string) bool { return iconRef.MatchString(ref) }
