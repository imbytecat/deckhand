import { Link } from '@tanstack/react-router'
import { Check, ExternalLink, MinusCircle, Pencil, PlusCircle, Trash2, Undo2, X } from 'lucide-react'
import { CardChip } from '@/components/card-face'
import { ConfirmButton } from '@/components/confirm-button'
import { useEditor } from '@/components/editor-context'
import { Meter, StatusBadge } from '@/components/page'
import { PerkGlyph } from '@/components/perk-icon'
import { Button } from '@/components/ui/button'
import { SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { modify, newestFirst, type Perk } from '@/domain/model'
import { cadenceName, measure, perkTypeName, progress, recordUse, ruleText, spendIn, statusOf, type Progress } from '@/domain/perks'
import { useUpdate, useWallet } from '@/lib/api'
import { formatDate, formatShort, relativeDays, today } from '@/lib/dates'
import { money } from '@/lib/money'
import { cn } from 'cn'

function QuotaSummary({ perk, p }: { perk: Perk; p: Progress }) {
  const byCount = perk.count > 0
  const limit = byCount ? perk.count : perk.amount
  const used = byCount ? p.count : p.amount
  return (
    <div className="space-y-3">
      <div className="flex items-baseline gap-2">
        <span className="tabular text-4xl font-semibold tracking-tight">{byCount ? p.left : money(p.left, perk.currency, { trim: true })}</span>
        <span className="text-sm text-muted-foreground">
          {byCount ? perk.unit + ' 可用' : '可用'} · 共 {measure(perk, limit)}
        </span>
      </div>
      <Meter value={used} max={limit} tone={p.exhausted ? 'muted' : 'ok'} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>已用 {measure(perk, used)}</span>
        {p.cap && (
          <span>
            {perk.cap.cadence === 'none' ? '累计' : cadenceName[perk.cap.cadence]}上限：已用 {measure(perk, p.cap.used, byCount)} / {measure(perk, p.cap.limit, byCount)}
          </span>
        )}
        {p.resets && <span>下次重置：{formatShort(p.resets)}</span>}
        {p.value > 0 && <span>本期价值约 {money(p.value, perk.currency, { trim: true })}</span>}
      </div>
    </div>
  )
}

function GoalSummary({ perk, p }: { perk: Perk; p: Progress }) {
  const rows = [
    ...(perk.count ? [{ label: '消费笔数', value: p.count, max: perk.count, text: `${p.count} / ${perk.count} ${perk.unit}` }] : []),
    ...(perk.amount ? [{ label: '消费金额', value: p.amount, max: perk.amount, text: `${money(p.amount, perk.currency, { trim: true })} / ${money(perk.amount, perk.currency, { trim: true })}` }] : []),
  ]
  return (
    <div className="space-y-4">
      {rows.map((r) => (
        <div key={r.label} className="space-y-1.5">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{r.label}</span>
            <span className="tabular font-medium">{r.text}</span>
          </div>
          <Meter value={r.value} max={r.max} tone={r.value >= r.max ? 'ok' : 'info'} />
        </div>
      ))}
      {rows.length > 1 && <p className="text-xs text-muted-foreground">{perk.logic === 'all' ? '两项都需达到' : '达到任一即可'}</p>}
    </div>
  )
}

export function PerkSheet({ perkId, onClose }: { perkId: string; onClose: () => void }) {
  const wallet = useWallet()
  const open = useEditor()
  const { update, pending } = useUpdate()
  const perk = wallet.perks.find((x) => x.id === perkId)
  if (!perk) return <div className="p-6 text-sm text-muted-foreground">这项权益已被删除。</div>
  const p = progress(perk, wallet)
  const status = statusOf(perk, p)
  const cards = wallet.cards.filter((c) => perk.cardIds.includes(c.id))
  const active = p.window.state === 'active'
  const setPerk = (change: (x: Perk) => Perk, message?: string) => void update((w) => ({ ...w, perks: modify(w.perks, perk.id, change) }), message)
  const logs = newestFirst(perk.logs)
  const remove = () => void update((w) => ({ ...w, perks: w.perks.filter((x) => x.id !== perk.id) }), `已删除权益「${perk.name}」`).then((saved) => saved && onClose())

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-4 border-b p-6 pr-12">
        <div className="flex items-start gap-3">
          <PerkGlyph icon={perk.icon} className="size-11 rounded-2xl" />
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-lg leading-snug">{perk.name}</SheetTitle>
            <SheetDescription className="mt-0.5">
              {perkTypeName[perk.type].full}
              {ruleText(perk) && ' · ' + ruleText(perk)}
            </SheetDescription>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={status} />
          {p.window.end && perk.type !== 'info' && (
            <span className="text-xs text-muted-foreground">
              本期 {formatShort(p.window.start)} – {formatShort(p.window.end)}
              {active && p.daysLeft !== null && ` · ${p.daysLeft === 0 ? '今天截止' : '剩 ' + p.daysLeft + ' 天'}`}
            </span>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6">
        {perk.type === 'quota' && <QuotaSummary perk={perk} p={p} />}
        {perk.type === 'goal' && <GoalSummary perk={perk} p={p} />}

        {perk.type === 'goal' && p.reached && !p.done && (
          <p className="text-xs text-muted-foreground">已达标。拿到奖励或年费减免后，点「标记兑现」记录结果。</p>
        )}
        <div className="flex flex-wrap gap-2">
          {perk.type === 'quota' && perk.count > 0 && (
            <Button
              disabled={!active || p.exhausted || pending}
              onClick={() => void update((w) => recordUse(w, perk.id), `已记录「${perk.name}」使用 1 ${perk.unit}`)}
            >
              <Check />
              用了 1 {perk.unit}
            </Button>
          )}
          {perk.type !== 'info' && (
            <Button variant={perk.type === 'quota' && perk.count > 0 ? 'outline' : 'default'} disabled={p.window.state === 'upcoming'} onClick={() => open({ kind: 'use', perk })}>
              {perk.type === 'goal' ? (p.reached && !p.done ? '标记兑现' : '补记进度') : '记录使用'}
            </Button>
          )}
          <Button variant="outline" onClick={() => open({ kind: 'perk', perk })}>
            <Pencil />
            编辑权益
          </Button>
          <ConfirmButton confirmLabel="确认删除权益" warning={`将删除「${perk.name}」和它的全部使用记录，无法恢复`} onConfirm={remove} pending={pending} className="h-8 hover:text-destructive">
            <Trash2 />
            删除权益
          </ConfirmButton>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-muted-foreground">适用卡片</h3>
          <div className="space-y-1.5">
            {cards.map((c) => (
              <Link key={c.id} to="/cards/$cardId" params={{ cardId: c.id }} onClick={onClose} className="flex rounded-xl px-2 py-1.5 text-sm hover:bg-muted">
                <CardChip card={c} />
              </Link>
            ))}
          </div>
        </div>

        {perk.type === 'goal' && perk.auto && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground">本期计入的消费 · {p.counted.length} 笔</h3>
            {/* A spend whose original and billed currencies both differ from the perk's has no amount to add, or to compare with a minimum. */}
            {p.unpriced > 0 && (
              <p className="text-xs text-muted-foreground">
                {perk.minSpend
                  ? `另有 ${p.unpriced} 笔不是 ${perk.currency} 的消费无法和「单笔至少」比较，没有计入`
                  : `其中 ${p.unpriced} 笔不是 ${perk.currency} 的消费只计笔数，不计金额`}
              </p>
            )}
            <ul className="divide-y rounded-2xl border text-sm">
              {[...p.counted, ...p.excluded].sort((a, b) => b.date.localeCompare(a.date)).map((e) => {
                const out = perk.excluded.includes(e.id)
                const spend = spendIn(e, perk.currency)
                return (
                  <li key={e.id} className={cn('flex items-center gap-3 px-3 py-2', out && 'text-muted-foreground')}>
                    <span className="tabular w-12 shrink-0 text-xs text-muted-foreground">{formatDate(e.date, 'M/d')}</span>
                    <span className={cn('min-w-0 flex-1 truncate', out && 'line-through')}>{e.name}</span>
                    <span className="tabular shrink-0">{spend === null ? money(e.original, e.from) : money(spend, perk.currency)}</span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={out ? '重新计入这笔消费' : '不计入这笔消费'}
                      title={out ? '重新计入这笔消费' : '不计入这笔消费（如还款、取现、不合资格的交易）'}
                      onClick={() => setPerk((x) => ({ ...x, excluded: out ? x.excluded.filter((id) => id !== e.id) : [...x.excluded, e.id] }))}
                    >
                      {out ? <PlusCircle /> : <MinusCircle />}
                    </Button>
                  </li>
                )
              })}
              {/* With a minimum, smaller spends are left out of the list, so an empty one does not mean there were none. */}
              {!p.counted.length && !p.excluded.length && (
                <li className="px-3 py-4 text-center text-xs text-muted-foreground">
                  {perk.minSpend
                    ? `本期适用卡片还没有单笔满 ${money(perk.minSpend, perk.currency, { trim: true })} 的消费`
                    : '本期适用卡片还没有消费记录；在「消费」页记一笔后会自动计入'}
                </li>
              )}
            </ul>
          </div>
        )}

        {perk.type !== 'info' && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground">{perk.type === 'goal' ? '手动补记的记录' : '使用记录'}</h3>
            {logs.length ? (
              <ul className="divide-y rounded-2xl border text-sm">
                {logs.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="tabular w-20 shrink-0 text-xs text-muted-foreground">{formatShort(l.date)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {l.done ? (
                        <span className="font-medium text-success">已兑现</span>
                      ) : (
                        [l.count ? `${l.count} ${perk.unit}` : '', l.amount ? money(l.amount, perk.currency) : ''].filter(Boolean).join(' · ')
                      )}
                      {l.note && <span className="text-muted-foreground"> {l.note}</span>}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="撤销这条记录（删除后无法恢复）"
                      onClick={() => setPerk((x) => ({ ...x, logs: x.logs.filter((y) => y.id !== l.id) }), `已撤销「${perk.name}」的一条记录`)}
                    >
                      {l.date === today() ? <Undo2 /> : <X />}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">{perk.type === 'goal' ? '还没有手动补记；银行口径与消费记录不一致时，可点上方「补记进度」' : '还没有使用记录，点上方「记录使用」添加'}</p>
            )}
          </div>
        )}

        {(perk.notes || perk.source) && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground">条款与说明</h3>
            {perk.notes && <p className="text-sm leading-relaxed whitespace-pre-wrap">{perk.notes}</p>}
            {perk.source && (
              <a href={perk.source} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-info hover:underline">
                查看原始条款 <ExternalLink className="size-3.5" />
              </a>
            )}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {p.window.state === 'upcoming' ? `${relativeDays(perk.start)}生效` : `生效于 ${formatShort(perk.start)}`}
          {perk.end && ` · ${p.window.state === 'ended' ? '已于' : ''}${formatShort(perk.end)}${p.window.state === 'ended' ? '结束' : ' 截止'}`}
        </p>
      </div>
    </div>
  )
}
