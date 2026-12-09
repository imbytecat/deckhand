import { daysUntil, indexFrom, nthDate, shiftDays, today, type ISODate } from '@/lib/dates'
import { money } from '@/lib/money'
import { modify, uid, type Cadence, type Card, type Expense, type Perk, type PerkIcon, type PerkLog, type PerkSpec, type PerkType, type Wallet } from './model'

type Period = { start: ISODate; end: ISODate }

const cadenceMonths: Record<Exclude<Cadence, 'none'>, number> = { month: 1, quarter: 3, half: 6, year: 12 }
export const cadenceName: Record<Cadence, string> = { none: '一次性', month: '每月', quarter: '每季', half: '每半年', year: '每年' }
/** What each kind of perk is called, in full and in a word. */
export const perkTypeName: Record<PerkType, { full: string; short: string }> = {
  quota: { full: '可用额度', short: '额度' },
  goal: { full: '达标任务', short: '任务' },
  info: { full: '保障与服务', short: '服务' },
}

const periodName: Record<Cadence, string> = { none: '活动期', month: '本月', quarter: '本季', half: '本半年', year: '本年' }

/**
 * The period containing `on` for a cadence repeating from `anchor`.
 * Each boundary is computed from the anchor, so a 31st anchor stays on month ends.
 */
export function periodAt(anchor: ISODate, cadence: Cadence, on: ISODate): Period | null {
  if (cadence === 'none') return null
  const step = { every: cadenceMonths[cadence], unit: 'month' } as const
  const k = indexFrom(anchor, step, on, true) - 1
  return { start: nthDate(anchor, k, step), end: shiftDays(nthDate(anchor, k + 1, step), -1) }
}

/** Calendar periods align to January 1; card periods to the first linked card's anniversary. */
function anchorOf(perk: Pick<Perk, 'anchor' | 'cardIds' | 'start'>, cards: Card[]): ISODate {
  if (perk.anchor === 'calendar') return '2000-01-01'
  const card = cards.find((c) => perk.cardIds.includes(c.id) && c.anniversary)
  return card?.anniversary || perk.start
}

type PerkWindow = Period & { state: 'upcoming' | 'active' | 'ended' }

/** The current period clipped to the perk's own start and end dates. `end` is '' when open. */
function windowOf(perk: Perk, cards: Card[], on: ISODate = today()): PerkWindow {
  const state = on < perk.start ? 'upcoming' : perk.end && on > perk.end ? 'ended' : 'active'
  const at = state === 'upcoming' ? perk.start : state === 'ended' ? perk.end : on
  const p = periodAt(anchorOf(perk, cards), perk.cadence, at)
  const start = p && p.start > perk.start ? p.start : perk.start
  const end = p ? (perk.end && perk.end < p.end ? perk.end : p.end) : perk.end
  return { state, start, end }
}

/** Spend of an expense in the perk's currency, or null if neither side matches. */
export function spendIn(e: Expense, currency: string): number | null {
  return e.to === currency ? e.settled : e.from === currency ? e.original : null
}

const within = (date: ISODate, p: Period) => date >= p.start && (!p.end || date <= p.end)
/** The perk's own log entries inside a period, up to `on`. */
const logsIn = (perk: Perk, p: Period, on: ISODate) => perk.logs.filter((l) => within(l.date, p) && l.date <= on)
/** What a log entry uses of the allowance: its count, or its amount for a perk measured in money. */
const logUse = (perk: Perk, l: PerkLog) => (perk.count > 0 ? l.count : l.amount)
/** What a log entry delivered: the rough value of each use, or the amount itself. */
const logValue = (perk: Perk, l: PerkLog) => (perk.count > 0 ? l.count * perk.value : l.amount)

export type Progress = {
  window: PerkWindow
  /** Used (quota) or achieved (goal) in the current window. */
  count: number
  amount: number
  /** goal + auto: expenses counted toward this window. */
  counted: Expense[]
  /** goal + auto: expenses in the window the user left out. */
  excluded: Expense[]
  /** goal + auto: expenses whose currency could not be matched. */
  unpriced: number
  done: boolean
  /** quota: what is left after both the period limit and the cap. */
  left: number
  exhausted: boolean
  /** goal: remaining gap per target. */
  need: { count: number; amount: number }
  reached: boolean
  cap: { used: number; limit: number; period: Period } | null
  /** Next reset date, when the perk repeats. */
  resets: ISODate
  daysLeft: number | null
  /** Rough value captured in this window (quota only). */
  value: number
}

