package server

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"deckhand/internal/mail"
	"deckhand/internal/wallet"
)

// A person in your split ledger can be linked to another account through a one-time invite
// link. Whoever opens the link and accepts it gets a read-only view of what you charged to that
// person and of their repayments. The link is the proof: emails are never trusted on their own,
// since nothing verifies that an account really owns its address. The data stays in your
// wallet; the member's view is projected from it on every read, and carries none of your own
// annotations: not the name you gave the person, not your repayment notes.

const inviteTTL = 7 * 24 * 60 * 60

type linkState struct {
	PersonID string `json:"personId"`
	// Email is where the invite was sent, if anywhere.
	Email    string `json:"email"`
	Accepted bool   `json:"accepted"`
	// Member is the account that accepted.
	Member string `json:"member"`
	// Expires is when the pending invite link stops working; 0 once accepted or when there is no live link.
	Expires int64 `json:"expires"`
}

func (s server) splitLinks(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	rows, err := s.db.Query(`SELECT l.person_id,l.email,l.member_id IS NOT NULL,COALESCE(m.email,''),COALESCE(i.expires,0)
	  FROM split_links l LEFT JOIN accounts m ON m.id=l.member_id LEFT JOIN split_invites i ON i.link_id=l.id AND i.expires>?
	  WHERE l.owner_id=? ORDER BY l.id`, time.Now().Unix(), a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	defer rows.Close()
	links := []linkState{}
	for rows.Next() {
		var l linkState
		if err = rows.Scan(&l.PersonID, &l.Email, &l.Accepted, &l.Member, &l.Expires); err != nil {
			internal(w, err)
			return
		}
		links = append(links, l)
	}
	if err = rows.Err(); err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, links)
}

// inviteMember creates a fresh invite link for one of your people, replacing any earlier link
// or accepted member. With an email address and working mail, the link is also emailed.
func (s server) inviteMember(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	var input struct{ Email string }
	if !readBody(w, r, &input) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	if email != "" && !validAddress(email) {
		fail(w, 400, "请输入有效的邮箱")
		return
	}
	if email == a.Email {
		fail(w, 400, "不能邀请自己的账号")
		return
	}
	doc, _, err := s.loadWallet(a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	person := r.PathValue("person")
	if !slices.ContainsFunc(doc.Split.People, func(p wallet.Person) bool { return p.ID == person }) {
		fail(w, 404, "找不到这个成员")
		return
	}
	token, hash := newToken()
	expires := time.Now().Unix() + inviteTTL
	tx, err := s.db.Begin()
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback()
	var id int64
	err = tx.QueryRow(`INSERT INTO split_links(owner_id,person_id,email,member_id,created) VALUES(?,?,?,NULL,?)
	  ON CONFLICT(owner_id,person_id) DO UPDATE SET email=excluded.email, member_id=NULL, created=excluded.created RETURNING id`,
		a.ID, person, email, time.Now().Unix()).Scan(&id)
	if err == nil {
		_, err = tx.Exec("DELETE FROM split_invites WHERE link_id=?", id)
	}
	if err == nil {
		_, err = tx.Exec("INSERT INTO split_invites(token,link_id,expires) VALUES(?,?,?)", hash, id, expires)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		internal(w, err)
		return
	}
	out := struct {
		linkState
		oneTimeLink
	}{linkState{PersonID: person, Email: email, Expires: expires}, oneTimeLink{}}
	cfg, err := s.settings()
	if err != nil {
		internal(w, err)
		return
	}
	path := "/invite/" + token
	if email != "" {
		out.oneTimeLink = s.deliverLink(r.Context(), cfg, path, mail.InviteEmail(cfg.SiteURL, email, a.Email, token))
	}
	// The owner can always pass the link on themselves.
	out.Path, out.URL = path, cfg.link(path)
	reply(w, 200, out)
}

// pendingInvite finds the link behind a live invite token.
func (s server) pendingInvite(token string) (link, owner int64, person string, err error) {
	sum := sha256.Sum256([]byte(token))
	err = s.db.QueryRow(`SELECT l.id,l.owner_id,l.person_id FROM split_invites i JOIN split_links l ON l.id=i.link_id
	  WHERE i.token=? AND i.expires>? AND l.member_id IS NULL`, sum[:], time.Now().Unix()).Scan(&link, &owner, &person)
	return
}

// inviteInfo tells whoever holds an invite link who sent it, before they sign in.
func (s server) inviteInfo(w http.ResponseWriter, r *http.Request) {
	_, owner, person, err := s.pendingInvite(r.PathValue("token"))
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 404, "邀请链接无效或已过期，请让对方重新生成")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	doc, _, err := s.loadWallet(owner)
	if err != nil {
		internal(w, err)
		return
	}
	var email string
	if !slices.ContainsFunc(doc.Split.People, func(p wallet.Person) bool { return p.ID == person }) || s.db.QueryRow("SELECT email FROM accounts WHERE id=?", owner).Scan(&email) != nil {
		fail(w, 404, "邀请链接无效或已过期，请让对方重新生成")
		return
	}
	reply(w, 200, invite{Owner: email})
}

