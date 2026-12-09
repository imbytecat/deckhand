import { today, type ISODate } from '@/lib/dates'

export type Network = 'Visa' | 'Mastercard' | 'Amex' | 'UnionPay' | 'JCB' | 'Discover' | 'Diners' | 'Other'
export const networks: Network[] = ['Visa', 'Mastercard', 'UnionPay', 'Amex', 'JCB', 'Discover', 'Diners', 'Other']
export const networkName: Record<Network, string> = {
  Visa: 'Visa', Mastercard: 'Mastercard', UnionPay: '银联', Amex: 'American Express',
  JCB: 'JCB', Discover: 'Discover', Diners: 'Diners Club', Other: '其他',
}

export type Theme =
  | 'obsidian' | 'graphite' | 'titanium' | 'midnight' | 'ocean' | 'emerald'
  | 'burgundy' | 'copper' | 'champagne' | 'aurora' | 'sakura'
export const themes: { id: Theme; name: string }[] = [
  { id: 'obsidian', name: '曜石黑' }, { id: 'graphite', name: '石墨灰' }, { id: 'titanium', name: '钛金银' },
  { id: 'midnight', name: '午夜蓝' }, { id: 'ocean', name: '海湾蓝' }, { id: 'emerald', name: '祖母绿' },
  { id: 'burgundy', name: '勃艮第' }, { id: 'copper', name: '赤铜' }, { id: 'champagne', name: '香槟金' },
  { id: 'aurora', name: '极光紫' }, { id: 'sakura', name: '樱花粉' },
]
/** Pale faces printed in dark ink. */
export const lightThemes = new Set<Theme>(['titanium', 'champagne', 'sakura'])

export type FeeOutcome = 'paid' | 'waived' | 'points'
export type FeeRecord = { date: ISODate; outcome: FeeOutcome; amount: number }

export type Card = {
  id: string
  bank: string
  name: string
  network: Network
  region: string
  /** Settlement accounts; the first one is primary and prices the annual fee. */
  currencies: string[]
  last4: string
  theme: Theme
  /** The card's picture, served at `/api/images/<content hash>.webp`; '' shows the plain theme. */
  image: string
  statementDay: number
  /** `day`: fixed day of month; `after`: N days after the statement date. */
  dueMode: 'day' | 'after'
  dueDay: number
  /** Annual fee in minor units of the primary currency; `null` when unknown. */
  fee: number | null
  /** Card-year start / annual fee date. Only month and day recur. */
  anniversary: ISODate
  feeNote: string
  /** Outcome per annual fee occurrence, keyed by the occurrence date. */
  feeLog: FeeRecord[]
  product: string
  note: string
}

export type Bill = {
  id: string
  cardId: string
  currency: string
  amount: number
  statement: ISODate
  due: ISODate
  paid: boolean
  paidOn: ISODate
}

export type Expense = {
  id: string
  cardId: string
  name: string
  date: ISODate
  from: string
  to: string
  original: number
  settled: number
  rate: string
  rateDate: ISODate
  source: 'same' | 'manual' | 'market'
  /** Set on expenses pushed through the API: the caller's id (repeats are ignored) or `api-<id>`. */
  ref?: string
  /** Parts of the billed amount (in `to`) owed by people in the split ledger. */
  shares?: Share[]
}

export type PersonColor = 'rose' | 'amber' | 'emerald' | 'sky' | 'violet' | 'slate'
export const personColors: PersonColor[] = ['rose', 'amber', 'emerald', 'sky', 'violet', 'slate']
export type Person = { id: string; name: string; color: PersonColor }
export type Share = { personId: string; amount: number }
/** Money a person paid back. */
export type Settlement = { id: string; personId: string; date: ISODate; currency: string; amount: number; note: string }
/** Optional cost-sharing ledger, e.g. for a supplementary card held by someone else. */
type Split = { enabled: boolean; people: Person[]; settlements: Settlement[] }

/**
 * quota — an allowance you use up (6 lounge visits a year, $10 ride credit a month)
 * goal  — a target you reach by spending (fee waiver, welcome offer)
 * info  — coverage or service with nothing to count (roadside assistance)
 */
export const perkTypes = ['quota', 'goal', 'info'] as const
export type PerkType = (typeof perkTypes)[number]
export const cadences = ['none', 'month', 'quarter', 'half', 'year'] as const
export type Cadence = (typeof cadences)[number]
export const anchors = ['calendar', 'card'] as const
export type Anchor = (typeof anchors)[number]
export const logics = ['any', 'all'] as const
export const perkIconIds = [
  'lounge', 'flight', 'hotel', 'dining', 'ride', 'travel', 'insurance', 'health', 'gift', 'cashback', 'points', 'fee', 'shopping', 'other',
] as const
export type PerkIcon = (typeof perkIconIds)[number]