export function progress(perk: Perk, wallet: Pick<Wallet, 'cards' | 'expenses'>, on: ISODate = today()): Progress {
  const window = windowOf(perk, wallet.cards, on)
  const live = { start: window.start, end: window.end && window.end < on ? window.end : on }
  const logs = logsIn(perk, live, on)
  let count = logs.reduce((n, l) => n + l.count, 0)
  let amount = logs.reduce((n, l) => n + l.amount, 0)
  const done = logs.some((l) => l.done)

  const counted: Expense[] = []
  const excluded: Expense[] = []
  let unpriced = 0
  if (perk.type === 'goal' && perk.auto && window.state !== 'upcoming') {
    for (const e of wallet.expenses) {
      if (!perk.cardIds.includes(e.cardId) || !within(e.date, live)) continue
      if (perk.excluded.includes(e.id)) {
        excluded.push(e)
        continue
      }
      const spend = spendIn(e, perk.currency)
      if (spend === null) {
        unpriced += 1
        if (perk.minSpend) continue
      } else if (spend < perk.minSpend) continue
      counted.push(e)
      count += 1
      amount += spend ?? 0
    }
  }

  const byCount = perk.count > 0
  let cap: Progress['cap'] = null
  let left = 0
  if (perk.type === 'quota') {
    const limit = byCount ? perk.count : perk.amount
    left = limit - (byCount ? count : amount)
    const capLimit = byCount ? perk.cap.count : perk.cap.amount
    if (capLimit > 0) {
      const p = periodAt(anchorOf(perk, wallet.cards), perk.cap.cadence, on) ?? { start: perk.start, end: perk.end }
      const used = logsIn(perk, p, on).reduce((n, l) => n + logUse(perk, l), 0)
      cap = { used, limit: capLimit, period: p }
      left = Math.min(left, capLimit - used)
    }
    left = Math.max(0, left)
  }

  const checks = [
    ...(perk.count ? [count >= perk.count] : []),
    ...(perk.amount ? [amount >= perk.amount] : []),
  ]
  const reached = perk.type === 'goal' && checks.length > 0 && (perk.logic === 'all' ? checks.every(Boolean) : checks.some(Boolean))
  const repeats = perk.cadence !== 'none' && (!perk.end || window.end < perk.end)
  return {
    window,
    count,
    amount,
    counted,
    excluded,
    unpriced,
    done,
    left,
    exhausted: perk.type === 'quota' && left <= 0,
    need: { count: Math.max(0, perk.count - count), amount: Math.max(0, perk.amount - amount) },
    reached,
    cap,
    resets: repeats ? shiftDays(window.end, 1) : '',
    daysLeft: window.end ? daysUntil(window.end, on) : null,
    value: perk.type === 'quota' ? logs.reduce((n, l) => n + logValue(perk, l), 0) : 0,
  }
}

export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'muted'
export type Status = { label: string; tone: Tone }

export function measure(perk: Pick<PerkSpec, 'count' | 'unit' | 'amount' | 'currency'>, n: number, byCount = perk.count > 0) {
  return byCount ? `${n} ${perk.unit}` : money(n, perk.currency, { trim: true })
}

/** One short status line for lists and badges. */
export function statusOf(perk: Perk, p: Progress): Status {
  if (p.window.state === 'upcoming') return { label: '未开始', tone: 'muted' }
  if (perk.type === 'info') return p.window.state === 'ended' ? { label: '已结束', tone: 'muted' } : { label: '可用', tone: 'ok' }
  if (perk.type === 'goal') {
    if (p.done) return { label: '已兑现', tone: 'ok' }
    if (p.reached) return { label: '已达标 · 待兑现', tone: 'info' }
    if (p.window.state === 'ended') return { label: '未达标', tone: 'danger' }
    return p.daysLeft !== null && p.daysLeft <= 30 ? { label: '即将截止', tone: 'warn' } : { label: '进行中', tone: 'muted' }
  }
  if (p.window.state === 'ended') return { label: '已结束', tone: 'muted' }
  if (p.exhausted) return { label: p.resets ? `${periodName[perk.cadence]}已用完` : '已用完', tone: 'muted' }
  return p.daysLeft !== null && p.daysLeft <= 14 ? { label: p.resets ? '即将清零' : '即将到期', tone: 'warn' } : { label: '可用', tone: 'ok' }
}

/** “还差 6 笔 或 ¥3,800” */
export function needText(perk: PerkSpec, p: Progress) {
  const parts = [
    ...(perk.count ? [`${p.need.count} ${perk.unit}`] : []),
    ...(perk.amount ? [money(p.need.amount, perk.currency, { trim: true })] : []),
  ]
  return '还差 ' + parts.join(perk.logic === 'all' ? ' 和 ' : ' 或 ')
}

/** “15 笔 或 ¥10,000 · 每年（用卡年度）” */
export function ruleText(perk: PerkSpec) {
  const target =
    perk.type === 'info'
      ? ''
      : [
          ...(perk.count ? [`${perk.count} ${perk.unit}`] : []),
          ...(perk.amount ? [money(perk.amount, perk.currency, { trim: true })] : []),
        ].join(perk.logic === 'all' ? ' 且 ' : ' 或 ')
  const when =
    perk.cadence === 'none' ? '' : cadenceName[perk.cadence] + (perk.anchor === 'card' && perk.cadence !== 'month' ? '（用卡年度）' : '')
  const capText =
    perk.type === 'quota' && (perk.cap.count || perk.cap.amount)
      ? `${perk.cap.cadence === 'none' ? '累计' : cadenceName[perk.cap.cadence]}最多 ${measure(perk, perk.cap.count || perk.cap.amount, perk.cap.count > 0)}`
      : ''
  return [when && target ? `${when} ${target}` : when || target, capText].filter(Boolean).join(' · ')
}

