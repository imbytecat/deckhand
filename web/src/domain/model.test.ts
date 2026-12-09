import { describe, expect, test } from 'vitest'
import { card, emptyWallet, expense, log, perk, sim, wallet } from './fixtures'
import { SchemaError, asWallet, removeCard, removeExpense, removeSimLog } from './model'

describe('wallet', () => {
  test('only a wallet of the current schema is accepted', () => {
    expect(asWallet(emptyWallet())).toEqual(emptyWallet())
    expect(() => asWallet(null)).toThrow(SchemaError)
    expect(() => asWallet({ schema: 2, cards: [] })).toThrow('请刷新页面')
  })

  // A number verified by both cards, paid monthly by c1, with a top-up charged to c1 and one paid in cash.
  const linked = () =>
    wallet({
      cards: [card(), card({ id: 'c2' })],
      expenses: [expense({ id: 'e1' }), expense({ id: 'e2', cardId: 'c2' })],
      perks: [perk({ id: 'p', excluded: ['e1'] })],
      sims: [sim({ kind: 'cycle', fee: 300, every: 1, unit: 'month', since: '2026-01-01', cardId: 'c1' }, [
        log('topup', '2026-05-01', { id: 'paid', amount: 1000, expenseId: 'e1' }),
        log('topup', '2026-05-02', { id: 'cash', amount: 500 }),
      ], { cardIds: ['c1', 'c2'] })],
    })

  test('removing a card unlinks it from numbers and keeps their history', () => {
    const w = removeCard(linked(), 'c1')
    expect(w.sims[0].cardIds).toEqual(['c2'])
    expect(w.sims[0].keep.cardId).toBe('')
    expect(w.sims[0].logs.map((l) => [l.id, l.expenseId])).toEqual([['paid', ''], ['cash', '']])
    expect(w.expenses.map((e) => e.id)).toEqual(['e2'])
  })
  test('removing an expense unlinks what it paid for', () => {
    const w = removeExpense(linked(), 'e1')
    expect(w.expenses.map((e) => e.id)).toEqual(['e2'])
    expect(w.perks[0].excluded).toEqual([])
    expect(w.sims[0].logs[0]).toMatchObject({ id: 'paid', amount: 1000, expenseId: '' })
  })
  test('removing a log entry removes the expense that paid for it', () => {
    const before = linked()
    const w = removeSimLog(before, 's1', before.sims[0].logs[0])
    expect(w.sims[0].logs.map((l) => l.id)).toEqual(['cash'])
    expect(w.expenses.map((e) => e.id)).toEqual(['e2'])
    expect(w.perks[0].excluded).toEqual([])
  })
})
