import { describe, expect, test } from 'vitest'
import { agenda } from './agenda'
import { card, perk, wallet } from './fixtures'

describe('agenda', () => {
  test('agenda surfaces due bills, expiring quotas and goals', () => {
    const c = card({ statementDay: 5, dueDay: 25, anniversary: '2025-12-20', fee: 200000 })
    const w = wallet({
      cards: [c],
      bills: [{ id: 'b', cardId: 'c1', currency: 'CNY', amount: 328800, statement: '2026-11-05', due: '2026-11-25', paid: false, paidOn: '' }],
      perks: [perk({ id: 'q', name: '贵宾厅', count: 6, cadence: 'year', anchor: 'calendar' })],
    })
    expect(agenda(w, '2026-11-28').map((i) => i.kind)).toEqual(['bill', 'fee'])
    const items = agenda(w, '2026-12-20')
    expect(items.map((i) => i.kind)).toEqual(['bill', 'statement', 'fee', 'quota'])
    expect(items[0]).toMatchObject({ tone: 'danger', detail: '已逾期 25 天' })
    expect(items[3]).toMatchObject({ title: '贵宾厅', detail: '剩 6 次 · 到期清零' })
  })
})
