import { daysUntil, formatShort, indexFrom, isISODate, nthDate, shiftDays, today, type ISODate, type Step } from '@/lib/dates'
import { money } from '@/lib/money'
import { expenseFrom, newestFirst, type Booking, type Expense, type Keep, type KeepKind, type Sim, type SimLog, type SimLogKind, type Wallet } from './model'
import type { Status } from './perks'

type Countable = Keep['counts'][number]

const keepKindName: Record<KeepKind, string> = { none: '无需保号', cycle: '周期扣费', use: '定期使用', validity: '有效期' }
export const logKindName: Record<SimLogKind, string> = { topup: '充值', plan: '套餐', use: '使用', balance: '余额' }
const verb: Record<Countable, string> = { use: '使用', topup: '充值', plan: '买套餐' }
const action: Record<Countable, string> = { use: '用一次', topup: '充值', plan: '买套餐' }

/** Generic keep-alive rules to start from; every field stays editable. */
export const keepPresets: { name: string; hint: string; keep: Pick<Keep, 'kind' | 'every' | 'unit' | 'counts'> }[] = [
  { name: '无需保号', hint: '后付费，或不打算长期保留', keep: { kind: 'none', every: 0, unit: 'day', counts: [] } },
  { name: '每月扣月租', hint: '每月从余额或信用卡扣固定月费', keep: { kind: 'cycle', every: 1, unit: 'month', counts: [] } },
  { name: '每 30 天扣费', hint: '按 30 天周期扣费，例如 Ultra Mobile PayGo', keep: { kind: 'cycle', every: 30, unit: 'day', counts: [] } },
  { name: '半年用一次', hint: '6 个月内要有一次计费使用，例如 giffgaff', keep: { kind: 'use', every: 6, unit: 'month', counts: ['use', 'topup', 'plan'] } },
  { name: '每年买套餐', hint: '365 天内要买一次套餐，充值不算，例如 Club SIM', keep: { kind: 'use', every: 365, unit: 'day', counts: ['plan'] } },
  { name: '有效期制', hint: '充值延长有效期，过期后还有宽限期，例如 CelcomDigi', keep: { kind: 'validity', every: 0, unit: 'day', counts: [] } },
]

/** Carrier names offered while typing; any other name works too. */
export const carriers = [
  'giffgaff', 'Ultra Mobile', 'Club SIM', 'CelcomDigi', 'csl', '1O1O', '3HK', '中国移动香港', 'SmarTone', 'hahaSIM', 'Lebara',
  'Lycamobile', 'Vodafone', 'EE', 'Three', 'O2', 'Tello', 'Mint Mobile', 'US Mobile', 'Red Pocket', 'T-Mobile', 'Google Fi',
  'povo', 'Hotlink', 'Maxis', 'Singtel', 'Saily',
]

export const simLabel = (sim: Pick<Sim, 'carrier' | 'name'>) => [sim.carrier, sim.name].filter(Boolean).join(' ')