export type PerkSpec = {
  type: PerkType
  name: string
  icon: PerkIcon
  /** quota: allowance; goal: target. 0 means the measure is unused. */
  count: number
  unit: string
  amount: number
  currency: string
  /** goal with both targets: reach either (`any`) or both (`all`). */
  logic: (typeof logics)[number]
  cadence: Cadence
  anchor: Anchor
  /** Outer limit for quotas, e.g. 2 a month but at most 6 a year. Zeros mean none. */
  cap: { count: number; amount: number; cadence: Cadence }
  /** goal: derive progress from expenses on the linked cards. */
  auto: boolean
  /** goal: completing it waives the card's annual fee. */
  waivesFee: boolean
  /** goal + auto: only transactions of at least this amount count. */
  minSpend: number
  /** quota by count: rough value of one use, for the fee-vs-value view. */
  value: number
  notes: string
  source: string
  start: ISODate
  end: ISODate
}
export type PerkLog = { id: string; date: ISODate; count: number; amount: number; note: string; done: boolean }
export type Perk = PerkSpec & { id: string; cardIds: string[]; excluded: string[]; logs: PerkLog[] }

export type Template = {
  key: string
  bank: string
  name: string
  alias: string
  region: string
  network: Network
  currencies: string[]
  fee: number | null
  feeNote: string
  sources: { label: string; url: string }[]
  perks: PerkSpec[]
}

/**
 * How a number stays alive:
 * none     — nothing to do (postpaid, or not worth keeping)
 * cycle    — `fee` is charged every `every` `unit`s from `since`, from the balance or the card `cardId`
 * use      — one of the `counts` log kinds is needed every `every` `unit`s; last done on `since`
 * validity — valid until `until`; top-ups move it (by `extend` days, or to the date the carrier gives)
 */
export type KeepKind = 'none' | 'cycle' | 'use' | 'validity'
export type SimLogKind = 'topup' | 'plan' | 'use' | 'balance'
export type Keep = {
  kind: KeepKind
  /** cycle: charge per period, in the SIM's currency. */
  fee: number
  every: number
  unit: 'day' | 'month'
  since: ISODate
  until: ISODate
  extend: number
  /** Days after the deadline in which the number can still be saved. */
  grace: number
  counts: Exclude<SimLogKind, 'balance'>[]
  cardId: string
}
export type SimLog = {
  id: string
  kind: SimLogKind
  date: ISODate
  /** In the SIM's currency: credit added, plan price, cost of use, or the balance read. */
  amount: number
  fromBalance: boolean
  /** The card expense that paid for this entry. */
  expenseId: string
  name: string
  /** plan: validity window, included data (MB) and roaming coverage. */
  start: ISODate
  end: ISODate
  data: number
  regions: string[]
  /** topup/plan: the validity the carrier reported afterwards. */
  until: ISODate
  note: string
}
export type Sim = {
  id: string
  carrier: string
  name: string
  region: string
  /** E.164, or '' when unknown. */
  number: string
  form: 'physical' | 'esim'
  iccid: string
  currency: string
  theme: Theme
  /** Operator icon `<scope>/<name>` from the server's carrier catalog; '' shows the region's flag. */
  icon: string
  keep: Keep
  /** Cards that send verification codes to this number. */
  cardIds: string[]
  services: string[]
  device: string
  note: string
  /** The day the number was given up; '' while in use. */
  closed: ISODate
  logs: SimLog[]
}

export const walletSchema = 3
export type Wallet = {
  schema: typeof walletSchema
  homeCurrency: string
  cards: Card[]
  sims: Sim[]
  bills: Bill[]
  expenses: Expense[]
  perks: Perk[]
  templates: Template[]
  split: Split
}

/** Raised for a wallet written by another version of Deckhand; reloading the page brings the matching one. */
export class SchemaError extends Error {
  constructor() {
    super('Deckhand 已更新，请刷新页面')
  }
}

/** The wallet as the server stores it, always complete; a wallet of any other schema is refused. */
export function asWallet(raw: unknown): Wallet {
  const w = raw as Wallet | null
  if (w?.schema !== walletSchema) throw new SchemaError()
  return w
}

export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

export function blankCard(region = 'CN', currency = 'CNY'): Card {
  return {
    id: uid(), bank: '', name: '', network: 'UnionPay', region, currencies: [currency], last4: '',
    theme: 'obsidian', image: '', statementDay: 0, dueMode: 'day', dueDay: 0, fee: null,
    anniversary: '', feeNote: '', feeLog: [], product: '', note: '',
  }
}

export function blankSpec(type: PerkType, currency: string): PerkSpec {
  return {
    type, name: '', icon: 'other', count: type === 'quota' ? 1 : 0, unit: type === 'goal' ? '笔' : '次',
    amount: 0, currency, logic: 'any', cadence: 'year', anchor: type === 'goal' ? 'card' : 'calendar',
    cap: { count: 0, amount: 0, cadence: 'none' }, auto: type === 'goal', waivesFee: false, minSpend: 0, value: 0,
    notes: '', source: '', start: '', end: '',
  }
}

