package server

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"deckhand/internal/wallet"
)

type walletReader interface{ QueryRow(string, ...any) *sql.Row }

func readWallet(reader walletReader, a *account) error {
	var raw string
	err := reader.QueryRow("SELECT version,data FROM wallets WHERE user_id=?", a.ID).Scan(&a.Version, &raw)
	if err == nil {
		a.Data = json.RawMessage(raw)
	}
	return err
}
func revision(user, version int64) string { return fmt.Sprintf(`"wallet-%d-%d"`, user, version) }
func (s server) envelope(w http.ResponseWriter, a account) {
	tag := revision(a.ID, a.Version)
	w.Header().Set("ETag", tag)
	reply(w, 200, map[string]any{"email": a.Email, "admin": s.isAdmin(a.ID), "revision": tag, "data": a.Data})
}

func (s server) getWallet(w http.ResponseWriter, r *http.Request) {
	if a, ok := s.current(w, r); ok {
		if err := readWallet(s.db, &a); err != nil {
			internal(w, err)
			return
		}
		s.envelope(w, a)
	}
}

func (s server) save(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	tag := r.Header.Get("If-Match")
	if tag == "" {
		fail(w, 428, "页面版本过旧，请刷新页面后再操作")
		return
	}
	// The revision names the account as well as the version: a page still showing an account that
	// another tab has since signed out of cannot save its changes into the new one.
	value, ok := strings.CutPrefix(tag, fmt.Sprintf(`"wallet-%d-`, a.ID))
	value, closed := strings.CutSuffix(value, `"`)
	expected, err := strconv.ParseInt(value, 10, 64)
	if !ok || !closed || err != nil || expected < 1 {
		fail(w, 412, "你已在别的页面换了账户登录，这次修改没有保存")
		return
	}
	var input struct{ Data wallet.Wallet }
	if !readBody(w, r, &input) {
		return
	}
	if err = input.Data.Validate(); err != nil {
		fail(w, 400, "保存失败："+err.Error())
		return
	}
	data, _ := json.Marshal(input.Data)
	var version int64
	err = s.db.QueryRow("UPDATE wallets SET data=?,version=version+1 WHERE user_id=? AND version=? RETURNING version", string(data), a.ID, expected).Scan(&version)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 409, "数据刚在别的页面或设备上改过，已载入最新内容，请再保存一次")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	s.pruneLinks(a.ID, input.Data)
	tag = revision(a.ID, version)
	w.Header().Set("ETag", tag)
	reply(w, 200, map[string]any{"revision": tag})
}

// loadWallet reads the stored wallet. One that does not read as the current schema is an error:
// treating it as empty would let the next change save over everything in it.
func (s server) loadWallet(userID int64) (wallet.Wallet, int64, error) {
	var raw string
	var version int64
	if err := s.db.QueryRow("SELECT version,data FROM wallets WHERE user_id=?", userID).Scan(&version, &raw); err != nil {
		return wallet.Wallet{}, 0, err
	}
	var w wallet.Wallet
	if err := json.Unmarshal([]byte(raw), &w); err != nil {
		return wallet.Wallet{}, 0, fmt.Errorf("wallet of account %d: %w", userID, err)
	}
	return w, version, nil
}

// updateWallet applies change to the latest wallet and saves it, replaying the change
// when another writer (the web client or another call) saved first.
func (s server) updateWallet(userID int64, change func(*wallet.Wallet) error) error {
	for range 5 {
		w, version, err := s.loadWallet(userID)
		if err != nil {
			return err
		}
		if err = change(&w); err != nil {
			return err
		}
		if err = w.Validate(); err != nil {
			return statusError{400, "保存失败：" + err.Error()}
		}
		data, _ := json.Marshal(w)
		res, err := s.db.Exec("UPDATE wallets SET data=?,version=version+1 WHERE user_id=? AND version=?", string(data), userID, version)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return nil
		}
	}
	return errConflict
}