/** `5 GB`, `500 MB`; '' when the plan has no data. */
export const dataText = (mb: number) => (!mb ? '' : mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`)

/** `每月` `每年` `每 30 天` `每 6 个月` */
function everyText({ every, unit }: Step) {
  if (unit === 'day') return `每 ${every} 天`
  return every === 1 ? '每月' : every === 12 ? '每年' : `每 ${every} 个月`
}

const either = (words: string[]) => (words.length < 2 ? words.join('') : words.slice(0, -1).join('、') + '或' + words.at(-1))

/** One line describing the rule, e.g. `每 30 天扣 $3 · 从余额扣 · 宽限 30 天`. */
export function keepText(keep: Keep, currency: string) {
  const grace = keep.grace ? ` · 宽限期 ${keep.grace} 天` : ''
  switch (keep.kind) {
    case 'none':
      return keepKindName.none
    case 'cycle':
      return `${everyText(keep)}扣 ${money(keep.fee, currency, { trim: true })} · ${keep.cardId ? '信用卡自动扣' : '从余额扣'}${grace}`
    case 'use':
      return `${everyText(keep)}内至少${either(keep.counts.map((c) => verb[c]))}一次${grace}`
    case 'validity':
      return `有效期制${keep.extend ? ` · 每次充值延长 ${keep.extend} 天` : ''}${grace}`
  }
}

/** Whether a rule has everything its dates are computed from; drafts in a form may not yet. */
function complete(keep: Keep) {
  if (keep.kind === 'validity') return isISODate(keep.until)
  if (keep.kind === 'none') return true
  return keep.every >= 1 && isISODate(keep.since) && (keep.kind === 'use' ? keep.counts.length > 0 : keep.fee > 0)
}

export type SimBalance = {
  /** Minor units in the SIM's currency; null until a top-up or a balance reading. */
  amount: number | null
  /** Spending ran past the tracked balance; a fresh reading settles it. */
  uncertain: boolean
  /** cycle from the balance: the charge that failed and is still owed. */
  unpaid: ISODate | null
  /** cycle from the balance: the n-th upcoming charge, 0 being the next. */
  upcoming: ((n: number) => ISODate) | null
}

/** Replays the log up to `on`, taking a cycle fee from the balance on each charge date. */
export function simLedger(sim: Sim, on: ISODate = today()): SimBalance {
  const { keep } = sim
  const charging = keep.kind === 'cycle' && !keep.cardId && complete(keep)
  let anchor = keep.since
  let k = 0
  let amount: number | null = null
  let uncertain = false
  let unpaid: ISODate | null = null

  // Takes the fee on every charge date before `until` (or on it, when `inclusive`) until the balance runs short.
  const charge = (until: ISODate, inclusive: boolean) => {
    if (!charging || amount === null || unpaid) return
    for (let d = nthDate(anchor, k, keep); inclusive ? d <= until : d < until; d = nthDate(anchor, ++k, keep)) {
      if (amount < keep.fee) {
        unpaid = d
        return
      }
      amount -= keep.fee
    }
  }
  // A charge that failed is taken as soon as the balance covers it, and the cycle restarts from that day.
  const settle = (date: ISODate) => {
    if (unpaid && amount !== null && amount >= keep.fee) {
      amount -= keep.fee
      anchor = date
      k = 1
      unpaid = null
    }
  }

  // Entries on the same day apply in the order they were recorded (the sort is stable). The day's charge
  // comes out before the first spending or reading that day; a top-up recorded before them can still pay it.
  const entries = sim.logs.filter((l) => l.date <= on).sort((a, b) => a.date.localeCompare(b.date))
  for (const l of entries) {
    charge(l.date, l.kind !== 'topup')
    if (l.kind === 'topup') {
      // The balance becomes known with the first top-up; that day's charge comes out of it.
      if (amount === null && charging) k = indexFrom(anchor, keep, l.date, false)
      amount = (amount ?? 0) + l.amount
      settle(l.date)
    } else if (l.kind === 'balance') {
      // A reading is what was left at the end of the day, after any charge.
      if (amount === null && charging) k = indexFrom(anchor, keep, l.date, true)
      amount = l.amount
      uncertain = false
      if (unpaid && amount >= keep.fee) {
        anchor = l.date
        k = 1
        unpaid = null
      }
    } else if (l.fromBalance && amount !== null) {
      if (l.amount > amount) uncertain = true
      amount = Math.max(0, amount - l.amount)
    }
  }
  charge(on, true)

  let upcoming: SimBalance['upcoming'] = null
  if (charging && !unpaid) {
    const base = amount === null ? indexFrom(anchor, keep, on, false) : k
    const from = anchor
    upcoming = (n) => nthDate(from, base + n, keep)
  }
  return { amount, uncertain, unpaid, upcoming }
}

/**
 * The validity the carrier last reported as of `on`: the newest entry that records one (a top-up, a plan
 * or a reading), else the rule's starting date. A newer report replaces an older one even when it is earlier.
 */
function validity(sim: Sim, on: ISODate) {
  return newestFirst(sim.logs).find((l) => l.until && l.date <= on)?.until ?? sim.keep.until
}

/** The validity a top-up on `date` gives when the rule adds a fixed number of days; '' when it has to be typed. */
export function nextValidity(sim: Sim, date: ISODate): ISODate {
  if (sim.keep.kind !== 'validity' || !sim.keep.extend) return ''
  const current = validity(sim, date)
  return shiftDays(current > date ? current : date, sim.keep.extend)
}

/**
 * closed   — given up
 * none     — no rule to follow
 * auto     — a card pays the cycle fee; nothing to watch
 * unknown  — the cycle fee comes from a balance that was never recorded
 * ok / due — the deadline is more than 30 days away / within 30 days
 * grace    — past the deadline, still within the grace period
 * lost     — past the grace period
 */
type KeepPhase = 'closed' | 'none' | 'auto' | 'unknown' | 'ok' | 'due' | 'grace' | 'lost'
export type KeepState = {
  phase: KeepPhase
  /** The day by which something must be done to keep the number. */
  deadline: ISODate | null
  /** The deadline plus the grace period; after it the number is likely gone. */
  lost: ISODate | null
  /** Days from `on` to the deadline; negative once it has passed. */
  days: number | null
  /** cycle: the next charge, to the card or the balance. */
  next: ISODate | null
  /** cycle from the balance: how many more charges the balance covers. */
  covered: number | null
  balance: SimBalance
}

export function keepState(sim: Sim, on: ISODate = today()): KeepState {
  const { keep } = sim
  const balance = simLedger(sim, on)
  const none = { deadline: null, lost: null, days: null, next: null, covered: null, balance }
  if (sim.closed && sim.closed <= on) return { ...none, phase: 'closed' }
  if (!complete(keep)) return { ...none, phase: 'none' }

  let deadline: ISODate
  let next: ISODate | null = null
  let covered: number | null = null
  switch (keep.kind) {
    case 'none':
      return { ...none, phase: 'none' }
    case 'cycle':
      if (keep.cardId) return { ...none, phase: 'auto', next: nthDate(keep.since, indexFrom(keep.since, keep, on, false), keep) }
      if (balance.unpaid) {
        deadline = balance.unpaid
        break
      }
      next = balance.upcoming!(0)
      if (balance.amount === null) return { ...none, phase: 'unknown', next }
      covered = Math.floor(balance.amount / keep.fee)
      deadline = balance.upcoming!(covered)
      break
    case 'use': {
      const counted = keep.counts as SimLogKind[]
      const last = sim.logs.reduce((d, l) => (l.date <= on && counted.includes(l.kind) && l.date > d ? l.date : d), keep.since)
      deadline = nthDate(last, 1, keep)
      break
    }
    case 'validity':
      deadline = validity(sim, on)
      break
  }
  const days = daysUntil(deadline, on)
  const lost = shiftDays(deadline, keep.grace)
  const phase = days > 30 ? 'ok' : days >= 0 ? 'due' : on <= lost ? 'grace' : 'lost'
  return { phase, deadline, lost, days, next, covered, balance }
}

export function keepStatus(s: KeepState): Status {
  switch (s.phase) {
    case 'closed':
      return { label: '已停用', tone: 'muted' }
    case 'none':
      return { label: '无需保号', tone: 'muted' }
    case 'auto':
      return { label: '自动扣费', tone: 'ok' }
    case 'unknown':
      return { label: '余额待记录', tone: 'muted' }
    case 'ok':
      return { label: '保号正常', tone: 'ok' }
    case 'due':
      return { label: s.days ? `${s.days} 天后到期` : '今天到期', tone: s.days! <= 7 ? 'warn' : 'info' }
    case 'grace':
      return { label: '宽限期中', tone: 'danger' }
    case 'lost':
      return { label: '可能已失效', tone: 'danger' }
  }
}

/** What keeps the number by its deadline: a top-up, or one of the entries the rule counts as use. */
export const keepDeed = (keep: Keep) => (keep.kind === 'use' ? either(keep.counts.map((c) => action[c])) : '充值')

/** What to do next, in one line. */
export function keepAdvice(sim: Sim, s: KeepState, on: ISODate = today()): string {
  const { keep } = sim
  const when = (days: number) => (days ? `${days} 天后` : '今天')
  switch (s.phase) {
    case 'auto':
      return `${formatShort(s.next!, on)}从信用卡扣 ${money(keep.fee, sim.currency, { trim: true })}`
    case 'unknown':
      return '记一次余额，才能推算下次扣费'
    case 'grace': {
      const left = daysUntil(s.lost!, on)
      return left ? `已过期，宽限期还剩 ${left} 天` : '已过期，今天是宽限期最后一天'
    }
    case 'lost':
      return '已过宽限期，号码可能已被回收，确认后标记停用'
    case 'ok':
    case 'due':
      if (keep.kind === 'cycle') return `${when(s.days!)}扣 ${money(keep.fee, sim.currency, { trim: true })} 时余额不足，请先充值`
      if (keep.kind === 'use') return `${when(s.days!)}到期，${keepDeed(keep)}即可续上`
      return s.days ? `有效期还剩 ${s.days} 天` : '有效期今天到期'
    default:
      return ''
  }
}

/** The log entry most likely to keep the number alive. */
export function suggestedKind(keep: Keep): SimLogKind {
  if (keep.kind === 'use') return keep.counts.includes('use') ? 'use' : keep.counts[0]
  return 'topup'
}

/** Due within a week or already past the deadline but still recoverable. */
export const urgent = (s: KeepState) => s.phase === 'grace' || (s.phase === 'due' && s.days! <= 7)

const urgency: Record<KeepPhase, number> = { grace: 0, due: 1, lost: 2, unknown: 3, ok: 4, auto: 5, none: 6, closed: 7 }

/** Numbers that need attention first, then by deadline. */
export function simsByUrgency(sims: Sim[], on: ISODate = today()) {
  return sims
    .map((sim) => ({ sim, state: keepState(sim, on) }))
    .sort((a, b) => urgency[a.state.phase] - urgency[b.state.phase] || (a.state.deadline ?? '~').localeCompare(b.state.deadline ?? '~'))
}

/** Plans that are running or still to start, ending soonest first. Plans without an end date are not tracked. */
export function activePlans(sim: Sim, on: ISODate = today()): { log: SimLog; started: boolean; days: number }[] {
  return sim.logs
    .filter((l) => l.kind === 'plan' && l.end && l.end >= on)
    .map((log) => ({ log, started: log.start <= on, days: daysUntil(log.end, on) }))
    .sort((a, b) => a.log.end.localeCompare(b.log.end))
}

/**
 * Money spent on each number in the year up to `on`, per currency: top-ups, plans and use paid
 * directly, and cycle fees charged to a card. Spending from the balance was already counted as a top-up.
 */
export function yearCost(sims: Sim[], on: ISODate = today()) {
  const from = shiftDays(on, -365)
  const totals = new Map<string, number>()
  const add = (currency: string, n: number) => totals.set(currency, (totals.get(currency) ?? 0) + n)
  for (const s of sims) {
    for (const l of s.logs) if (l.date > from && l.date <= on && l.kind !== 'balance' && !l.fromBalance) add(s.currency, l.amount)
    const { keep } = s
    if (keep.kind !== 'cycle' || !keep.cardId || !complete(keep)) continue
    const start = keep.since > from ? keep.since : shiftDays(from, 1)
    const end = s.closed && s.closed < on ? s.closed : on
    for (let k = indexFrom(keep.since, keep, start, false), d = nthDate(keep.since, k, keep); d <= end; d = nthDate(keep.since, ++k, keep)) add(s.currency, keep.fee)
  }
  return totals
}

// Wallets are immutable snapshots, so each one is indexed once.
const payments = new WeakMap<Wallet, Map<string, { sim: Sim; log: SimLog }>>()

/** The SIM log entry a card expense paid for, if any. */
export function simPayment(w: Wallet, expenseId: string) {
  let paid = payments.get(w)
  if (!paid) {
    paid = new Map()
    for (const sim of w.sims) for (const log of sim.logs) if (log.expenseId) paid.set(log.expenseId, { sim, log })
    payments.set(w, paid)
  }
  return paid.get(expenseId)
}

/**
 * The card expense behind a SIM entry. It is named after the entry, unless it was renamed on its own;
 * shares already charged on it stay within the new billed amount.
 */
export function simLogExpense(
  sim: Sim,
  entry: Pick<SimLog, 'kind' | 'name' | 'date'>,
  prev: { log?: SimLog; expense?: Expense },
  charge: Pick<Expense, 'cardId' | 'to' | 'original'> & { booking: Booking },
): Expense {
  const auto = (e: Pick<SimLog, 'kind' | 'name'>) => `${simLabel(sim)} ${e.kind === 'plan' ? e.name : logKindName[e.kind]}`.slice(0, 120)
  const { log, expense } = prev
  const renamed = expense && log && expense.name !== auto(log)
  return expenseFrom(expense, {
    cardId: charge.cardId, to: charge.to, original: charge.original, booking: charge.booking, date: entry.date, from: sim.currency,
    name: renamed ? expense.name : auto(entry),
    shares: expense?.shares?.map((s) => ({ ...s, amount: Math.min(s.amount, charge.booking.settled) })),
  })
}
