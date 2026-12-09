package store

import (
	"path/filepath"
	"testing"
)

func TestOpenAppliesPragmasAndSchema(t *testing.T) {
	path := filepath.Join(t.TempDir(), "data", "deckhand.db")
	for range 2 { // the second open finds the schema current
		db, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		var mode string
		var foreignKeys int
		if err = db.QueryRow("PRAGMA journal_mode").Scan(&mode); err != nil || mode != "wal" {
			t.Fatalf("journal mode %q (%v)", mode, err)
		}
		if err = db.QueryRow("PRAGMA foreign_keys").Scan(&foreignKeys); err != nil || foreignKeys != 1 {
			t.Fatalf("foreign keys %d (%v)", foreignKeys, err)
		}
		if _, err = db.Exec("INSERT INTO carrier_catalogs(mcc, body, fetched) VALUES('460', x'', 0) ON CONFLICT DO NOTHING"); err != nil {
			t.Fatal(err)
		}
		db.Close()
	}
}

func TestOpenRefusesUnknownSchema(t *testing.T) {
	path := filepath.Join(t.TempDir(), "deckhand.db")
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	// As if a different release had migrated this file further than this build knows.
	if _, err = db.Exec("INSERT INTO goose_db_version(version_id, is_applied) VALUES(99, 1)"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if _, err = Open(path); err == nil {
		t.Fatal("opened a database with an unknown schema version")
	}
}
