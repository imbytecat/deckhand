package store

import (
	"context"
	"encoding/json"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"deckhand/internal/wallet"
	"deckhand/internal/wallet/wallettest"
)

func TestSimsMigration(t *testing.T) {
	db, err := connect(filepath.Join(t.TempDir(), "old.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	provider, err := migrator(db)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err = provider.UpTo(ctx, 1); err != nil {
		t.Fatal(err)
	}
	// A schema 2 wallet as older versions stored it: fields since dropped, and lists left null or missing.
	want := wallettest.Sample()
	want.Sims = []wallet.Sim{}
	var old map[string]any
	raw, _ := json.Marshal(want)
	if err = json.Unmarshal(raw, &old); err != nil {
		t.Fatal(err)
	}
	old["schema"] = 2
	delete(old, "sims")
	old["split"].(map[string]any)["settlements"] = nil
	cards := old["cards"].([]any)
	cards[0].(map[string]any)["art"] = ""
	cards[1].(map[string]any)["feeLog"] = nil
	old["templates"].([]any)[0].(map[string]any)["checked"] = "2026-01-01"
	delete(old["perks"].([]any)[0].(map[string]any), "excluded")
	raw, _ = json.Marshal(old)
	if _, err = db.Exec(`INSERT INTO accounts(id, email, password) VALUES(1, 'old@example.test', x'00')`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO wallets(user_id, version, data) VALUES(1, 4, ?)`, string(raw)); err != nil {
		t.Fatal(err)
	}
	if _, err = provider.Up(ctx); err != nil {
		t.Fatal(err)
	}
	var version int64
	var data string
	if err = db.QueryRow(`SELECT version, data FROM wallets WHERE user_id = 1`).Scan(&version, &data); err != nil {
		t.Fatal(err)
	}
	// The server decodes saves strictly, so the stored wallet must round-trip without unknown fields.
	d := json.NewDecoder(strings.NewReader(data))
	d.DisallowUnknownFields()
	var got wallet.Wallet
	if err = d.Decode(&got); err != nil || version != 5 || !got.Valid() {
		t.Fatalf("migrated wallet v%d (%v) %s", version, err, data)
	}
	want.Split.Settlements = []wallet.Settlement{}
	want.Cards[1].FeeLog = []wallet.FeeRecord{}
	want.Perks[0].Excluded = []string{}
	if !reflect.DeepEqual(got, want) {
		gotJSON, _ := json.Marshal(got)
		wantJSON, _ := json.Marshal(want)
		t.Fatalf("migrated wallet differs\n got %s\nwant %s", gotJSON, wantJSON)
	}
}
