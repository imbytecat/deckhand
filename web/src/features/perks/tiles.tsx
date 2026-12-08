import { Check, ChevronRight } from 'lucide-react'
import { CardChip, NetworkBadge } from '@/components/card-face'
import { usePerkSheet } from '@/components/editor-context'
import { Meter, StatusBadge } from '@/components/page'
import { PerkGlyph } from '@/components/perk-icon'
import { Button } from '@/components/ui/button'
import { uid, type Card, type Perk } from '@/domain/model'
import { measure, needText, progress, statusOf } from '@/domain/perks'
import { useUpdate, useWallet } from '@/lib/api'
import { formatShort, relativeDays, today } from '@/lib/dates'
import { money } from '@/lib/money'
import { cn } from '@/lib/utils'

function CardsLine({ perk, cards }: { perk: Perk; cards: Card[] }) {
  const own = cards.filter((c) => perk.cardIds.includes(c.id))
  if (own.length === 1) return <CardChip card={own[0]} className="text-xs" />
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {own.slice(0, 3).map((c) => (
        <NetworkBadge key={c.id} network={c.network} className="h-4 w-6" />
      ))}
      {own.length} 张卡共享
    </span>
  )
}

export function PerkTile({ perk, showCards = true }: { perk: Perk; showCards?: boolean }) {
  const wallet = useWallet()
  const show = usePerkSheet()
  const { update, pending } = useUpdate()
  const p = progress(perk, wallet)
  const status = statusOf(perk, p)
  const byCount = perk.count > 0
  const active = p.window.state === 'active'

  const quickUse = () =>
    update(
      (w) => ({ ...w, perks: w.perks.map((x) => (x.id === perk.id ? { ...x, logs: [...x.logs, { id: uid(), date: today(), count: 1, amount: 0, note: '', done: false }] } : x)) }),
      `${perk.name}：已记录 1 ${perk.unit}`,
    )

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => show(perk.id)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), show(perk.id))}
      className={cn(
        'group flex cursor-pointer flex-col gap-4 rounded-3xl bg-card p-4 text-left shadow-xs ring-1 ring-foreground/[0.06] transition hover:shadow-md hover:ring-foreground/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:ring-foreground/10',
        !active && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-3">
        <PerkGlyph icon={perk.icon} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{perk.name}</div>
          {showCards && (
            <div className="mt-0.5 min-w-0">
              <CardsLine perk={perk} cards={wallet.cards} />
            </div>
          )}
        </div>
        {/* Routine states are obvious from the numbers; only flag the ones that need attention. */}
        {(perk.type === 'goal' || status.label !== '可用') && <StatusBadge status={status} className="shrink-0" />}
      </div>

      {perk.type === 'quota' && (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="tabular text-2xl font-semibold tracking-tight">
              {byCount ? p.left : money(p.left, perk.currency, { trim: true })}
              <span className="ml-1 text-sm font-normal text-muted-foreground">/ {measure(perk, byCount ? perk.count : perk.amount)}</span>
            </span>
          </div>
          {/* A battery: full means everything is still available. */}
          <Meter value={p.left} max={byCount ? perk.count : perk.amount} tone={status.tone === 'warn' ? 'warn' : 'ok'} />
        </div>
      )}
      {perk.type === 'goal' && (
        <div className="space-y-2">
          {perk.count > 0 && (
            <div className="space-y-1">
              <div className="tabular flex justify-between text-xs text-muted-foreground">
                <span>笔数</span>
                <span className="text-foreground">{p.count} / {perk.count}</span>
              </div>
              <Meter value={p.count} max={perk.count} tone={p.count >= perk.count ? 'ok' : 'info'} />
            </div>
          )}
          {perk.amount > 0 && (
            <div className="space-y-1">
              <div className="tabular flex justify-between text-xs text-muted-foreground">
                <span>金额</span>
                <span className="text-foreground">
                  {money(p.amount, perk.currency, { trim: true })} / {money(perk.amount, perk.currency, { trim: true })}
                </span>
              </div>
              <Meter value={p.amount} max={perk.amount} tone={p.amount >= perk.amount ? 'ok' : 'info'} />
            </div>
          )}
        </div>
      )}

      <div className="mt-auto flex min-h-7 items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">
          {p.window.state === 'upcoming'
            ? `${formatShort(perk.start)} 生效`
            : p.window.state === 'ended'
              ? `${formatShort(perk.end)} 已结束`
              : perk.type === 'goal'
                ? p.done
                  ? '本期已兑现'
                  : p.reached
                    ? '已达标，兑现后点开标记'
                    : needText(perk, p)
                : p.daysLeft === null
                  ? '长期有效'
                  : p.resets
                    ? `${formatShort(p.resets)} 重置 · ${relativeDays(p.resets)}`
                    : `${formatShort(p.window.end)} 到期 · 剩 ${Math.max(0, p.daysLeft)} 天`}
        </span>
        {perk.type === 'goal' && active && p.daysLeft !== null && !p.done && (
          <span className="tabular shrink-0">{p.daysLeft === 0 ? '今天截止' : `剩 ${p.daysLeft} 天`}</span>
        )}
        {perk.type === 'quota' && byCount && active && !p.exhausted && (
          <Button
            size="xs"
            variant="secondary"
            disabled={pending}
            onClick={(e) => {
              e.stopPropagation()
              void quickUse()
            }}
          >
            <Check />
            用 1 {perk.unit}
          </Button>
        )}
      </div>
    </div>
  )
}

export function InfoRow({ perk }: { perk: Perk }) {
  const wallet = useWallet()
  const show = usePerkSheet()
  return (
    <button type="button" onClick={() => show(perk.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50">
      <PerkGlyph icon={perk.icon} className="size-8" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{perk.name}</div>
        <div className="truncate text-xs text-muted-foreground">{perk.notes || '查看说明'}</div>
      </div>
      <span className="hidden max-w-48 shrink-0 sm:block">
        <CardsLine perk={perk} cards={wallet.cards} />
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}
