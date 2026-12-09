import { describe, expect, test } from 'vitest'
import { agenda } from './agenda'
import { log, sim, wallet } from './fixtures'
import { activePlans, simsByUrgency, keepAdvice, keepState, keepText, simLedger, nextValidity, simPayment, yearCost } from './sims'
import { newestFirst } from './model'

// The four rules the presets cover, modelled on real numbers.
const ultra = sim({ kind: 'cycle', fee: 300, every: 30, unit: 'day', since: '2026-11-01', grace: 30 }, [
  log('balance', '2026-11-01', { amount: 600 }),
  log('topup', '2026-11-20', { amount: 1500 }),
], { id: 'ultra', currency: 'USD' })
const giffgaff = sim({ kind: 'use', every: 6, unit: 'month', since: '2026-06-15', grace: 30, counts: ['use', 'topup', 'plan'] }, [
  log('use', '2026-09-01', { amount: 30, fromBalance: true }),
], { id: 'giff', carrier: 'giffgaff', currency: 'GBP' })
const club = sim({ kind: 'use', every: 365, unit: 'day', since: '2026-01-10', counts: ['plan'] }, [
  log('plan', '2026-07-01', { amount: 1500, name: '亚太 1 天', start: '2026-07-01', end: '2026-07-02', data: 500 }),
  log('topup', '2026-12-01', { amount: 5000 }),
], { id: 'club', carrier: 'Club SIM', currency: 'HKD' })
const celcom = sim({ kind: 'validity', until: '2027-01-10', grace: 50 }, [
  log('topup', '2026-12-01', { amount: 3000, until: '2027-01-10' }),
  log('plan', '2026-12-02', { amount: 3500, fromBalance: true, name: '漫游 7 天 5GB', start: '2026-12-02', end: '2026-12-09', data: 5120 }),
], { id: 'celcom', carrier: 'CelcomDigi', currency: 'MYR' })

describe('balance', () => {
  test('a reading is the end-of-day balance; the cycle fee comes out on each charge date', () => {
    expect(simLedger(ultra, '2026-11-20')).toMatchObject({ amount: 2100, unpaid: null })
    const now = simLedger(ultra, '2026-12-08')
    expect(now.amount).toBe(1800)
    expect(now.upcoming!(0)).toBe('2026-12-31')
  })
  test('a top-up on a charge date pays that charge; a reading on it comes after', () => {
    const keep = { kind: 'cycle', fee: 300, every: 30, unit: 'day', since: '2026-11-01' } as const
    expect(keepState(sim(keep, [log('topup', '2026-12-01', { amount: 300 })]), '2026-12-02')).toMatchObject({ covered: 0, next: '2026-12-31', deadline: '2026-12-31' })
    expect(keepState(sim(keep, [log('balance', '2026-12-01', { amount: 300 })]), '2026-12-02')).toMatchObject({ covered: 1, next: '2026-12-31', deadline: '2027-01-30' })
  })
  test('entries on the same day apply in the order they were recorded', () => {
    const keep = { kind: 'cycle', fee: 300, every: 30, unit: 'day', since: '2026-11-01' } as const
    // The balance noted when the number was added, then a top-up that day.
    const topped = sim(keep, [log('balance', '2026-12-08', { amount: 0 }), log('topup', '2026-12-08', { amount: 1000 })])
    expect(keepState(topped, '2026-12-08')).toMatchObject({ balance: { amount: 1000 }, covered: 3, deadline: '2027-03-31' })
    // A reading taken after a top-up is what was left.
    const read = sim(keep, [log('topup', '2026-12-08', { amount: 1000 }), log('balance', '2026-12-08', { amount: 400 })])
    expect(simLedger(read, '2026-12-08').amount).toBe(400)
    // Lists show the newest first, the last one recorded on a day before the earlier ones.
    expect(newestFirst([log('use', '2026-12-01'), ...read.logs]).map((l) => l.id)).toEqual(['balance2026-12-08', 'topup2026-12-08', 'use2026-12-01'])
  })
  test('spending past the balance is flagged until the next reading', () => {
    const s = sim({}, [log('topup', '2026-01-01', { amount: 500 }), log('use', '2026-01-05', { amount: 800, fromBalance: true })])
    expect(simLedger(s, '2026-01-10')).toMatchObject({ amount: 0, uncertain: true })
    const read = { ...s, logs: [...s.logs, log('balance', '2026-01-08', { amount: 120 })] }
    expect(simLedger(read, '2026-01-10')).toMatchObject({ amount: 120, uncertain: false })
    expect(simLedger(sim({}, [log('use', '2026-01-05', { amount: 80, fromBalance: true })]), '2026-01-10').amount).toBeNull()
  })
})

