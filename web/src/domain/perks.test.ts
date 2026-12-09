import { describe, expect, test } from 'vitest'
import { card, expense, perk, wallet } from './fixtures'
import { needText, perkSummary, periodAt, progress, ruleText, statusOf, suggestIcon, yearValue } from './perks'

describe('perk periods', () => {
  test('anchored periods keep month-end anchors and calendar boundaries', () => {
    expect(periodAt('2026-01-31', 'month', '2026-02-27')).toEqual({ start: '2026-01-31', end: '2026-02-27' })
    expect(periodAt('2026-01-31', 'month', '2026-02-28')).toEqual({ start: '2026-02-28', end: '2026-03-30' })
    expect(periodAt('2026-01-31', 'month', '2026-03-31')).toEqual({ start: '2026-03-31', end: '2026-04-29' })
    expect(periodAt('2000-01-01', 'quarter', '2026-05-20')).toEqual({ start: '2026-04-01', end: '2026-06-30' })
    expect(periodAt('2000-01-01', 'half', '2026-12-31')).toEqual({ start: '2026-07-01', end: '2026-12-31' })
    expect(periodAt('2024-02-29', 'year', '2025-03-01')).toEqual({ start: '2025-02-28', end: '2026-02-27' })
    expect(periodAt('2026-03-01', 'none', '2026-03-05')).toBeNull()
  })
  test('windows clip to the perk dates and follow the card anniversary', () => {
    const p = perk({ cadence: 'year', anchor: 'card', start: '2026-05-10', end: '2027-01-31' })
    const w = wallet({ cards: [card({ anniversary: '2025-03-01' })] })
    expect(progress(p, w, '2026-06-01').window).toEqual({ state: 'active', start: '2026-05-10', end: '2027-01-31' })
    expect(progress(p, w, '2026-04-01').window.state).toBe('upcoming')
    expect(progress(p, w, '2027-02-01').window.state).toBe('ended')
    const open = perk({ cadence: 'year', anchor: 'card', start: '2020-01-01', end: '' })
    expect(progress(open, w, '2026-06-01').window).toEqual({ state: 'active', start: '2026-03-01', end: '2027-02-28' })
  })
})

