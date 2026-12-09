package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"deckhand/internal/store"
	"deckhand/internal/wallet"
)

func TestCurrentUserWallet(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "scope.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	openRegistration(t, db)
	handler := server{db: db, secure: true}.handler()
	call := func(method, path, body, tag string, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "https://example.test/api/"+path, bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			req.AddCookie(cookie)
		}
		if tag != "" {
			req.Header.Set("If-Match", tag)
		}
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s %s: %d, wanted %d: %s", method, path, res.Code, want, res.Body.String())
		}
		return res
	}
	const a = `{"email":"alice@example.test","password":"test-password"}`
	const b = `{"email":"bob@example.test","password":"test-password"}`
	eur := wallet.Empty()
	eur.HomeCurrency = "EUR"
	data := `{"data":` + mustJSON(t, eur) + "}"
	call("GET", "me/wallet", "", "", nil, 401)
	call("PUT", "me/wallet", data, "", nil, 401)
	call("GET", "fx", "", "", nil, 401)
	ar := call("POST", "register", a, "", nil, 200)
	br := call("POST", "register", b, "", nil, 200)
	ac, bc := ar.Result().Cookies()[0], br.Result().Cookies()[0]
	if !ac.Secure || !ac.HttpOnly || ac.SameSite != http.SameSiteLaxMode {
		t.Fatal("invalid session cookie")
	}
	at, bt := ar.Header().Get("ETag"), br.Header().Get("ETag")
	call("PUT", "me/wallet", data, "", ac, 428)
	call("PUT", "me/wallet", data, at, bc, 412)
	call("PUT", "me/wallet", data, bt, ac, 412)
	call("PUT", "me/wallet", data, at, ac, 200)
	call("PUT", "me/wallet", data, at, ac, 409)
	if !strings.Contains(call("GET", "me/wallet", "", "", ac, 200).Body.String(), "EUR") {
		t.Fatal("missing own change")
	}
	var other struct{ Data wallet.Wallet }
	if err = json.Unmarshal(call("GET", "me/wallet", "", "", bc, 200).Body.Bytes(), &other); err != nil || other.Data.HomeCurrency == "EUR" {
		t.Fatal("wallet isolation failed")
	}
	switched := call("POST", "login", b, "", ac, 200).Result().Cookies()[0]
	call("GET", "me/wallet", "", "", ac, 401)
	// The page still holds the first account's revision: the change must not land in the second.
	call("PUT", "me/wallet", data, at, switched, 412)
	call("POST", "logout", "", "", switched, 200)
	call("GET", "me/wallet", "", "", switched, 401)
	call("GET", "me/wallet", "", "", bc, 200)
}

func TestAuthRateLimit(t *testing.T) {
	h := server{}.handler()
	for i := 0; i < 31; i++ {
		path := "/api/login"
		if i%2 == 1 {
			path = "/api/register"
		}
		req := httptest.NewRequest("POST", path, strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		h.ServeHTTP(res, req)
		if i < 30 && res.Code != 400 || i == 30 && res.Code != 429 {
			t.Fatalf("attempt %d: %d", i, res.Code)
		}
	}
}
