package wallet

import (
	"errors"
	"slices"
	"strings"
)

// A perk is either a quota consumed over a period (lounge visits, ride credits),
// a goal reached by spending (fee waivers, welcome offers) or plain coverage info.
var (
	perkTypes = []string{"quota", "goal", "info"}
	perkIcons = []string{"lounge", "flight", "hotel", "dining", "ride", "travel", "insurance", "health", "gift", "cashback", "points", "fee", "shopping", "other"}
	cadences  = []string{"none", "month", "quarter", "half", "year"}
	anchors   = []string{"calendar", "card"}
)

type Cap struct {
	Count   int64  `json:"count"`
	Amount  int64  `json:"amount"`
	Cadence string `json:"cadence"`
}

type PerkSpec struct {
	Type     string `json:"type"`
	Name     string `json:"name"`
	Icon     string `json:"icon"`
	Count    int64  `json:"count"`
	Unit     string `json:"unit"`
	Amount   int64  `json:"amount"`
	Currency string `json:"currency"`
	Logic    string `json:"logic"`
	Cadence  string `json:"cadence"`
	Anchor   string `json:"anchor"`
	Cap      Cap    `json:"cap"`
	Auto     bool   `json:"auto"`
	// WaivesFee marks a goal whose completion waives the card's annual fee.
	WaivesFee bool   `json:"waivesFee"`
	MinSpend  int64  `json:"minSpend"`
	Value     int64  `json:"value"`
	Notes     string `json:"notes"`
	Source    string `json:"source"`
	Start     string `json:"start"`
	End       string `json:"end"`
}

type PerkLog struct {
	ID     string `json:"id"`
	Date   string `json:"date"`
	Count  int64  `json:"count"`
	Amount int64  `json:"amount"`
	Note   string `json:"note"`
	Done   bool   `json:"done"`
}

type Perk struct {
	PerkSpec
	ID       string    `json:"id"`
	CardIDs  []string  `json:"cardIds"`
	Excluded []string  `json:"excluded"`
	Logs     []PerkLog `json:"logs"`
}

type Source struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

type Template struct {
	Key        string     `json:"key"`
	Bank       string     `json:"bank"`
	Name       string     `json:"name"`
	Alias      string     `json:"alias"`
	Region     string     `json:"region"`
	Network    string     `json:"network"`
	Currencies []string   `json:"currencies"`
	Fee        *int64     `json:"fee"`
	FeeNote    string     `json:"feeNote"`
	Sources    []Source   `json:"sources"`
	Perks      []PerkSpec `json:"perks"`
}

// webLink is shown for a source link that is not a web address.
const webLink = "来源链接要以 http:// 或 https:// 开头"

// check covers a definition. Templates may leave the start date open; tracked perks may not.
func (s PerkSpec) check(currencies []string, template bool) error {
	// The form words the same two numbers by what the perk measures.
	count, amt, start := "次数", "金额", "生效日期"
	switch s.Type {
	case "quota":
		count, amt = "每期可用", "每期额度"
	case "goal":
		count, amt = "消费笔数", "消费金额"
	}
	if template {
		start = "活动开始"
	}
	if err := first(
		pick(slices.Contains(perkTypes, s.Type), "权益类型"),
		label("名称", s.Name, 240),
		pick(slices.Contains(perkIcons, s.Icon), "图标"),
		money(s.Count, count, false),
		money(s.Amount, amt, false),
		text("单位", s.Unit, 48),
		rule(s.Count == 0 || strings.TrimSpace(s.Unit) != "", "填了次数就要选单位"),
		rule(slices.Contains(currencies, s.Currency), "币种 "+s.Currency+" 不是适用卡片的结算币种，请重新选择币种"),
		pick(s.Logic == "any" || s.Logic == "all", "达标条件"),
		pick(slices.Contains(cadences, s.Cadence) && slices.Contains(anchors, s.Anchor), "周期"),
		rule(amount(s.Cap.Count) && amount(s.Cap.Amount) && slices.Contains(cadences, s.Cap.Cadence), "上限无效，请重新填写上限和上限周期"),
		money(s.MinSpend, "单笔至少", false),
		money(s.Value, "每次约值", false),
		text("条款与使用方式", s.Notes, 12000),
		rule(s.Source == "" || webURL(s.Source), webLink),
		rule(!s.WaivesFee || s.Type == "goal", "只有达标任务能免除年费"),
	); err != nil {
		return err
	}
	switch s.Type {
	case "quota":
		if (s.Count > 0) == (s.Amount > 0) {
			return errors.New("可用额度要填「每期可用」或「每期额度」中的一项，不能两项都填")
		}
	case "goal":
		if s.Count == 0 && s.Amount == 0 {
			return errors.New("达标任务至少要填「消费笔数」或「消费金额」")
		}
	case "info":
		if s.Count != 0 || s.Amount != 0 || s.Cap.Count != 0 || s.Cap.Amount != 0 {
			return errors.New("保障与服务不记次数或金额")
		}
	}
	return first(
		day(s.Start, start, template),
		day(s.End, "截止日期", true),
		rule(s.Start == "" || s.End == "" || s.End >= s.Start, "截止日期不能早于"+start),
	)
}