describe('perk progress', () => {
  test('quota with a monthly allowance and a yearly cap', () => {
    const p = perk({
      name: '航班延误险', count: 2, unit: '次', cadence: 'month', anchor: 'calendar', cap: { count: 6, amount: 0, cadence: 'year' },
      logs: ['01-10', '02-10', '03-10', '04-10', '05-10', '06-03'].map((d, i) => ({ id: 'l' + i, date: '2026-' + d, count: 1, amount: 0, note: '', done: false })),
    })
    const w = wallet({ perks: [p] })
    const june = progress(p, w, '2026-06-15')
    expect(june.count).toBe(1)
    expect(june.cap).toMatchObject({ used: 6, limit: 6 })
    expect(june.left).toBe(0)
    expect(statusOf(p, june).label).toBe('本月已用完')
    expect(progress(p, w, '2026-05-15').left).toBe(1)
    expect(progress(p, w, '2027-01-02').left).toBe(2)
    expect(ruleText(p)).toBe('每月 2 次 · 每年最多 6 次')
  })
  test('amount quota reports value and reset date', () => {
    const p = perk({ name: '打车抵扣', count: 0, amount: 1000, currency: 'CNY', cadence: 'month', anchor: 'calendar',
      logs: [{ id: 'a', date: '2026-11-03', count: 0, amount: 650, note: '', done: false }] })
    const pr = progress(p, wallet({ perks: [p] }), '2026-11-20')
    expect(pr.left).toBe(350)
    expect(pr.value).toBe(650)
    expect(pr.resets).toBe('2026-12-01')
    expect(statusOf(p, pr)).toEqual({ label: '即将清零', tone: 'warn' })
  })
  test('goal counts expenses automatically with exclusions and minimums', () => {
    const p = perk({
      type: 'goal', name: '年费刷免', count: 3, unit: '笔', amount: 1000000, auto: true, minSpend: 1000,
      cadence: 'year', anchor: 'card', excluded: ['x'],
      logs: [{ id: 'm', date: '2026-04-01', count: 0, amount: 50000, note: '银行口径补记', done: false }],
    })
    const w = wallet({
      cards: [card({ anniversary: '2025-03-01', currencies: ['CNY', 'USD'] })],
      perks: [p],
      expenses: [
        expense({ id: 'a', date: '2026-03-05', original: 20000, settled: 20000 }),
        expense({ id: 'x', date: '2026-03-06', original: 90000, settled: 90000 }),
        expense({ id: 'small', date: '2026-03-07', original: 500, settled: 500 }),
        expense({ id: 'usd', date: '2026-03-08', from: 'JPY', to: 'USD', original: 10000, settled: 6666, rate: '0.6666', source: 'manual' }),
        expense({ id: 'old', date: '2026-02-27', original: 99999, settled: 99999 }),
      ],
    })
    const pr = progress(p, w, '2026-06-01')
    expect(pr.counted.map((e) => e.id)).toEqual(['a'])
    expect(pr.excluded.map((e) => e.id)).toEqual(['x'])
    expect(pr.unpriced).toBe(1)
    expect(pr.count).toBe(1)
    expect(pr.amount).toBe(70000)
    expect(pr.reached).toBe(false)
    expect(statusOf(p, pr)).toEqual({ label: '进行中', tone: 'muted' })
    expect(needText(p, pr)).toBe('还差 2 笔 或 ¥9,300')
    const done = { ...p, minSpend: 0, logs: [...p.logs, { id: 'd', date: '2026-05-01', count: 0, amount: 0, note: '', done: true }] }
    const after = progress(done, w, '2026-06-01')
    expect(after.count).toBe(3)
    expect(after.reached).toBe(true)
    expect(statusOf(done, after).label).toBe('已兑现')
  })
  test('icons are inferred from names', () => {
    expect(suggestIcon('境内机场贵宾厅')).toBe('lounge')
    expect(suggestIcon('航空延误险')).toBe('insurance')
    expect(suggestIcon('用卡年度刷满免年费')).toBe('fee')
    expect(suggestIcon('Uber Cash')).toBe('ride')
    expect(suggestIcon('其他')).toBe('other')
  })
})

describe('perk summary', () => {
  test('counts what is usable and what is still running, most urgent first', () => {
    const quota = perk({ id: 'q', name: 'a quota', count: 2 })
    const spent = perk({ id: 's', name: '用完的', count: 1, logs: [{ id: 'l', date: '2026-06-01', count: 1, amount: 0, note: '', done: false }] })
    const goal = perk({ id: 'g', type: 'goal', name: 'b goal', count: 3, auto: true })
    const reached = perk({ id: 'r', type: 'goal', name: '已达标', count: 1, logs: [{ id: 'm', date: '2026-06-01', count: 1, amount: 0, note: '', done: false }] })
    const info = perk({ id: 'i', type: 'info', name: '救援' })
    const w = wallet({ perks: [spent, quota, info, goal, reached] })
    const sum = perkSummary(w, '2026-06-15')
    expect([sum.usable, sum.running]).toEqual([1, 1])
    expect(sum.urgent.map((p) => p.id)).toEqual(['r', 'q', 'g', 's'])
  })
})

describe('card years', () => {
  test('value delivered this card year', () => {
    const c = card({ anniversary: '2025-12-20', currencies: ['CNY'] })
    const lounge = perk({ count: 6, value: 20000, logs: [
      { id: 'a', date: '2026-03-01', count: 1, amount: 0, note: '', done: false },
      { id: 'b', date: '2025-11-01', count: 1, amount: 0, note: '', done: false },
    ] })
    const ride = perk({ count: 0, amount: 1000, logs: [{ id: 'c', date: '2026-06-01', count: 0, amount: 650, note: '', done: false }] })
    const year = yearValue(c, [lounge, ride], '2026-06-01')
    expect(year.period).toEqual({ start: '2025-12-20', end: '2026-12-19' })
    expect(year.value).toBe(20650)
  })
})
