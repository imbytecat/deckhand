package web

import (
	_ "embed"
	"encoding/json"
)

// The web client imports the same files, so both sides accept the same codes and round amounts identically.
var (
	//go:embed src/data/currencies.json
	currencyTable []byte
	//go:embed src/data/regions.json
	regionTable []byte
)

// Currencies maps each active ISO 4217 code to its minor-unit digits.
func Currencies() map[string]int { return decode[int](currencyTable) }

// Regions maps each ISO 3166-1 alpha-2 region to its local currency.
func Regions() map[string]string { return decode[string](regionTable) }

func decode[T any](table []byte) map[string]T {
	var out map[string]T
	if err := json.Unmarshal(table, &out); err != nil {
		panic(err)
	}
	return out
}