describe('keep-alive', () => {
  test('a balance-paid cycle lasts until the first charge it cannot cover', () => {
    expect(keepState(ultra, '2026-12-08')).toMatchObject({ phase: 'ok', covered: 6, next: '2026-12-31', deadline: '2027-06-29' })
    const june = keepState(ultra, '2027-06-01')
    expect(june).toMatchObject({ phase: 'due', covered: 0, deadline: '2027-06-29', days: 28 })
    expect(keepAdvice(ultra, june, '2027-06-01')).toBe('28 天后扣 $3 时余额不足，请先充值')
    const july = keepState(ultra, '2027-07-10')
    expect(july).toMatchObject({ phase: 'grace', deadline: '2027-06-29', lost: '2027-07-29' })
    expect(keepAdvice(ultra, july, '2027-07-10')).toBe('已过期，宽限期还剩 19 天')
    expect(keepState(ultra, '2027-07-30').phase).toBe('lost')
  })
  test('a top-up after a failed charge pays it at once and restarts the cycle', () => {
    const saved = { ...ultra, logs: [...ultra.logs, log('topup', '2027-07-15', { amount: 1000 })] }
    expect(simLedger(saved, '2027-07-20').amount).toBe(700)
    expect(keepState(saved, '2027-07-20')).toMatchObject({ phase: 'ok', next: '2027-08-14', covered: 2, deadline: '2027-10-13' })
  })
  test('a card-paid cycle only reports the next charge, keeping month ends', () => {
    const auto = sim({ kind: 'cycle', fee: 1000, every: 1, unit: 'month', since: '2026-01-31', cardId: 'c1' })
    expect(keepState(auto, '2026-02-15')).toMatchObject({ phase: 'auto', next: '2026-02-28', deadline: null })
    expect(keepState(auto, '2026-03-01').next).toBe('2026-03-31')
    expect(keepState(sim({ kind: 'cycle', fee: 300, every: 30, unit: 'day', since: '2026-11-01' }), '2026-11-15')).toMatchObject({ phase: 'unknown', next: '2026-12-01' })
  })
  test('a use rule counts only the listed kinds of activity', () => {
    expect(keepState(giffgaff, '2026-12-08')).toMatchObject({ phase: 'ok', deadline: '2027-03-01' })
    const due = keepState(giffgaff, '2027-02-20')
    expect(due).toMatchObject({ phase: 'due', days: 9 })
    expect(keepAdvice(giffgaff, due, '2027-02-20')).toBe('9 天后到期，用一次、充值或买套餐即可续上')
    expect(keepState(club, '2026-12-08').deadline).toBe('2027-07-01') // the top-up does not count
    expect(keepAdvice(club, keepState(club, '2027-06-30'), '2027-06-30')).toBe('1 天后到期，买套餐即可续上')
  })
  test('a validity rule follows the latest reported date and its grace period', () => {
    expect(keepState(celcom, '2026-12-08')).toMatchObject({ phase: 'ok', deadline: '2027-01-10', lost: '2027-03-01' })
    expect(keepAdvice(celcom, keepState(celcom, '2027-01-05'), '2027-01-05')).toBe('有效期还剩 5 天')
    expect(keepState(celcom, '2027-02-01').phase).toBe('grace')
    expect(nextValidity({ ...celcom, keep: { ...celcom.keep, extend: 30 } }, '2026-12-08')).toBe('2027-02-09')
    expect(nextValidity(celcom, '2026-12-08')).toBe('')
    // A later reading from the carrier corrects an estimate, even downwards.
    const read = { ...celcom, logs: [...celcom.logs, log('balance', '2026-12-05', { amount: 0, until: '2027-01-03' })] }
    expect(keepState(read, '2026-12-08').deadline).toBe('2027-01-03')
    expect(keepState(read, '2026-12-04').deadline).toBe('2027-01-10')
  })
  test('rules read as one line', () => {
    expect(keepText(ultra.keep, 'USD')).toBe('每 30 天扣 $3 · 从余额扣 · 宽限期 30 天')
    expect(keepText(giffgaff.keep, 'GBP')).toBe('每 6 个月内至少使用、充值或买套餐一次 · 宽限期 30 天')
    expect(keepText(club.keep, 'HKD')).toBe('每 365 天内至少买套餐一次')
    expect(keepText(celcom.keep, 'MYR')).toBe('有效期制 · 宽限期 50 天')
  })
  test('incomplete or closed numbers have nothing to compute', () => {
    expect(keepState(sim({ kind: 'cycle', fee: 300, every: 0, unit: 'day', since: '' }), '2026-12-08').phase).toBe('none')
    expect(keepState({ ...ultra, closed: '2026-12-01' }, '2026-12-08').phase).toBe('closed')
  })
})