func (p Perk) check(cards map[string]Card) error {
	if err := first(
		rule(p.Excluded != nil && p.Logs != nil, incomplete),
		rule(len(p.CardIDs) > 0, "适用卡片至少选一张"),
		atMost(len(p.CardIDs), 50, "适用卡片", "张"),
		atMost(len(p.Excluded), 10000, "不计入的消费", "笔"),
		atMost(len(p.Logs), 5000, "使用记录", "条"),
	); err != nil {
		return err
	}
	var currencies []string
	for i, id := range p.CardIDs {
		card, ok := cards[id]
		if !ok || slices.Contains(p.CardIDs[:i], id) {
			return errors.New("适用卡片里有卡片不存在或重复选择")
		}
		currencies = append(currencies, card.Currencies...)
	}
	if err := p.PerkSpec.check(currencies, false); err != nil {
		return err
	}
	for _, id := range p.Excluded {
		if !keyPattern.MatchString(id) {
			return errors.New("不计入的消费记录无效，请刷新页面后再保存")
		}
	}
	// The form names a record's fields after what it is: a use of a quota, or progress added to a goal by hand.
	list, when, count, amt := "使用记录", "使用日期", "使用数量", "使用金额"
	if p.Type == "goal" {
		list, when, count, amt = "手动补记的记录", "补记日期", "补记笔数", "补记金额"
	}
	seen := map[string]bool{}
	for _, l := range p.Logs {
		date := when
		if l.Done {
			date = "兑现日期"
		}
		if err := first(
			rule(keyPattern.MatchString(l.ID) && !seen[l.ID], stale),
			day(l.Date, date, false),
			rule(l.Date >= p.Start && (p.End == "" || l.Date <= p.End), date+"不在这项权益的生效日期和截止日期之间"),
			money(l.Count, count, false),
			money(l.Amount, amt, false),
			text("备注", l.Note, 1200),
			rule(!l.Done || (l.Count == 0 && l.Amount == 0), "标记为已兑现的记录不能再填数量或金额"),
		); err != nil {
			return entry(list, l.Date, err)
		}
		seen[l.ID] = true
	}
	return nil
}

func (t Template) check() error {
	if err := first(
		rule(strings.HasPrefix(t.Key, "user-"), "模板标记无效，请刷新页面后再保存"),
		label("发卡银行", t.Bank, 180),
		label("卡片名称", t.Name, 240),
		text("俗称", t.Alias, 360),
		pick(regionOK(t.Region), "发卡地区"),
		pick(slices.Contains(networks, t.Network), "卡组织"),
		currencies(t.Currencies),
		money(feeOr(t.Fee), "标准年费", false),
		text("减免政策", t.FeeNote, 600),
		atMost(len(t.Sources), 100, "资料来源", "条"),
		atMost(len(t.Perks), 100, "权益", "项"),
	); err != nil {
		return err
	}
	for _, s := range t.Sources {
		if err := first(label("来源名称", s.Label, 400), rule(webURL(s.URL), webLink)); err != nil {
			return in(named("资料来源", s.Label), err)
		}
	}
	for _, p := range t.Perks {
		if err := p.check(t.Currencies, true); err != nil {
			return in(named("权益", p.Name), err)
		}
	}
	return nil
}