// acceptInvite links the signed-in account to the inviting ledger and uses up the link.
func (s server) acceptInvite(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	link, owner, _, err := s.pendingInvite(r.PathValue("token"))
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 404, "邀请链接无效或已过期，请让对方重新生成")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if owner == a.ID {
		fail(w, 400, "这是你自己发出的邀请，请把链接发给对方")
		return
	}
	tx, err := s.db.Begin()
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback()
	res, err := tx.Exec("UPDATE split_links SET member_id=? WHERE id=? AND member_id IS NULL", a.ID, link)
	if err == nil {
		if n, _ := res.RowsAffected(); n == 0 {
			fail(w, 404, "邀请链接无效或已过期，请让对方重新生成")
			return
		}
		_, err = tx.Exec("DELETE FROM split_invites WHERE link_id=?", link)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, struct {
		ID int64 `json:"id"`
	}{link})
}

func (s server) unlinkMember(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	if _, err := s.db.Exec("DELETE FROM split_links WHERE owner_id=? AND person_id=?", a.ID, r.PathValue("person")); err != nil {
		internal(w, err)
		return
	}
	reply(w, 200, struct{}{})
}

// pruneLinks drops links to people that are no longer in the owner's wallet.
func (s server) pruneLinks(ownerID int64, doc wallet.Wallet) {
	ids := []any{ownerID}
	for _, p := range doc.Split.People {
		ids = append(ids, p.ID)
	}
	query := "DELETE FROM split_links WHERE owner_id=?"
	if len(ids) > 1 {
		query += " AND person_id NOT IN (?" + strings.Repeat(",?", len(ids)-2) + ")"
	}
	if _, err := s.db.Exec(query, ids...); err != nil {
		slog.Error("prune split links", "owner", ownerID, "err", err)
	}
}

type sharedCard struct {
	ID      string `json:"id"`
	Bank    string `json:"bank"`
	Name    string `json:"name"`
	Network string `json:"network"`
}

// sharedLedger is what a linked member sees: only their own shares and repayments, with the
// member always called memberID.
type sharedLedger struct {
	ID          int64               `json:"id"`
	Owner       string              `json:"owner"`
	Cards       []sharedCard        `json:"cards"`
	Expenses    []wallet.Expense    `json:"expenses"`
	Settlements []wallet.Settlement `json:"settlements"`
}

// memberID replaces the owner's id for the person in a projected ledger.
const memberID = "you"

type invite struct {
	Owner string `json:"owner"`
}

func project(doc wallet.Wallet, person string) sharedLedger {
	view := sharedLedger{Cards: []sharedCard{}, Expenses: []wallet.Expense{}, Settlements: []wallet.Settlement{}}
	used := map[string]bool{}
	for _, e := range doc.Expenses {
		i := slices.IndexFunc(e.Shares, func(s wallet.Share) bool { return s.PersonID == person })
		if i < 0 {
			continue
		}
		// Neither the API reference nor how the rest of the expense was split.
		e.Shares, e.Ref = []wallet.Share{{PersonID: memberID, Amount: e.Shares[i].Amount}}, ""
		view.Expenses = append(view.Expenses, e)
		used[e.CardID] = true
	}
	for _, c := range doc.Cards {
		if used[c.ID] {
			view.Cards = append(view.Cards, sharedCard{c.ID, c.Bank, c.Name, c.Network})
		}
	}
	for _, s := range doc.Split.Settlements {
		if s.PersonID == person {
			s.PersonID, s.Note = memberID, "" // repayment notes are the owner's own
			view.Settlements = append(view.Settlements, s)
		}
	}
	return view
}

// sharedWithMe lists the ledgers this account joined.
func (s server) sharedWithMe(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	rows, err := s.db.Query(`SELECT l.id,l.owner_id,o.email,l.person_id FROM split_links l JOIN accounts o ON o.id=l.owner_id
	  WHERE l.member_id=? ORDER BY l.id`, a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	type link struct {
		id, owner     int64
		email, person string
	}
	var links []link
	for rows.Next() {
		var l link
		if err = rows.Scan(&l.id, &l.owner, &l.email, &l.person); err != nil {
			rows.Close()
			internal(w, err)
			return
		}
		links = append(links, l)
	}
	rows.Close()
	shared := []sharedLedger{}
	for _, l := range links {
		doc, _, err := s.loadWallet(l.owner)
		if err != nil {
			internal(w, err)
			return
		}
		if !slices.ContainsFunc(doc.Split.People, func(p wallet.Person) bool { return p.ID == l.person }) {
			continue // the owner removed this person; the link is pruned on their next save
		}
		view := project(doc, l.person)
		view.ID, view.Owner = l.id, l.email
		shared = append(shared, view)
	}
	reply(w, 200, shared)
}

// leaveShared stops following a ledger you joined.
func (s server) leaveShared(w http.ResponseWriter, r *http.Request) {
	a, ok := s.current(w, r)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	res, err := s.db.Exec("DELETE FROM split_links WHERE id=? AND member_id=?", id, a.ID)
	if err != nil {
		internal(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, 404, "找不到这条分账关联")
		return
	}
	reply(w, 200, struct{}{})
}
