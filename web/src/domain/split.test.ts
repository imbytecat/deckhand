import { describe, expect, test } from 'vitest'
import { expense, wallet } from './fixtures'
import { assign, balances, ledger, removePerson } from './split'

describe('split ledger', () => {
  const people = [{ id: 'fam', name: '家人', color: 'rose' as const }, { id: 'mom', name: '妈妈', color: 'sky' as const }]
  const base = wallet({
    split: { enabled: true, people, settlements: [{ id: 's1', personId: 'fam', date: '2026-11-20', currency: 'CNY', amount: 5000, note: '微信转账' }] },
    expenses: [
      expense({ id: 'a', date: '2026-11-10', settled: 12000, original: 12000 }),
      expense({ id: 'b', date: '2026-11-12', settled: 3000, original: 3000 }),
      expense({ id: 'c', date: '2026-11-15', from: 'JPY', to: 'USD', original: 1000, settled: 667, rate: '0.00667', source: 'manual' }),
    ],
  })
  test('assigning whole expenses and computing balances per currency', () => {
    const w = assign(assign(base, ['a', 'c'], 'fam'), ['b'], 'mom')
    const fam = balances(w).get('fam')!
    expect(fam).toEqual([
      { currency: 'CNY', owed: 12000, paid: 5000, left: 7000, count: 1 },
      { currency: 'USD', owed: 667, paid: 0, left: 667, count: 1 },
    ])
    expect(balances(w).get('mom')).toEqual([{ currency: 'CNY', owed: 3000, paid: 0, left: 3000, count: 1 }])
    expect(ledger(w, 'fam').map((r) => r.key)).toEqual(['s1', 'c:fam', 'a:fam'])
    expect(assign(w, ['a'], null).expenses.find((e) => e.id === 'a')).not.toHaveProperty('shares')
  })
  test('removing a person drops their shares and repayments only', () => {
    const w = removePerson(assign(assign(base, ['a'], 'fam'), ['b'], 'mom'), 'fam')
    expect(w.split.people.map((p) => p.id)).toEqual(['mom'])
    expect(w.split.settlements).toEqual([])
    expect(w.expenses.find((e) => e.id === 'a')).not.toHaveProperty('shares')
    expect(w.expenses.find((e) => e.id === 'b')?.shares).toEqual([{ personId: 'mom', amount: 3000 }])
  })
})
