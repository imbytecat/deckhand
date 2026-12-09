package wallet

import "testing"

func TestExpenseConversion(t *testing.T) {
	e := Expense{Name: "Dinner", Date: "2024-02-29", RateDate: "2024-02-29", From: "JPY", To: "KWD", Original: 1000, Settled: 2150, Rate: "0.00215", Source: "market"}
	if e.check() != nil {
		t.Fatal("JPY amount should convert into thousandths of KWD")
	}
	e.Settled++
	if e.check() == nil {
		t.Fatal("incorrect settlement accepted")
	}
	e.From, e.To, e.Original, e.Settled, e.Rate = "USD", "EUR", 101, 51, "0.5"
	if e.check() != nil {
		t.Fatal("half-cent must round up")
	}
	e.From = "EUR"
	if e.check() == nil {
		t.Fatal("same currency exchange rate must be one")
	}
}
