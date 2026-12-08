import type { Expense, Settlement, Wallet } from './model'

export type Balance = { currency: string; owed: number; paid: number; left: number; count: number }

/** Outstanding amounts per person and currency: shares charged to your cards minus repayments. */
export function balances(w: Pick<Wallet, 'expenses' | 'split'>): Map<string, Balance[]> {
  const table = new Map<string, Map<string, Balance>>()
  const cell = (personId: string, currency: string) => {
    const row = table.get(personId) ?? new Map<string, Balance>()
    table.set(personId, row)
    const b = row.get(currency) ?? { currency, owed: 0, paid: 0, left: 0, count: 0 }
    row.set(currency, b)
    return b
  }
  for (const e of w.expenses)
    for (const s of e.shares ?? []) {
      const b = cell(s.personId, e.to)
      b.owed += s.amount
      b.count += 1
    }
  for (const s of w.split.settlements) cell(s.personId, s.currency).paid += s.amount
  return new Map(
    [...table].map(([id, row]) => [id, [...row.values()].map((b) => ({ ...b, left: b.owed - b.paid })).sort((a, b) => b.left - a.left)]),
  )
}

export type LedgerEntry =
  | { kind: 'share'; key: string; date: string; personId: string; currency: string; amount: number; expense: Expense }
  | { kind: 'settlement'; key: string; date: string; personId: string; currency: string; amount: number; settlement: Settlement }

/** Shares and repayments, newest first, optionally for one person. */
export function ledger(w: Pick<Wallet, 'expenses' | 'split'>, personId?: string): LedgerEntry[] {
  const rows: LedgerEntry[] = [
    ...w.expenses.flatMap((e) =>
      (e.shares ?? []).map((s) => ({ kind: 'share' as const, key: `${e.id}:${s.personId}`, date: e.date, personId: s.personId, currency: e.to, amount: s.amount, expense: e })),
    ),
    ...w.split.settlements.map((s) => ({ kind: 'settlement' as const, key: s.id, date: s.date, personId: s.personId, currency: s.currency, amount: s.amount, settlement: s })),
  ]
  return rows.filter((r) => !personId || r.personId === personId).sort((a, b) => b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind))
}

/** Charges whole expenses to a person, or clears their shares when `personId` is null. */
export function assign(w: Wallet, ids: string[], personId: string | null): Wallet {
  const chosen = new Set(ids)
  return {
    ...w,
    expenses: w.expenses.map((e) => {
      if (!chosen.has(e.id)) return e
      const { shares: _, ...rest } = e
      return personId ? { ...rest, shares: [{ personId, amount: e.settled }] } : rest
    }),
  }
}

/** Removes a person together with their shares and repayments. */
export function removePerson(w: Wallet, id: string): Wallet {
  return {
    ...w,
    expenses: w.expenses.map((e) => {
      if (!e.shares?.some((s) => s.personId === id)) return e
      const { shares, ...rest } = e
      const left = shares!.filter((s) => s.personId !== id)
      return left.length ? { ...rest, shares: left } : rest
    }),
    split: {
      ...w.split,
      people: w.split.people.filter((p) => p.id !== id),
      settlements: w.split.settlements.filter((s) => s.personId !== id),
    },
  }
}
