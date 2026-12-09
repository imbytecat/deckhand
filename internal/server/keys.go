package server

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// API keys let scripts and shortcuts act on one account's wallet.
// Only a SHA-256 hash is stored; the token itself is shown once, at creation.
const (
	keyPrefix = "dh_"
	keyLength = len(keyPrefix) + 64
	maxKeys   = 20
)

type apiKey struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Prefix   string `json:"prefix"`
	Created  int64  `json:"created"`
	LastUsed int64  `json:"lastUsed"`
}

func keyHash(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}

func (s server) listKeys(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	rows, err := s.db.Query("SELECT id,name,prefix,created,last_used FROM api_keys WHERE user_id=? ORDER BY id", a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	defer rows.Close()
	keys := []apiKey{}
	for rows.Next() {
		var k apiKey
		if err = rows.Scan(&k.ID, &k.Name, &k.Prefix, &k.Created, &k.LastUsed); err != nil {
			internal(w, err)
			return
		}
		keys = append(keys, k)
	}
	if err = rows.Err(); err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, keys)
}

func (s server) createKey(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	var input struct{ Name string }
	if !readBody(w, r, &input) {
		return
	}
	name := strings.TrimSpace(input.Name)
	if name == "" || utf8.RuneCountInString(name) > 40 {
		fail(w, 400, "密钥名称不能为空，最多 40 个字")
		return
	}
	var count int
	if err := s.db.QueryRow("SELECT count(*) FROM api_keys WHERE user_id=?", a.ID).Scan(&count); err != nil {
		internal(w, err)
		return
	}
	if count >= maxKeys {
		fail(w, 409, "密钥数量已达上限，请先撤销不用的密钥")
		return
	}
	var raw [32]byte
	rand.Read(raw[:])
	token := keyPrefix + hex.EncodeToString(raw[:])
	k := apiKey{Name: name, Prefix: token[:len(keyPrefix)+8], Created: time.Now().Unix()}
	err := s.db.QueryRow("INSERT INTO api_keys(user_id,name,prefix,hash,created) VALUES(?,?,?,?,?) RETURNING id", a.ID, k.Name, k.Prefix, keyHash(token), k.Created).Scan(&k.ID)
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 201, struct {
		apiKey
		Token string `json:"token"`
	}{k, token})
}

func (s server) deleteKey(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, 404, "找不到这个密钥")
		return
	}
	res, err := s.db.Exec("DELETE FROM api_keys WHERE id=? AND user_id=?", id, a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, 404, "找不到这个密钥")
		return
	}
	reply(w, 200, struct{}{})
}

// keyAccount resolves an API token to the account that owns it.
func (s server) keyAccount(w http.ResponseWriter, token string) (account, bool) {
	var a account
	var id int64
	err := errNoKey
	if len(token) == keyLength && strings.HasPrefix(token, keyPrefix) {
		err = s.db.QueryRow("SELECT k.id,a.id,a.email FROM api_keys k JOIN accounts a ON a.id=k.user_id WHERE k.hash=?", keyHash(token)).Scan(&id, &a.ID, &a.Email)
	}
	if errors.Is(err, sql.ErrNoRows) || errors.Is(err, errNoKey) {
		fail(w, 401, "API 密钥无效或已撤销")
		return a, false
	}
	if err != nil {
		internal(w, err)
		return a, false
	}
	if _, err = s.db.Exec("UPDATE api_keys SET last_used=? WHERE id=?", time.Now().Unix(), id); err != nil {
		internal(w, err)
		return a, false
	}
	return a, true
}

var errNoKey = errors.New("no api key")

// bearer reads the key from `Authorization: Bearer …`.
func bearer(r *http.Request) string {
	token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	return strings.TrimSpace(token)
}
