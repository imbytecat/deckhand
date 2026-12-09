import { describe, expect, test } from 'vitest'
import { billsFromPrompt, clearFeeRecord, cycleSpend, dueAfter, feeDates, feeLabel, feeTarget, lastStatement, markPaid, setFeeRecord, statementPrompts } from './billing'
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
    const w = wallet({ cards: [c], expenses: [expense({ date: '2026-11-01' })] })
    expect(statementPrompts(w, '2026-11-10')[0]).toMatchObject({ statement: '2026-11-05', due: '2026-11-25' })
    const bill = { id: 'b', cardId: 'c1', currency: 'CNY', amount: 1, statement: '2026-11-05', due: '2026-11-25', paid: false, paidOn: '' }
    expect(statementPrompts({ ...w, bills: [bill] }, '2026-11-10')).toEqual([])
    expect(feeDates(c, '2026-03-01')).toEqual({ next: { date: '2027-02-28' }, last: { date: '2026-02-28' } })
    expect(feeDates(c, '2028-02-29')?.next.date).toBe('2028-02-29')
    const paid = { ...c, feeLog: [{ date: '2026-02-28', outcome: 'waived' as const, amount: 0 }] }
    expect(feeDates(paid, '2026-03-01')?.last.record?.outcome).toBe('waived')
  })
})

describe('statement cycles', () => {
  test('a cycle runs from the day after the previous statement', () => {
    const cycle = (statementDay: number, statement: string) => cycleSpend({ id: 'c1', statementDay }, [], statement, 'CNY').cycle
    expect(cycle(5, '2026-11-05')).toEqual({ start: '2026-10-06', end: '2026-11-05' })
    expect(cycle(31, '2026-02-28')).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(cycle(0, '2026-11-05')).toBeNull()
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
    expect(billsFromPrompt(prompts[1])).toEqual([]) // no due date, so no one-click bill
    const withDue = statementPrompts({ ...w, cards: [{ ...spending, dueDay: 25 }] }, '2026-11-10')[0]
    expect(billsFromPrompt(withDue).map((b) => [b.currency, b.amount, b.due])).toEqual([['CNY', 1000, '2026-11-25'], ['USD', 250, '2026-11-25']])
  })
})

describe('annual fee', () => {
  const c = card({ anniversary: '2024-03-01', fee: 200000 })
  test('a record is wanted around the charge, and only until it is made', () => {
    expect(feeTarget(c, '2026-01-15')).toMatchObject({ date: '2026-03-01', due: true }) // within 60 days ahead
    expect(feeTarget(c, '2026-04-20')).toMatchObject({ date: '2026-03-01', due: true }) // just passed
    expect(feeTarget(c, '2026-06-30')).toBeNull() // nothing close
    const recorded = setFeeRecord(c, { date: '2026-03-01', outcome: 'waived', amount: 0 })
    expect(feeTarget(recorded, '2026-04-20')).toMatchObject({ date: '2026-03-01', due: false })
    expect(clearFeeRecord(recorded, '2026-03-01').feeLog).toEqual([])
    expect(feeTarget(card({ fee: 0, anniversary: '2024-03-01' }), '2026-02-20')).toBeNull()
    expect(feeTarget(card(), '2026-02-20')).toBeNull()
  })
  test('the fee reads as a label', () => {
    expect([null, 0, 200000].map((fee) => feeLabel({ fee, currencies: ['CNY'] }))).toEqual(['待核实', '免年费', '¥2,000'])
  })
  test('marking a bill paid stamps today', () => {
    const bill = { id: 'b', cardId: 'c1', currency: 'CNY', amount: 1, statement: '2026-11-05', due: '2026-11-25', paid: false, paidOn: '' }
    const w = markPaid(wallet({ bills: [bill] }), 'b')
    expect(w.bills[0].paid).toBe(true)
    expect(w.bills[0].paidOn).not.toBe('')
  })
})
