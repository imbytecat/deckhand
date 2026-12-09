// Package store opens the SQLite database and applies the embedded schema migrations.
package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"

	"github.com/pressly/goose/v3"
	_ "modernc.org/sqlite"
)

// Schema changes are numbered SQL migrations, applied in order on startup.
//
//go:embed migrations/*.sql
var migrations embed.FS

// pragmas apply to every connection. WAL lets reads (page loads, backups) run while a write is in
// progress, and transactions take the write lock when they begin, so two of them never fail trying
// to upgrade a read lock at the same time.
const pragmas = "_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_txlock=immediate"

// Open connects to the database at path, creating it when needed, and migrates it to the latest schema.
func Open(path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", (&url.URL{Scheme: "file", Path: absolute, RawQuery: pragmas}).String())
	if err != nil {
		return nil, err
	}
	if err = migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func migrate(db *sql.DB) error {
	dir, err := fs.Sub(migrations, "migrations")
	if err != nil {
		return err
	}
	provider, err := goose.NewProvider(goose.DialectSQLite3, db, dir)
	if err != nil {
		return err
	}
	ctx := context.Background()
	current, target, err := provider.GetVersions(ctx)
	if err != nil {
		return err
	}
	// A schema this build does not know (another release created the file) is refused rather than
	// half used: the program would fail later, on the first table or column that differs.
	if current > target {
		return fmt.Errorf("数据库版本是 %d，本程序使用的是 %d：这个数据库来自其他版本的 Deckhand，无法打开。请换用创建它的那个版本，或把环境变量 DECKHAND_DB 指向一个新文件", current, target)
	}
	_, err = provider.Up(ctx)
	return err
}
