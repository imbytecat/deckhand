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
	reply(w, 200, map[string]any{"email": a.Email, "admin": s.isAdmin(a.ID), "version": a.Version, "revision": tag, "data": a.Data})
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
		fail(w, 428, "请重新加载卡包版本")
		return
	}
	prefix := fmt.Sprintf(`"wallet-%d-`, a.ID)
	value, ok := strings.CutPrefix(tag, prefix)
	value, closed := strings.CutSuffix(value, `"`)
	expected, err := strconv.ParseInt(value, 10, 64)
	if !ok || !closed || err != nil || expected < 1 {
		fail(w, 409, "会话或卡包版本已变化，请刷新后重试")
		return
	}
	var input struct{ Data wallet.Wallet }
	if !readBody(w, r, &input) {
		return
	}
	if !input.Data.Valid() {
		fail(w, 400, "数据未通过校验，请刷新页面后重试")
		return
	}
	data, _ := json.Marshal(input.Data)
	var version int64
	err = s.db.QueryRow("UPDATE wallets SET data=?,version=version+1 WHERE user_id=? AND version=? RETURNING version", string(data), a.ID, expected).Scan(&version)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 409, "其他设备已更新卡包，请刷新后重试")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	s.pruneLinks(a.ID, input.Data)
	s.discardUnusedFaces(a.ID, input.Data)
	tag = revision(a.ID, version)
	w.Header().Set("ETag", tag)
	reply(w, 200, map[string]any{"version": version, "revision": tag})
}

// loadWallet reads the stored wallet; anything that is not the current wallet schema counts as empty.
func (s server) loadWallet(userID int64) (wallet.Wallet, int64, error) {
	var raw string
	var version int64
	if err := s.db.QueryRow("SELECT version,data FROM wallets WHERE user_id=?", userID).Scan(&version, &raw); err != nil {
		return wallet.Wallet{}, 0, err
	}
	var w wallet.Wallet
	if json.Unmarshal([]byte(raw), &w) != nil || w.Schema != wallet.Schema {
		w = wallet.Empty()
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
		if !w.Valid() {
			return statusError{400, "数据未通过校验"}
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
