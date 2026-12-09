import { dayInMonth, daysUntil, formatShort, fromISO, shiftDays, today, type ISODate } from '@/lib/dates'
import { money, moneySum, sumByCurrency } from '@/lib/money'
import { modify, uid, type Bill, type Card, type Expense, type FeeRecord, type Wallet } from './model'
import type { Status } from './perks'

/** The most recent statement date on or before `on`, or '' when the statement day is unknown. */
export function lastStatement(card: Pick<Card, 'statementDay'>, on: ISODate = today()): ISODate {
  if (!card.statementDay) return ''
  const d = fromISO(on)
  const current = dayInMonth(d.getFullYear(), d.getMonth(), card.statementDay)
  return current <= on ? current : dayInMonth(d.getFullYear(), d.getMonth() - 1, card.statementDay)
}

/** Payment due date for a statement, from either a fixed day or a grace period. */
export function dueAfter(card: Pick<Card, 'dueDay' | 'dueMode'>, statement: ISODate): ISODate {
  if (!card.dueDay || !statement) return ''
  if (card.dueMode === 'after') return shiftDays(statement, card.dueDay)
  const d = fromISO(statement)
  const same = dayInMonth(d.getFullYear(), d.getMonth(), card.dueDay)
  return same > statement ? same : dayInMonth(d.getFullYear(), d.getMonth() + 1, card.dueDay)
}

/** A statement that has closed but has no bill recorded yet, if any. */
function missingStatement(card: Card, bills: Bill[], on: ISODate = today()) {
  const statement = lastStatement(card, on)
  if (!statement || bills.some((b) => b.cardId === card.id && b.statement === statement)) return null
  return { statement, due: dueAfter(card, statement) }
}

type FeeOccurrence = { date: ISODate; record?: FeeRecord }
/** The annual fee occurrences around `on`: the next one, and the one before it. */
export function feeDates(card: Card, on: ISODate = today()): { next: FeeOccurrence; last: FeeOccurrence } | null {
  if (!card.anniversary) return null
  const a = fromISO(card.anniversary)
  const occurrence = (year: number) => dayInMonth(year, a.getMonth(), a.getDate())
  let year = fromISO(on).getFullYear()
  if (occurrence(year) < on) year += 1
  const next = occurrence(year)
  const last = occurrence(year - 1)
  const find = (date: ISODate) => card.feeLog.find((r) => r.date === date)
  return { next: { date: next, record: find(next) }, last: { date: last, record: find(last) } }
}

/**
 * The fee occurrence a record is wanted for: one that just passed (up to 60 days ago) or comes within 60
 * days and has none yet, flagged `due`. Otherwise the latest recorded one, for looking it up again.
 */
export function feeTarget(card: Card, on: ISODate = today()): (FeeOccurrence & { due: boolean }) | null {
  const fee = feeDates(card, on)
  if (!fee) return null
  if (card.fee !== 0) {
    if (!fee.last.record && daysUntil(fee.last.date, on) >= -60) return { ...fee.last, due: true }
    if (!fee.next.record && daysUntil(fee.next.date, on) <= 60) return { ...fee.next, due: true }
  }
  const recorded = fee.next.record ? fee.next : fee.last.record ? fee.last : null
  return recorded && { ...recorded, due: false }
}

/** The annual fee as shown on the card: `待核实` when unknown, `免年费` when there is none. */
export const feeLabel = (card: Pick<Card, 'fee' | 'currencies'>) =>
  card.fee === null ? '待核实' : card.fee === 0 ? '免年费' : money(card.fee, card.currencies[0], { trim: true })

const withFeeLog = (card: Card, feeLog: FeeRecord[]): Card => ({ ...card, feeLog: feeLog.toSorted((a, b) => a.date.localeCompare(b.date)) })
/** The card with how one annual fee occurrence was settled. */
export const setFeeRecord = (card: Card, record: FeeRecord) => withFeeLog(card, [...card.feeLog.filter((r) => r.date !== record.date), record])
/** The card without the record of one annual fee occurrence. */
export const clearFeeRecord = (card: Card, date: ISODate) => withFeeLog(card, card.feeLog.filter((r) => r.date !== date))

