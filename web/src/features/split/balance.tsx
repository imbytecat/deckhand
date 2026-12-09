import { ToneBadge } from '@/components/page'
import type { Balance } from '@/domain/split'
import { money, moneySum } from '@/lib/money'
import { cn } from 'cn'

/**
 * What is still owed per currency, the largest line first, then what was paid beyond it and what has been paid
 * back. A repayment larger than the debt (or made before any spend) leaves a credit that later shares use up.
 * `idle`: nothing was split yet.
 */
export function BalanceBlock({ rows, label, idle = false, className }: { rows: Balance[]; label: string; idle?: boolean; className?: string }) {
  const owed = rows.filter((b) => b.left > 0)
  const ahead = rows.filter((b) => b.left < 0)
  const paid = rows.filter((b) => b.paid > 0)
  return (
    <div className={cn('space-y-1', className)}>
      <p className="text-xs text-muted-foreground">{label}</p>
      {owed.length ? (
        owed.map((b, i) => (
          <p key={b.currency} className={cn('tabular font-semibold tracking-tight', i === 0 ? 'text-3xl' : 'text-lg')}>
            {money(b.left, b.currency)}
          </p>
        ))
      ) : (
        <div className="flex h-9 items-center">{idle ? <span className="text-3xl font-semibold text-muted-foreground/50">—</span> : <ToneBadge tone="ok">已结清</ToneBadge>}</div>
      )}
      {ahead.length > 0 && <p className="tabular text-xs text-success">多还 {moneySum(ahead.map((b) => [b.currency, -b.left]))}，会抵扣之后的分账</p>}
      {paid.length > 0 && <p className="tabular text-xs text-muted-foreground">已还 {moneySum(paid.map((b) => [b.currency, b.paid]))}</p>}
    </div>
  )
}
