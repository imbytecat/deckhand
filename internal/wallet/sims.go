package wallet

import (
	"errors"
	"regexp"
	"slices"
)

// A SIM is a phone number on a physical SIM or an eSIM. Its keep rule says what the
// carrier needs to keep the number alive; its log records top-ups, plans, use and
// balance readings, from which the client derives deadlines and the balance.
var (
	simForms  = []string{"physical", "esim"}
	keepKinds = []string{"none", "cycle", "use", "validity"}
	simKinds  = []string{"topup", "plan", "use", "balance"}
	units     = []string{"day", "month"}
	e164      = regexp.MustCompile(`^\+[1-9][0-9]{6,14}$`)
	iccidForm = regexp.MustCompile(`^[0-9]{18,22}$`)
	iconRef   = regexp.MustCompile(`^(worldwide|[0-9]{3})/[a-z0-9][a-z0-9._-]{0,63}$`)
)

// Keep is a keep-alive rule:
//   - none: nothing to do (postpaid, or not worth tracking);
//   - cycle: Fee is charged every Every Units from Since, from the balance or the card CardID;
//   - use: one of the Counts log kinds is needed every Every Units, last done on Since;
//   - validity: the number stays valid until Until, or the date the newest log entry reports;
//     top-ups add Extend days (0: typed each time).
//
// Grace is how many days after the deadline the number can still be saved.
type Keep struct {
	Kind   string   `json:"kind"`
	Fee    int64    `json:"fee"`
	Every  int      `json:"every"`
	Unit   string   `json:"unit"`
	Since  string   `json:"since"`
	Until  string   `json:"until"`
	Extend int      `json:"extend"`
	Grace  int      `json:"grace"`
	Counts []string `json:"counts"`
	CardID string   `json:"cardId"`
}

type SimLog struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	Date string `json:"date"`
	// Amount is in the SIM's currency: credit added, plan price, cost of use, or the balance read.
	Amount      int64 `json:"amount"`
	FromBalance bool  `json:"fromBalance"`
	// ExpenseID is the card expense that paid for this entry.
	ExpenseID string   `json:"expenseId"`
	Name      string   `json:"name"`
	Start     string   `json:"start"`
	End       string   `json:"end"`
	Data      int64    `json:"data"`
	Regions   []string `json:"regions"`
	// Until is the validity the carrier reported with a top-up, a plan or a balance reading.
	Until string `json:"until"`
	Note  string `json:"note"`
}

type Sim struct {
	ID       string `json:"id"`
	Carrier  string `json:"carrier"`
	Name     string `json:"name"`
	Region   string `json:"region"`
	Number   string `json:"number"`
	Form     string `json:"form"`
	ICCID    string `json:"iccid"`
	Currency string `json:"currency"`
	Theme    string `json:"theme"`
	// Icon is a carrier icon, "<scope>/<name>" with scope an MCC or "worldwide", or empty to show the region flag.
	Icon string `json:"icon"`
	Keep Keep   `json:"keep"`
	// CardIDs are the cards that send verification codes to this number.
	CardIDs  []string `json:"cardIds"`
	Services []string `json:"services"`
	Device   string   `json:"device"`
	Note     string   `json:"note"`
	Closed   string   `json:"closed"`
	Logs     []SimLog `json:"logs"`
}

// logKinds are what the app calls each kind of log entry.
var logKinds = map[string]string{"topup": "充值", "plan": "套餐", "use": "使用", "balance": "余额"}

// keepBad covers a rule whose fields do not fit its kind, which only a page that is out of date can send.
const keepBad = "保号规则无效，请重新选择保号方式后再保存"

// check requires the fields a kind uses and zero values for the rest: anything else means the page
// that saved the rule is out of date, so it is reported as the rule being invalid.
func (k Keep) check(cards map[string]Card) error {
	every := "最长间隔"
	if k.Kind == "cycle" {
		every = "扣费周期"
	}
	period := rule(k.Every >= 1 && ((k.Unit == "day" && k.Every <= 1100) || (k.Unit == "month" && k.Every <= 36)), every+"应在 1–1100 天或 1–36 个月之间")
	if err := first(
		rule(slices.Contains(keepKinds, k.Kind) && slices.Contains(units, k.Unit) && k.Counts != nil, keepBad),
		rule(k.Grace >= 0 && k.Grace <= 400, "宽限期应在 0–400 天之间"),
		rule(k.Extend >= 0 && k.Extend <= 1100, "每次充值延长应在 0–1100 天之间"),
	); err != nil {
		return err
	}
	switch k.Kind {
	case "none":
		return rule(k.Fee == 0 && k.Every == 0 && k.Since == "" && k.Until == "" && k.Extend == 0 && k.Grace == 0 && len(k.Counts) == 0 && k.CardID == "", keepBad)
	case "cycle":
		_, card := cards[k.CardID]
		return first(
			money(k.Fee, "每期费用", true),
			period,
			day(k.Since, "最近一次扣费", false),
			rule(k.CardID == "" || card, "「扣费方式」选的信用卡不存在，请重新选择"),
			rule(k.Until == "" && k.Extend == 0 && len(k.Counts) == 0, keepBad),
		)
	case "use":
		return first(
			counts(k.Counts),
			period,
			day(k.Since, "上次使用", false),
			rule(k.Fee == 0 && k.Until == "" && k.Extend == 0 && k.CardID == "", keepBad),
		)
	default: // validity
		return first(
			day(k.Until, "有效期至", false),
			rule(k.Fee == 0 && k.Every == 0 && k.Since == "" && len(k.Counts) == 0 && k.CardID == "", keepBad),
		)
	}
}

