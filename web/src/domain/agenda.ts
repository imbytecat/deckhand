import { daysUntil, today, type ISODate } from '@/lib/dates'
import { money } from '@/lib/money'
import { feeDates, statementPrompts } from './billing'
import type { Card, Sim, SimLogKind, Wallet } from './model'
import { measure, needText, progress } from './perks'
import { activePlans, keepAdvice, keepState, simLabel, suggestedKind } from './sims'

export type AgendaKind = 'bill' | 'statement' | 'quota' | 'goal' | 'fee' | 'keep' | 'plan'
export type AgendaItem = {
  key: string
  kind: AgendaKind
  date: ISODate
  title: string
  detail: string
  card?: Card
  sim?: Sim
  tone: 'danger' | 'warn' | 'info' | 'muted'
  /** What the row links to. */
  target: { cardId?: string; billId?: string; perkId?: string; simId?: string; logKind?: SimLogKind }
}

/** Everything that needs attention soon, oldest first. */
export function agenda(w: Wallet, on: ISODate = today()): AgendaItem[] {
  const card = (id: string) => w.cards.find((c) => c.id === id)
  const items: AgendaItem[] = []

  for (const b of w.bills) {
    const days = daysUntil(b.due, on)
    if (b.paid || days > 21) continue
    items.push({
      key: 'bill-' + b.id, kind: 'bill', date: b.due, card: card(b.cardId),
      title: '还款 ' + money(b.amount, b.currency),
      detail: days < 0 ? `已逾期 ${-days} 天` : days === 0 ? '今天到期' : `${days} 天后到期`,
      tone: days <= 0 ? 'danger' : days <= 3 ? 'warn' : 'info',
      target: { billId: b.id },
    })
  }
  for (const p of statementPrompts(w, on)) {
    if (daysUntil(p.statement, on) < -20) continue
    items.push({
      key: 'statement-' + p.card.id, kind: 'statement', date: p.statement, card: p.card,
      title: '录入本期账单',
      detail: p.spend.length ? `本期已记 ${p.spend.reduce((n, s) => n + s.count, 0)} 笔，合计 ${p.spend.map((s) => money(s.amount, s.currency)).join(' + ')}` : '账单日已过，金额待补',
      tone: 'muted', target: { cardId: p.card.id },
    })
  }
  for (const c of w.cards) {
    const fee = feeDates(c, on)
    if (fee && c.fee !== 0 && !fee.next.record && daysUntil(fee.next.date, on) <= 45) {
      items.push({
        key: 'fee-' + c.id, kind: 'fee', date: fee.next.date, card: c,
        title: c.fee === null ? '年费待核实' : '年费 ' + money(c.fee, c.currencies[0]),
        detail: `${daysUntil(fee.next.date, on)} 天后扣费`, tone: 'warn', target: { cardId: c.id },
      })
    }
  }
  for (const p of w.perks) {
    if (p.type === 'info') continue
    const pr = progress(p, w, on)
    if (pr.window.state !== 'active' || pr.daysLeft === null) continue
    const first = card(p.cardIds[0])
    if (p.type === 'quota' && !pr.exhausted && pr.daysLeft <= 14) {
      items.push({
        key: 'perk-' + p.id, kind: 'quota', date: pr.window.end, card: first,
        title: p.name, detail: `剩 ${measure(p, pr.left)} · ${pr.resets ? '到期清零' : '即将到期'}`,
        tone: 'warn', target: { perkId: p.id },
      })
    }
    if (p.type === 'goal' && !pr.done && (pr.reached || pr.daysLeft <= 45)) {
      items.push({
        key: 'perk-' + p.id, kind: 'goal', date: pr.window.end, card: first, title: p.name,
        detail: pr.reached ? '已达标，确认后标记兑现' : needText(p, pr),
        tone: pr.reached ? 'info' : pr.daysLeft <= 14 ? 'danger' : 'warn',
        target: { perkId: p.id },
      })
    }
  }
  for (const s of w.sims) {
    const state = keepState(s, on)
    const { phase, deadline, days, lost } = state
    // Reminders start two weeks ahead and stay for a month after the number is likely gone.
    const show = (phase === 'due' && days! <= 14) || phase === 'grace' || (phase === 'lost' && daysUntil(lost!, on) >= -30)
    if (show) {
      const verifies = s.cardIds.length ? ` · ${s.cardIds.length} 张卡用它收验证码` : ''
      // A number that is likely gone needs checking, not a top-up: the row opens it so it can be marked closed.
      items.push({
        key: 'keep-' + s.id, kind: 'keep', date: deadline!, sim: s, title: simLabel(s) + ' 保号',
        detail: keepAdvice(s, state, on) + verifies,
        tone: phase === 'lost' ? 'muted' : phase === 'due' && days! > 3 ? 'warn' : 'danger',
        target: { simId: s.id, ...(phase !== 'lost' && { logKind: suggestedKind(s.keep) }) },
      })
    }
    if (phase === 'closed') continue
    for (const p of activePlans(s, on)) {
      if (!p.started || p.days > 2) continue
      items.push({
        key: 'plan-' + p.log.id, kind: 'plan', date: p.log.end, sim: s, title: p.log.name,
        detail: `${simLabel(s)} · ${p.days ? `${p.days} 天后` : '今天'}到期`, tone: 'info', target: { simId: s.id },
      })
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date))
}
