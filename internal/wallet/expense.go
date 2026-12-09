package wallet

import "slices"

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

// rateBad is shown when the stored conversion is unusable; the form derives it from the amounts.
const rateBad = "汇率信息有误，请重新选择币种并填写入账金额"

// check covers the expense on its own; Validate adds the card and the people it is split with.
func (e Expense) check() error {
	// A conversion's rate was typed in or quoted by the market; without a conversion there is none.
	sources := []string{"manual", "market"}
	if e.From == e.To {
		sources = []string{"same"}
	}
	if err := first(
		label("说明", e.Name, 240),
		day(e.Date, "消费日期", false),
		pick(UnitOK(e.From), "消费币种"),
		pick(UnitOK(e.To), "入账账户"),
		money(e.Original, "消费金额", true),
		money(e.Settled, "入账金额", false),
		rule(DateOK(e.RateDate), rateBad),
		rule(slices.Contains(sources, e.Source), rateBad),
		rule(e.From != e.To || e.Rate == "1", "消费币种和入账账户相同时不需要换算，汇率只能是 1"),
		rule(len(e.Ref) <= 128, "API 推送的外部编号 ref 太长，最多 128 个字符"),
	); err != nil {
		return err
	}
	settled, ok := ConvertMinor(e.Original, e.From, e.To, e.Rate)
	return first(
		rule(ok, rateBad),
		rule(settled == e.Settled, "入账金额和按汇率换算的结果对不上，请重新填写入账金额"),
	)
}
