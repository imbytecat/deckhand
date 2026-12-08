package wallet

type Expense struct {
	ID       string `json:"id"`
	CardID   string `json:"cardId"`
	Name     string `json:"name"`
	Date     string `json:"date"`
	From     string `json:"from"`
	To       string `json:"to"`
	Original int64  `json:"original"`
	Settled  int64  `json:"settled"`
	Rate     string `json:"rate"`
	RateDate string `json:"rateDate"`
	Source   string `json:"source"`
	// Ref marks expenses pushed through the API: the caller's id (repeats are ignored) or "api-<id>".
	Ref string `json:"ref,omitempty"`
	// Shares assigns parts of the billed amount to people in the split ledger.
	Shares []Share `json:"shares,omitempty"`
}

func (e Expense) valid() bool {
	if !label(e.Name, 240) || !DateOK(e.Date) || !DateOK(e.RateDate) || !UnitOK(e.From) || !UnitOK(e.To) || !amount(e.Original) || e.Original == 0 || !amount(e.Settled) || len(e.Ref) > 128 {
		return false
	}
	if e.Source != "manual" && e.Source != "market" && e.Source != "same" || (e.Source == "same") != (e.From == e.To) || (e.From == e.To && e.Rate != "1") {
		return false
	}
	settled, ok := ConvertMinor(e.Original, e.From, e.To, e.Rate)
	return ok && settled == e.Settled
}
