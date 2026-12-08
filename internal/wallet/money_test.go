package wallet

import "testing"

func TestAmountHelpers(t *testing.T) {
	for _, c := range []struct {
		text, code string
		want       int64
		ok         bool
	}{{"1,234.5", "CNY", 123450, true}, {"1.234", "KWD", 1234, true}, {"12", "JPY", 12, true}, {"1.5", "JPY", 0, false}, {"-3", "USD", 0, false}, {"1e3", "USD", 0, false}} {
		got, ok := ParseMinor(c.text, c.code)
		if ok != c.ok || (ok && got != c.want) {
			t.Errorf("ParseMinor(%q, %s) = %d, %v", c.text, c.code, got, ok)
		}
	}
	for _, c := range [][4]any{{int64(12800), int64(8532), "JPY", "USD"}, {int64(999), int64(1), "USD", "KWD"}, {int64(1000), int64(667), "JPY", "USD"}} {
		rate, ok := RateFor(c[0].(int64), c[1].(int64), c[2].(string), c[3].(string))
		got, _ := ConvertMinor(c[0].(int64), c[2].(string), c[3].(string), rate)
		if !ok || got != c[1].(int64) {
			t.Errorf("RateFor%v = %q → %d", c, rate, got)
		}
	}
	if DecimalRate(0.0066660000001) != "0.006666" || DecimalRate(150) != "150" {
		t.Fatal("DecimalRate formatting")
	}
}