// counts is what a use rule accepts as use: one to three distinct kinds, never a balance reading.
func counts(kinds []string) error {
	if len(kinds) == 0 {
		return errors.New("算作使用至少要选一项")
	}
	for i, c := range kinds {
		if !slices.Contains(simKinds[:3], c) || slices.Contains(kinds[:i], c) {
			return errors.New("算作使用无效，请重新选择")
		}
	}
	return nil
}

// check covers one entry on its own; Validate makes sure an expense pays for one entry at most.
func (l SimLog) check(expenses map[string]bool) error {
	name, price, when, until := "说明", "金额", "日期", "新有效期至"
	switch l.Kind {
	case "topup":
		price = "充值金额"
	case "plan":
		name, price, when = "套餐名称", "套餐价格", "购买日期"
	case "use":
		price = "本次花费"
	case "balance":
		price, when, until = "当前余额", "查询日期", "有效期至"
	}
	if err := first(
		rule(l.Regions != nil, incomplete),
		rule(slices.Contains(simKinds, l.Kind), "记录类型无效，请刷新页面后再保存"),
		day(l.Date, when, false),
		money(l.Amount, price, false),
		text(name, l.Name, 120),
		text("备注", l.Note, 600),
		// A reported validity can only be read on or after the day of the entry.
		day(l.Until, until, true),
		rule(l.Until == "" || l.Until >= l.Date, until+"不能早于这条记录的日期"),
		rule(l.ExpenseID == "" || expenses[l.ExpenseID], "付款的信用卡消费已被删除，请重新选择付款方式"),
		rule(l.ExpenseID == "" || !l.FromBalance, "不能同时从余额和信用卡付款"),
		rule(l.Kind == "plan" || (l.Start == "" && l.End == "" && l.Data == 0 && len(l.Regions) == 0), "只有套餐能填生效日期、到期日期、流量和覆盖地区"),
	); err != nil {
		return err
	}
	switch l.Kind {
	case "topup":
		return first(
			rule(l.Amount > 0, "充值金额要大于 0"),
			rule(!l.FromBalance, "充值不能从余额付款"),
		)
	case "plan":
		if err := first(
			label("套餐名称", l.Name, 120),
			day(l.Start, "生效日期", false),
			day(l.End, "到期日期", true),
			rule(l.End == "" || l.End >= l.Start, "到期日期不能早于生效日期"),
			rule(l.Data >= 0 && l.Data <= 100_000_000, "流量要填 0 到 1 亿 MB 之间的数字"),
			atMost(len(l.Regions), 300, "覆盖地区", "个"),
		); err != nil {
			return err
		}
		for i, r := range l.Regions {
			if !regionOK(r) || slices.Contains(l.Regions[:i], r) {
				return errors.New("覆盖地区 " + r + " 无效或重复，请重新选择")
			}
		}
	case "use":
		// Use costs come out of the balance or are free; validity changes come with top-ups and plans.
		return first(
			rule(l.ExpenseID == "", "使用的花费只能从余额扣，不能用信用卡付"),
			rule(l.Until == "", "使用不会改变有效期，有效期要随充值或套餐记录"),
		)
	case "balance":
		return rule(!l.FromBalance && l.ExpenseID == "", "余额读数没有付款方式")
	}
	return nil
}

// check covers the number itself; Validate checks its log entries.
func (s Sim) check(cards map[string]Card) error {
	if err := first(
		rule(s.CardIDs != nil && s.Services != nil && s.Logs != nil, incomplete),
		label("运营商", s.Carrier, 120),
		text("备注名", s.Name, 120),
		pick(regionOK(s.Region), "号码所属地区"),
		rule(s.Number == "" || e164.MatchString(s.Number), "手机号码要以 + 和国家代码开头，例如 +447700900123"),
		pick(slices.Contains(simForms, s.Form), "卡的形态"),
		rule(s.ICCID == "" || iccidForm.MatchString(s.ICCID), "SIM 卡编号（ICCID）应为 18–22 位数字"),
		pick(UnitOK(s.Currency), "余额币种"),
		pick(slices.Contains(themes, s.Theme), "配色"),
		pick(s.Icon == "" || IconOK(s.Icon), "图标"),
		s.Keep.check(cards),
		text("所在设备", s.Device, 120),
		text("备注", s.Note, 1200),
		day(s.Closed, "停用日期", true),
		atMost(len(s.CardIDs), 50, "用这个号码收验证码的信用卡", "张"),
		atMost(len(s.Services), 30, "其他绑定的账户", "个"),
		atMost(len(s.Logs), 2000, "记录", "条"),
	); err != nil {
		return err
	}
	for i, id := range s.CardIDs {
		if _, ok := cards[id]; !ok || slices.Contains(s.CardIDs[:i], id) {
			return errors.New("「用这个号码收验证码的信用卡」里有卡片不存在或重复选择")
		}
	}
	for i, name := range s.Services {
		if err := first(
			label("其他绑定的账户", name, 80),
			rule(!slices.Contains(s.Services[:i], name), "其他绑定的账户「"+name+"」重复了"),
		); err != nil {
			return err
		}
	}
	return nil
}

// IconOK reports whether ref is a well-formed carrier icon reference such as "234/giffgaff".
func IconOK(ref string) bool { return iconRef.MatchString(ref) }