describe('plans, costs and reminders', () => {
  test('running plans end soonest first', () => {
    expect(activePlans(celcom, '2026-12-08').map((p) => [p.log.name, p.started, p.days])).toEqual([['漫游 7 天 5GB', true, 1]])
    expect(activePlans(celcom, '2026-12-10')).toEqual([])
  })
  test('a year of spending counts money paid in, not spending from the balance', () => {
    const auto = sim({ kind: 'cycle', fee: 1000, every: 1, unit: 'month', since: '2026-01-31', cardId: 'c1' }, [], { id: 'auto', currency: 'EUR' })
    const cost = yearCost([ultra, giffgaff, club, celcom, auto], '2026-06-15')
    expect(Object.fromEntries(cost)).toEqual({ EUR: 5000 })
    expect(Object.fromEntries(yearCost([ultra, giffgaff, club, celcom], '2026-12-08'))).toEqual({ USD: 1500, HKD: 6500, MYR: 3000 })
  })
  test('urgent numbers come first and reminders say what to do', () => {
    const on = '2027-03-15'
    expect(simsByUrgency([club, celcom, ultra, giffgaff], on).map((r) => [r.sim.id, r.state.phase])).toEqual([
      ['giff', 'grace'], ['celcom', 'lost'], ['ultra', 'ok'], ['club', 'ok'],
    ])
    const items = agenda(wallet({ sims: [club, celcom, ultra, giffgaff] }), on).filter((i) => i.sim)
    expect(items.map((i) => [i.title, i.detail, i.tone, i.target.logKind])).toEqual([
      ['CelcomDigi 保号', '已过宽限期，号码可能已被回收，确认后标记停用', 'muted', undefined],
      ['giffgaff 保号', '已过期，宽限期还剩 16 天', 'danger', 'use'],
    ])
    const bound = agenda(wallet({ sims: [{ ...giffgaff, cardIds: ['c1', 'c2'] }] }), on)[0]
    expect(bound.detail).toBe('已过期，宽限期还剩 16 天 · 2 张卡用它收验证码')
    const soon = (on: string) => agenda(wallet({ sims: [ultra] }), on).filter((i) => i.sim)
    expect(soon('2027-06-14')).toEqual([]) // reminders start two weeks ahead
    expect(soon('2027-06-20')).toMatchObject([{ title: 'Ultra Mobile 保号', detail: '9 天后扣 $3 时余额不足，请先充值', tone: 'warn' }])
    expect(soon('2027-06-27')[0].tone).toBe('danger')
    const plan = agenda(wallet({ sims: [celcom] }), '2026-12-08').find((i) => i.kind === 'plan')
    expect(plan).toMatchObject({ title: '漫游 7 天 5GB', detail: 'CelcomDigi · 1 天后到期', tone: 'info' })
  })
})

test('an expense knows the SIM entry it paid for', () => {
  const paid = { ...ultra, logs: [...ultra.logs, log('topup', '2026-12-01', { id: 'card', amount: 1000, expenseId: 'e1' })] }
  const w = wallet({ sims: [club, paid] })
  expect(simPayment(w, 'e1')).toMatchObject({ sim: { id: 'ultra' }, log: { id: 'card' } })
  expect(simPayment(w, 'e2')).toBeUndefined()
})
