import { describe, expect, test } from 'vitest'
import { card, perk, wallet } from './fixtures'
import { cardFromTemplate, parseTemplates, perksFromTemplate, saveAsTemplate, templateFromCard } from './templates'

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

  test('saving a card as a template twice updates one template and keeps what only the template has', () => {
    const once = saveAsTemplate(wallet({ perks: [perk({ name: '贵宾厅' })] }), 'c1')
    expect(once.templates).toHaveLength(1)
    const key = once.templates[0].key
    expect(once.cards[0].product).toBe(key)

    const described = { ...once, templates: [{ ...once.templates[0], alias: '小白金', sources: [{ label: '官网', url: 'https://example.com/card' }] }] }
    const twice = saveAsTemplate({ ...described, cards: [{ ...described.cards[0], fee: 60000 }] }, 'c1')
    expect(twice.templates).toHaveLength(1)
    expect(twice.templates[0]).toMatchObject({ key, fee: 60000, alias: '小白金', sources: [{ label: '官网' }] })
    expect(twice.templates[0].perks.map((p) => p.name)).toEqual(['贵宾厅'])
  })
})
