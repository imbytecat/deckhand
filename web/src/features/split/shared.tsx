import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, HandCoins } from 'lucide-react'
import { NetworkBadge } from '@/components/card-face'
import { Panel, Section, ToneBadge } from '@/components/page'
import { Button } from '@/components/ui/button'
import { balances, ledger } from '@/domain/split'
import { memberId, useLinkActions, useSharedWithMe, type SharedLedger } from '@/lib/api'
import { formatDate } from '@/lib/dates'
import { money } from '@/lib/money'
import { cn } from '@/lib/utils'

/** The split helpers work on anything shaped like a wallet's expenses and split ledger; you are its only person. */
const asWallet = (view: SharedLedger) => ({
  expenses: view.expenses,
  split: { enabled: true, people: [{ id: memberId, name: '我', color: 'slate' as const }], settlements: view.settlements },
})

function SharedLedgerCard({ view }: { view: SharedLedger }) {
  const { leave } = useLinkActions()
  const [confirming, setConfirming] = useState(false)
  const w = asWallet(view)
  const rows = balances(w).get(memberId) ?? []
  const owed = rows.filter((b) => b.left > 0)
  const paid = rows.filter((b) => b.paid > 0)
  const entries = ledger(w)
  const card = (id: string) => view.cards.find((c) => c.id === id)
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-start gap-4 p-5">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate text-sm text-muted-foreground">{view.owner} 记给你的账</p>
          <p className="pt-2 text-xs text-muted-foreground">你还欠 TA</p>
          {owed.length ? (
            owed.map((b, i) => (
              <p key={b.currency} className={cn('tabular font-semibold tracking-tight', i === 0 ? 'text-3xl' : 'text-lg')}>
                {money(b.left, b.currency)}
              </p>
            ))
          ) : (
            <div className="flex h-9 items-center">
              <ToneBadge tone="ok">已结清</ToneBadge>
            </div>
          )}
          {paid.length > 0 && <p className="tabular text-xs text-muted-foreground">已还 {paid.map((b) => money(b.paid, b.currency)).join(' + ')}</p>}
        </div>
        <Button
          size="sm"
          variant={confirming ? 'destructive' : 'ghost'}
          className={cn(!confirming && 'text-muted-foreground')}
          disabled={leave.isPending}
          onClick={() => (confirming ? leave.mutate(view.id) : setConfirming(true))}
        >
          {confirming ? '确认不再查看' : '不再查看'}
        </Button>
      </div>
      {entries.length > 0 && (
        <div className="divide-y border-t">
          {entries.map((e) => {
            const c = e.kind === 'share' ? card(e.expense.cardId) : undefined
            return (
              <div key={e.key} className="flex items-center gap-3 px-5 py-3">
                <div className="tabular w-10 shrink-0 text-center leading-tight">
                  <div className="text-sm font-semibold">{formatDate(e.date, 'd')}</div>
                  <div className="text-[10px] text-muted-foreground">{formatDate(e.date, 'M月')}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{e.kind === 'share' ? e.expense.name : '你已还款'}</p>
                  {c && (
                    <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                      <NetworkBadge network={c.network} className="h-4 w-6" />
                      {c.bank} {c.name}
                    </p>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <p className={cn('tabular text-sm font-semibold', e.kind === 'settlement' && 'text-success')}>
                    {e.kind === 'settlement' ? '−' : ''}
                    {money(e.amount, e.currency)}
                  </p>
                  {e.kind === 'share' && e.amount < e.expense.settled && <p className="tabular text-xs text-muted-foreground">共 {money(e.expense.settled, e.currency)}</p>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Panel>
  )
}

/** Ledgers other accounts share with you, read-only. */
export function SharedLedgers() {
  const shared = useSharedWithMe()
  const views = shared.data ?? []
  if (!views.length) return null
  return (
    <Section title="别人记给我的账" description="对方划给你的消费和你的还款，由对方维护，这里只能查看">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {views.map((v) => (
          <SharedLedgerCard key={v.id} view={v} />
        ))}
      </div>
    </Section>
  )
}

/** One line per person you still owe, for the overview. */
export function SharedSummary() {
  const shared = useSharedWithMe()
  const owing = (shared.data ?? []).flatMap((v) => {
    const left = (balances(asWallet(v)).get(memberId) ?? []).filter((b) => b.left > 0)
    return left.length ? [{ id: v.id, owner: v.owner, left }] : []
  })
  if (!owing.length) return null
  return (
    <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-warning/15 text-[color-mix(in_oklch,var(--warning),black_25%)] dark:text-warning">
        <HandCoins className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5 text-sm">
        {owing.map((o) => (
          <p key={o.id} className="truncate">
            你还欠 <span className="font-medium">{o.owner}</span>{' '}
            <span className="tabular font-semibold">{o.left.map((b) => money(b.left, b.currency)).join(' + ')}</span>
          </p>
        ))}
      </div>
      <Button size="sm" variant="outline" render={<Link to="/split" />}>
        查看明细 <ArrowRight />
      </Button>
    </Panel>
  )
}
