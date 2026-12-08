package wallet

import (
	"math/big"
	"regexp"
	"strconv"
	"strings"

	"deckhand/web"
)

// currencyDigits is shared with the web client through web/src/data/currencies.json.
var currencyDigits = web.Currencies()

func UnitOK(code string) bool {
	_, ok := currencyDigits[code]
	return ok
}
func minorScale(code string) int64 {
	scale := int64(1)
	for range currencyDigits[code] {
		scale *= 10
	}
	return scale
}

var (
	ratePattern   = regexp.MustCompile(`^(0|[1-9][0-9]{0,9})(\.[0-9]{1,12})?$`)
	amountPattern = regexp.MustCompile(`^([0-9]{1,12})(?:\.([0-9]+))?$`)
)

// ConvertMinor converts minor units with half-up rounding, exactly like the web client.
func ConvertMinor(minor int64, from, to, rate string) (int64, bool) {
	r, ok := new(big.Rat).SetString(rate)
	if !ratePattern.MatchString(rate) || !ok || r.Sign() <= 0 || minor < 0 {
		return 0, false
	}
	r.Mul(r, big.NewRat(minor*minorScale(to), minorScale(from)))
	r.Add(r, big.NewRat(1, 2))
	rounded := new(big.Int).Quo(r.Num(), r.Denom())
	return rounded.Int64(), rounded.IsInt64()
}

// RateFor finds a rate with at most 12 decimals that reproduces `settled` exactly.
func RateFor(original, settled int64, from, to string) (string, bool) {
	if original <= 0 || settled <= 0 {
		return "", false
	}
	num := new(big.Int).Mul(big.NewInt(settled*minorScale(from)), big.NewInt(1_000_000_000_000))
	den := big.NewInt(original * minorScale(to))
	base := new(big.Int).Quo(new(big.Int).Add(new(big.Int).Lsh(num, 1), den), new(big.Int).Lsh(den, 1))
	for _, delta := range []int64{0, 1, -1, 2, -2} {
		units := new(big.Int).Add(base, big.NewInt(delta))
		if units.Sign() <= 0 {
			continue
		}
		text := units.String()
		if len(text) < 13 {
			text = strings.Repeat("0", 13-len(text)) + text
		}
		whole := strings.TrimLeft(text[:len(text)-12], "0")
		if whole == "" {
			whole = "0"
		}
		rate := strings.TrimRight(strings.TrimRight(whole+"."+text[len(text)-12:], "0"), ".")
		if got, ok := ConvertMinor(original, from, to, rate); ok && got == settled {
			return rate, true
		}
	}
	return "", false
}

// DecimalRate formats a float quote the way the server stores rates (≤ 12 decimals).
func DecimalRate(rate float64) string {
	return strings.TrimRight(strings.TrimRight(strconv.FormatFloat(rate, 'f', 12, 64), "0"), ".")
}

// ParseMinor reads a decimal amount such as "1,234.5" into minor units of the currency.
func ParseMinor(text, code string) (int64, bool) {
	m := amountPattern.FindStringSubmatch(strings.ReplaceAll(strings.TrimSpace(text), ",", ""))
	digits := currencyDigits[code]
	if m == nil || len(m[2]) > digits {
		return 0, false
	}
	whole, _ := strconv.ParseInt(m[1], 10, 64)
	frac := m[2] + strings.Repeat("0", digits-len(m[2]))
	fraction := int64(0)
	if frac != "" {
		fraction, _ = strconv.ParseInt(frac, 10, 64)
	}
	minor := whole*minorScale(code) + fraction
	return minor, amount(minor)
}
