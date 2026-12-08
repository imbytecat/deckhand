package server

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"deckhand/internal/store"
	"deckhand/internal/wallet"
	"deckhand/internal/wallet/wallettest"
)

func TestLinkedMembers(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "share.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	srv := httptest.NewServer(server{db: db}.handler())
	defer srv.Close()

	type session struct {
		c        *http.Client
		revision string
	}
	do := func(s *session, method, path, body string, want int) []byte {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if method == "PUT" && path == "/api/me/wallet" {
			req.Header.Set("If-Match", s.revision)
		}
		res, err := s.c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("%s %s: %d, want %d: %s", method, path, res.StatusCode, want, raw)
		}
		var env struct{ Revision string }
		if json.Unmarshal(raw, &env) == nil && env.Revision != "" {
			s.revision = env.Revision
		}
		return raw
	}
	visitor := func() *session { jar, _ := cookiejar.New(nil); return &session{c: &http.Client{Jar: jar}} }
	register := func(email, invite string, want int) *session {
		s := visitor()
		do(s, "POST", "/api/register", `{"email":"`+email+`","password":"test-password","invite":"`+invite+`"}`, want)
		return s
	}
	shared := func(s *session) []sharedLedger {
		var out []sharedLedger
		if err := json.Unmarshal(do(s, "GET", "/api/me/split/shared", "", 200), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	type issued struct {
		linkState
		Emailed   bool
		Path, URL string
	}
	var ownerSession *session
	link := func(body string) issued {
		t.Helper()
		var out issued
		raw := do(ownerSession, "PUT", "/api/me/split/links/fam", body, 200)
		if err := json.Unmarshal(raw, &out); err != nil || !strings.HasPrefix(out.Path, "/invite/") || out.Expires == 0 {
			t.Fatalf("invite %s", raw)
		}
		return out
	}

	ownerSession = register("owner@example.test", "", 200) // the first account may always sign up
	w := wallettest.Sample()
	w.Split.People[0].Name = "我起的备注名"
	w.Split.Settlements[0].Note = "微信转账-只给自己看"
	w.Expenses[0].Ref = "sms-secret"
	w.Expenses = append(w.Expenses, wallet.Expense{ID: "mine", CardID: "icbc", Name: "自己的消费", Date: "2026-11-22", From: "CNY", To: "CNY", Original: 100, Settled: 100, Rate: "1", RateDate: "2026-11-22", Source: "same"})
	do(ownerSession, "PUT", "/api/me/wallet", `{"data":`+mustJSON(t, w)+`}`, 200)

	do(ownerSession, "PUT", "/api/me/split/links/fam", `{"email":"owner@example.test"}`, 400)
	do(ownerSession, "PUT", "/api/me/split/links/nobody", `{"email":""}`, 404)
	do(ownerSession, "PUT", "/api/me/split/links/fam", `{"email":"not an email"}`, 400)
	first := link(`{"email":" Fam@Example.test "}`)
	if first.Email != "fam@example.test" || first.Emailed || first.URL != "" { // no mail and no site address in this test
		t.Fatalf("first invite %+v", first)
	}
	token := strings.TrimPrefix(first.Path, "/invite/")

	// Holding the link is what counts; an email address alone opens nothing.
	register("fam@example.test", "", 403)
	var info invite
	raw := do(visitor(), "GET", "/api/invites/"+token, "", 200)
	if err := json.Unmarshal(raw, &info); err != nil || info.Owner != "owner@example.test" || strings.Contains(string(raw), "我起的备注名") || strings.Contains(string(raw), "fam") {
		t.Fatalf("invite info %s %v", raw, err) // the name the owner uses for them stays private
	}
	do(visitor(), "GET", "/api/invites/not-a-token", "", 404)
	do(ownerSession, "POST", "/api/invites/"+token+"/accept", "", 400)

	// A new link replaces the old one.
	second := link(`{"email":""}`)
	do(visitor(), "GET", "/api/invites/"+token, "", 404)
	register("fam@example.test", token, 403)
	token = strings.TrimPrefix(second.Path, "/invite/")

	fam := register("fam@example.test", token, 200) // the invite lets her sign up while registration is closed
	if len(shared(fam)) != 0 {
		t.Fatal("ledger visible before accepting")
	}
	do(fam, "POST", "/api/invites/"+token+"/accept", "", 200)
	do(fam, "POST", "/api/invites/"+token+"/accept", "", 404)
	register("other@example.test", token, 403) // a used link opens nothing either
	v := shared(fam)
	if len(v) != 1 {
		t.Fatalf("accepted view %+v", v)
	}
	ledger := v[0]
	if len(ledger.Expenses) != 1 || ledger.Expenses[0].ID != "e1" || ledger.Expenses[0].Ref != "" || len(ledger.Expenses[0].Shares) != 1 ||
		ledger.Expenses[0].Shares[0].PersonID != memberID || len(ledger.Settlements) != 1 || ledger.Settlements[0].PersonID != memberID {
		t.Fatalf("projected ledger %+v", ledger)
	}
	for _, private := range []string{"8888", "sms-secret", "自己的消费", "我起的备注名", "只给自己看", `"fam"`, "+447700900123", "giffgaff"} {
		if raw := string(do(fam, "GET", "/api/me/split/shared", "", 200)); strings.Contains(raw, private) {
			t.Fatalf("member view exposes %q: %s", private, raw)
		}
	}
	var links []linkState
	if err := json.Unmarshal(do(ownerSession, "GET", "/api/me/split/links", "", 200), &links); err != nil || len(links) != 1 || !links[0].Accepted || links[0].Member != "fam@example.test" || links[0].Expires != 0 {
		t.Fatalf("owner links %+v %v", links, err)
	}

	// Removing the person from the owner's wallet ends the link.
	w.Split.People, w.Split.Settlements = []wallet.Person{}, []wallet.Settlement{}
	w.Expenses[0].Shares = nil
	do(ownerSession, "PUT", "/api/me/wallet", `{"data":`+mustJSON(t, w)+`}`, 200)
	if len(shared(fam)) != 0 {
		t.Fatal("link survived removing the person")
	}
	if raw := string(do(ownerSession, "GET", "/api/me/split/links", "", 200)); raw != "[]\n" {
		t.Fatalf("links not pruned: %s", raw)
	}

	// Either side can end a link.
	w = wallettest.Sample()
	do(ownerSession, "PUT", "/api/me/wallet", `{"data":`+mustJSON(t, w)+`}`, 200)
	token = strings.TrimPrefix(link(`{"email":""}`).Path, "/invite/")
	do(fam, "POST", "/api/invites/"+token+"/accept", "", 200)
	id := strconv.FormatInt(shared(fam)[0].ID, 10)
	do(ownerSession, "DELETE", "/api/me/split/shared/"+id, "", 404) // only the member can leave this way
	do(fam, "DELETE", "/api/me/split/shared/"+id, "", 200)
	token = strings.TrimPrefix(link(`{"email":""}`).Path, "/invite/")
	do(fam, "POST", "/api/invites/"+token+"/accept", "", 200)
	do(ownerSession, "DELETE", "/api/me/split/links/fam", "", 200)
	if len(shared(fam)) != 0 {
		t.Fatal("unlinked ledger still visible")
	}
}
