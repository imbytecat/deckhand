import { describe, expect, test } from 'vitest'
import { billsFromPrompt, cycleOf, cycleSpend, dueAfter, feeDates, lastStatement, missingStatement, statementPrompts } from './billing'
import { card, expense, wallet } from './fixtures'

describe('billing', () => {
  test('statement and due dates clamp to month ends', () => {
    expect(lastStatement({ statementDay: 31 }, '2024-02-29')).toBe('2024-02-29')
    expect(lastStatement({ statementDay: 5 }, '2026-11-04')).toBe('2026-10-05')
    expect(dueAfter({ dueDay: 31, dueMode: 'day' }, '2024-01-31')).toBe('2024-02-29')
    expect(dueAfter({ dueDay: 2, dueMode: 'day' }, '2024-12-30')).toBe('2025-01-02')
    expect(dueAfter({ dueDay: 18, dueMode: 'after' }, '2026-11-05')).toBe('2026-11-23')
  })
  test('missing statements and fee occurrences', () => {
    const c = card({ statementDay: 5, dueDay: 25, anniversary: '2024-02-29', fee: 200000 })
    expect(missingStatement(c, [], '2026-11-10')).toEqual({ statement: '2026-11-05', due: '2026-11-25' })
    const bill = { id: 'b', cardId: 'c1', currency: 'CNY', amount: 1, statement: '2026-11-05', due: '2026-11-25', paid: false, paidOn: '' }
    expect(missingStatement(c, [bill], '2026-11-10')).toBeNull()
    expect(feeDates(c, '2026-03-01')).toEqual({ next: { date: '2027-02-28' }, last: { date: '2026-02-28' } })
    expect(feeDates(c, '2028-02-29')?.next.date).toBe('2028-02-29')
    const paid = { ...c, feeLog: [{ date: '2026-02-28', outcome: 'waived' as const, amount: 0 }] }
    expect(feeDates(paid, '2026-03-01')?.last.record?.outcome).toBe('waived')
  })
})

describe('statement cycles', () => {
  test('a cycle runs from the day after the previous statement', () => {
    expect(cycleOf({ statementDay: 5 }, '2026-11-05')).toEqual({ start: '2026-10-06', end: '2026-11-05' })
    expect(cycleOf({ statementDay: 31 }, '2026-02-28')).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(cycleOf({ statementDay: 0 }, '2026-11-05')).toBeNull()
    const c = card({ statementDay: 5, currencies: ['CNY', 'USD'] })
    const spend = cycleSpend(c, [
      expense({ id: 'in', date: '2026-10-06', settled: 1000 }),
      expense({ id: 'edge', date: '2026-11-05', settled: 2000 }),
      expense({ id: 'next', date: '2026-11-06', settled: 4000 }),
      expense({ id: 'usd', date: '2026-10-20', to: 'USD', settled: 8000 }),
    ], '2026-11-05', 'CNY')
    expect(spend).toMatchObject({ count: 2, amount: 3000 })
  })
})

describe('statement prompts', () => {
  test('only cards that track bills or had spending are prompted', () => {
    const tracked = card({ id: 'tracked', statementDay: 5, dueDay: 25 })
    const spending = card({ id: 'spending', statementDay: 5, dueDay: 0, currencies: ['CNY', 'USD'] })
    const quiet = card({ id: 'quiet', statementDay: 5, dueDay: 25 })
    const w = wallet({
      cards: [tracked, spending, quiet],
      bills: [{ id: 'old', cardId: 'tracked', currency: 'CNY', amount: 100, statement: '2026-10-05', due: '2026-10-25', paid: true, paidOn: '2026-10-20' }],
      expenses: [
        expense({ id: 'a', cardId: 'spending', date: '2026-10-20', settled: 1000 }),
        expense({ id: 'b', cardId: 'spending', date: '2026-11-01', to: 'USD', from: 'USD', settled: 250, original: 250 }),
      ],
    })
    const prompts = statementPrompts(w, '2026-11-10')
    expect(prompts.map((p) => p.card.id)).toEqual(['tracked', 'spending'])
    expect(prompts[1].spend).toEqual([{ currency: 'CNY', count: 1, amount: 1000 }, { currency: 'USD', count: 1, amount: 250 }])
    expect(billsFromPrompt(prompts[1], () => 'x')).toEqual([]) // no due date, so no one-click bill
    const withDue = statementPrompts({ ...w, cards: [{ ...spending, dueDay: 25 }] }, '2026-11-10')[0]
    expect(billsFromPrompt(withDue, () => 'x').map((b) => [b.currency, b.amount, b.due])).toEqual([['CNY', 1000, '2026-11-25'], ['USD', 250, '2026-11-25']])
  })
})