const iconRules: [RegExp, PerkIcon][] = [
  [/年费|annual fee/i, 'fee'],
  [/贵宾|休息室|lounge|priority pass/i, 'lounge'],
  [/延误|航延|险|保障|理赔|救援|盗|insurance|protection/i, 'insurance'],
  [/机票|航班|航空|里程|flight|airline|mile/i, 'flight'],
  [/酒店|住宿|房晚|房券|万豪|希尔顿|洲际|凯悦|hotel|marriott|hilton/i, 'hotel'],
  [/餐|饮|咖啡|下午茶|dining|restaurant|coffee/i, 'dining'],
  [/接送|打车|网约|出租|代驾|停车|洗车|uber|lyft|taxi|ride/i, 'ride'],
  [/医|体检|健康|齿|陪诊|health|medical/i, 'health'],
  [/旅行|出行|签证|travel|trip/i, 'travel'],
  [/礼|首刷|迎新|新户|奖赏|bonus|welcome|gift/i, 'gift'],
  [/返现|返利|立减|抵扣|报销|cash ?back|credit|statement/i, 'cashback'],
  [/积分|会籍|定级|points|status|tier/i, 'points'],
  [/购物|超市|电商|商城|shopping|store/i, 'shopping'],
]
export function suggestIcon(name: string): PerkIcon {
  return iconRules.find(([re]) => re.test(name))?.[1] ?? 'other'
}

type Row = { perk: Perk; p: Progress }
const rank = ({ perk, p }: Row) =>
  p.window.state !== 'active' ? 3 : (perk.type === 'quota' && p.exhausted) || (perk.type === 'goal' && p.done) ? 2 : perk.type === 'goal' && p.reached ? 0 : 1
const byRank = (a: Row, b: Row) => rank(a) - rank(b) || (a.p.daysLeft ?? 9999) - (b.p.daysLeft ?? 9999) || a.perk.name.localeCompare(b.perk.name)

/** The perks, those that need attention first; progress is worked out once per perk. */
export function perksByUrgency(w: Pick<Wallet, 'cards' | 'expenses'>, perks: Perk[]): Perk[] {
  return perks.map((perk) => ({ perk, p: progress(perk, w) })).sort(byRank).map((r) => r.perk)
}

/**
 * What can be acted on now: quotas that still have something left and goals that are neither reached nor
 * redeemed (the ones labelled “进行中”), plus every running quota and goal, most urgent first.
 */
export function perkSummary(w: Pick<Wallet, 'cards' | 'expenses' | 'perks'>, on: ISODate = today()) {
  const live = w.perks
    .filter((perk) => perk.type !== 'info')
    .map((perk) => ({ perk, p: progress(perk, w, on) }))
    .filter((r) => r.p.window.state === 'active')
  return {
    usable: live.filter((r) => r.perk.type === 'quota' && !r.p.exhausted).length,
    running: live.filter((r) => r.perk.type === 'goal' && !r.p.reached && !r.p.done).length,
    urgent: live.sort(byRank).map((r) => r.perk),
  }
}

/** How many log entries fall outside a new validity period, which the perk could not keep. */
export const logsOutside = (perk: Perk, start: ISODate, end: ISODate) => perk.logs.filter((l) => l.date < start || (end && l.date > end)).length

/** Adds a log entry to a perk. */
export const addPerkLog = (w: Wallet, perkId: string, log: PerkLog): Wallet => ({ ...w, perks: modify(w.perks, perkId, (p) => ({ ...p, logs: [...p.logs, log] })) })
/** One use of a perk today: the one-click “用 1”. */
export const recordUse = (w: Wallet, perkId: string): Wallet =>
  addPerkLog(w, perkId, { id: uid(), date: today(), count: 1, amount: 0, note: '', done: false })

/** The card year containing `on`: from the card's anniversary, or the calendar year without one. */
function cardYear(card: Pick<Card, 'anniversary'>, on: ISODate = today()): Period {
  return periodAt(card.anniversary || '2000-01-01', 'year', on)!
}

/** Rough value a card's quota perks delivered this card year, in the card's primary currency. */
export function yearValue(card: Card, perks: Perk[], on: ISODate = today()) {
  const period = cardYear(card, on)
  let value = 0
  for (const p of perks) {
    if (p.type !== 'quota' || !p.cardIds.includes(card.id) || p.currency !== card.currencies[0]) continue
    for (const l of logsIn(p, period, on)) value += logValue(p, l)
  }
  return { period, value }
}