/** Marks a bill as paid today. */
export const markPaid = (w: Wallet, billId: string): Wallet => ({ ...w, bills: modify(w.bills, billId, (b) => ({ ...b, paid: true, paidOn: today() })) })

/** Due-date label and tone for a bill. */
export function dueTone(b: Bill): Status {
  if (b.paid) return { label: b.paidOn ? `${formatShort(b.paidOn)} 已还` : '已还清', tone: 'ok' }
  const d = daysUntil(b.due)
  if (d < 0) return { label: `逾期 ${-d} 天`, tone: 'danger' }
  if (d === 0) return { label: '今天到期', tone: 'danger' }
  return { label: `${d} 天后到期`, tone: d <= 3 ? 'warn' : d <= 10 ? 'info' : 'muted' }
}

/** The statement cycle closing on `statement`: from the day after the previous statement. */
function cycleOf(card: Pick<Card, 'statementDay'>, statement: ISODate): { start: ISODate; end: ISODate } | null {
  if (!card.statementDay || !statement) return null
  return { start: shiftDays(lastStatement(card, shiftDays(statement, -1)), 1), end: statement }
}

/** Recorded spending in one statement cycle and settlement currency, to suggest a bill amount. */
export function cycleSpend(card: Pick<Card, 'id' | 'statementDay'>, expenses: Expense[], statement: ISODate, currency: string) {
  const cycle = cycleOf(card, statement)
  const rows = cycle ? expenses.filter((e) => e.cardId === card.id && e.to === currency && e.date >= cycle.start && e.date <= cycle.end) : []
  return { cycle, count: rows.length, amount: rows.reduce((n, e) => n + e.settled, 0) }
}

export type StatementPrompt = {
  card: Card
  statement: ISODate
  due: ISODate
  /** Spending recorded in the cycle, per settlement currency that has any. */
  spend: { currency: string; count: number; amount: number }[]
}

/**
 * Closed statements worth recording now: only for cards whose bills you track,
 * or where spending was recorded in the cycle, so untracked cards never nag.
 */
export function statementPrompts(w: { cards: Card[]; bills: Bill[]; expenses: Expense[] }, on: ISODate = today()): StatementPrompt[] {
  return w.cards.flatMap((card) => {
    const missing = missingStatement(card, w.bills, on)
    if (!missing) return []
    const spend = card.currencies
      .map((currency) => ({ currency, ...cycleSpend(card, w.expenses, missing.statement, currency) }))
      .filter((s) => s.count > 0)
      .map(({ currency, count, amount }) => ({ currency, count, amount }))
    const tracked = w.bills.some((b) => b.cardId === card.id)
    return tracked || spend.length ? [{ card, ...missing, spend }] : []
  })
}

/** Bills for a prompt, one per currency with recorded spending, when the due date is known. */
export function billsFromPrompt(p: StatementPrompt): Bill[] {
  if (!p.due) return []
  return p.spend.map((s) => ({ id: uid(), cardId: p.card.id, currency: s.currency, amount: s.amount, statement: p.statement, due: p.due, paid: false, paidOn: '' }))
}

/** One-line summary of standard fees and this year's waivers, for the cards page header. */
export function feeSummary(cards: Card[]) {
  const year = today().slice(0, 4)
  const totals = sumByCurrency(cards.filter((c) => c.fee), (c) => c.currencies[0], (c) => c.fee!)
  const waived = cards.flatMap((c) => c.feeLog).filter((r) => r.date.startsWith(year) && r.outcome !== 'paid').length
  return `标准年费合计 ${moneySum(totals, { trim: true }) || '—'} · ${year} 年减免或积分抵扣 ${waived} 次`
}