export function perkFromSpec(spec: PerkSpec, cardIds: string[], start = today()): Perk {
  return { ...spec, id: uid(), cardIds, start: spec.start || start, excluded: [], logs: [] }
}

export const blankKeep = (): Keep => ({
  kind: 'none', fee: 0, every: 0, unit: 'day', since: '', until: '', extend: 0, grace: 0, counts: [], cardId: '',
})

export function blankSim(region = 'US', currency = 'USD'): Sim {
  return {
    id: uid(), carrier: '', name: '', region, number: '', form: 'physical', iccid: '', currency, theme: 'graphite', icon: '',
    keep: blankKeep(), cardIds: [], services: [], device: '', note: '', closed: '', logs: [],
  }
}

export function blankLog(kind: SimLogKind, date = today()): SimLog {
  return {
    id: uid(), kind, date, amount: 0, fromBalance: false, expenseId: '', name: '', start: '', end: '', data: 0,
    regions: [], until: '', note: '',
  }
}

export const outcomeName: Record<FeeOutcome, string> = { waived: '已减免', paid: '已缴纳', points: '积分抵扣' }

/** Replaces an item with the same id, or appends it. */
export function upsert<T extends { id: string }>(rows: T[], item: T) {
  return rows.some((r) => r.id === item.id) ? rows.map((r) => (r.id === item.id ? item : r)) : [...rows, item]
}

/** Applies `change` to the row with this id. */
export const modify = <T extends { id: string }>(rows: T[], id: string, change: (row: T) => T) => rows.map((r) => (r.id === id ? change(r) : r))

/** Expenses newest first. */
/** Rows newest first; of those on one day, the one recorded last comes first, as every list keeps rows in the order they were added. */
export const newestFirst = <T extends { date: string }>(rows: T[]) => rows.toReversed().sort((a, b) => b.date.localeCompare(a.date))

/** How an amount was booked on the card account: unconverted, at the bank's own figure, or at the reference rate. */
export type Booking = Pick<Expense, 'settled' | 'rate' | 'rateDate' | 'source'>

/** An expense as entered in a form; `prev` is the saved one being edited, which keeps its id and API reference. */
export function expenseFrom(
  prev: Expense | undefined,
  entry: Pick<Expense, 'cardId' | 'name' | 'date' | 'from' | 'to' | 'original'> & { booking: Booking; shares?: Share[] },
): Expense {
  const { booking, shares, ...fields } = entry
  return { ...(prev?.ref && { ref: prev.ref }), id: prev?.id ?? uid(), ...fields, ...booking, ...(shares && { shares }) }
}

/** Removes a card with its bills, expenses and any perk it no longer shares with another card. */
export function removeCard(w: Wallet, id: string): Wallet {
  const cards = w.cards.filter((c) => c.id !== id)
  const spent = new Set(w.expenses.filter((e) => e.cardId === id).map((e) => e.id))
  return {
    ...w,
    cards,
    sims: w.sims.map((s) => ({
      ...s,
      cardIds: s.cardIds.filter((x) => x !== id),
      keep: s.keep.cardId === id ? { ...s.keep, cardId: '' } : s.keep,
      logs: s.logs.map((l) => (spent.has(l.expenseId) ? { ...l, expenseId: '' } : l)),
    })),
    bills: w.bills.filter((b) => b.cardId !== id),
    expenses: w.expenses.filter((e) => e.cardId !== id),
    perks: w.perks.flatMap((p) => {
      if (!p.cardIds.includes(id)) return [p]
      const rest = p.cardIds.filter((x) => x !== id)
      const ok = rest.length && cards.some((c) => rest.includes(c.id) && c.currencies.includes(p.currency))
      return ok ? [{ ...p, cardIds: rest }] : []
    }),
  }
}

/** Removes an expense; a SIM top-up or plan it paid for stays, no longer linked to a card. */
export function removeExpense(w: Wallet, id: string): Wallet {
  return {
    ...w,
    expenses: w.expenses.filter((e) => e.id !== id),
    perks: w.perks.map((p) => (p.excluded.includes(id) ? { ...p, excluded: p.excluded.filter((x) => x !== id) } : p)),
    sims: w.sims.map((s) =>
      s.logs.some((l) => l.expenseId === id) ? { ...s, logs: s.logs.map((l) => (l.expenseId === id ? { ...l, expenseId: '' } : l)) } : s,
    ),
  }
}

/** Removes a SIM log entry together with the card expense that paid for it. */
export function removeSimLog(w: Wallet, simId: string, log: SimLog): Wallet {
  const rest = log.expenseId ? removeExpense(w, log.expenseId) : w
  return { ...rest, sims: rest.sims.map((s) => (s.id === simId ? { ...s, logs: s.logs.filter((l) => l.id !== log.id) } : s)) }
}
