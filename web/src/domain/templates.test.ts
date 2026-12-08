import { describe, expect, test } from 'vitest'
import { card, perk } from './fixtures'
import { cardFromTemplate, parseTemplates, perksFromTemplate, templateFromCard } from './templates'

describe('templates', () => {
  test('cards round-trip through templates with their perks', () => {
    const c = card({ anniversary: '2026-03-01', fee: 88000, currencies: ['CNY', 'USD'] })
    const quota = perk({ name: '贵宾厅', count: 6, cadence: 'year', anchor: 'card', logs: [{ id: 'l', date: '2026-04-01', count: 1, amount: 0, note: '', done: false }] })
    const t = templateFromCard(c, [quota])
    expect(t.perks).toHaveLength(1)
    expect(t.perks[0]).not.toHaveProperty('logs')
    const copy = cardFromTemplate(t)
    expect(copy).toMatchObject({ bank: '工商银行', fee: 88000, currencies: ['CNY', 'USD'], product: t.key })
    const perks = perksFromTemplate(t, { ...copy, anniversary: '2026-09-01' })
    expect(perks[0]).toMatchObject({ cardIds: [copy.id], start: '2026-09-01', logs: [] })
    const imported = parseTemplates(JSON.stringify([t]))
    expect(imported[0].key).not.toBe(t.key)
    expect(() => parseTemplates(JSON.stringify([{ ...t, currencies: ['XXX'] }]))).toThrow()
  })
})
