import type { ISODate } from '@/lib/dates'
import {
  blankCard, blankKeep, blankLog, blankSim, blankSpec, perkFromSpec, walletSchema,
  type Card, type Expense, type Keep, type Perk, type Sim, type SimLog, type SimLogKind, type Wallet,
} from './model'

export const emptyWallet = (): Wallet => ({
  schema: walletSchema, homeCurrency: 'CNY', cards: [], sims: [], bills: [], expenses: [], perks: [], templates: [],
  split: { enabled: false, people: [], settlements: [] },
})

/** Test builders: a CNY card `c1` and records on it, overridable field by field. */
export const card = (patch: Partial<Card> = {}): Card => ({ ...blankCard(), id: 'c1', bank: '工商银行', name: '白金', ...patch })
export const expense = (patch: Partial<Expense>): Expense => ({
  id: 'e', cardId: 'c1', name: '消费', date: '2026-05-01', from: 'CNY', to: 'CNY',
  original: 10000, settled: 10000, rate: '1', rateDate: '2026-05-01', source: 'same', ...patch,
})
export const perk = (patch: Partial<Perk>): Perk => ({ ...perkFromSpec(blankSpec('quota', 'CNY'), ['c1'], '2026-01-01'), name: '权益', ...patch })
export const wallet = (patch: Partial<Wallet>): Wallet => ({ ...emptyWallet(), cards: [card()], ...patch })
export const sim = (keep: Partial<Keep>, logs: SimLog[] = [], patch: Partial<Sim> = {}): Sim => ({
  ...blankSim(), id: 's1', carrier: 'Ultra Mobile', keep: { ...blankKeep(), ...keep }, logs, ...patch,
})
export const log = (kind: SimLogKind, date: ISODate, patch: Partial<SimLog> = {}): SimLog => ({ ...blankLog(kind, date), id: kind + date, ...patch })
