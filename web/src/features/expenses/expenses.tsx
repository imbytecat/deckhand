import { useState } from 'react'
import { getRouteApi } from '@tanstack/react-router'
import { CardSim, Check, ListChecks, Plug, Search, ShoppingBag, X } from 'lucide-react'
import { CardChip } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { EmptyState, PageHeader, Panel } from '@/components/page'
import { PersonDot, PersonTag } from '@/components/person-avatar'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Card, Expense } from '@/domain/model'
import { simLabel, simPayment } from '@/domain/sims'
import { assign } from '@/domain/split'
import { useUpdate, useWallet } from '@/lib/api'
import { formatDate } from '@/lib/dates'
import { money } from '@/lib/money'
import { cn } from '@/lib/utils'

/** Who the expense is charged to, when the split ledger is on. */
function Shares({ expense }: { expense: Expense }) {
  const wallet = useWallet()
  if (!wallet.split.enabled || !expense.shares?.length) return null
  return (
    <span className="flex shrink-0 items-center gap-1">
      {expense.shares.map((s) => {
        const person = wallet.split.people.find((p) => p.id === s.personId)
        return person ? <PersonTag key={s.personId} person={person} note={s.amount < expense.settled ? money(s.amount, expense.to) : undefined} /> : null
      })}
    </span>
  )
}

export function ExpenseRow({
  expense, card, showCard = true, selected, onToggle,
}: { expense: Expense; card: Card; showCard?: boolean; selected?: boolean; onToggle?: () => void }) {
  const open = useEditor()
  const wallet = useWallet()
  const paid = simPayment(wallet, expense.id)
  const foreign = expense.from !== expense.to
  const selecting = onToggle !== undefined
  return (
    <button
      type="button"
      aria-pressed={selecting ? selected : undefined}
      onClick={() => (selecting ? onToggle() : open({ kind: 'expense', expense }))}
      className={cn('flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50', selected && 'bg-primary/[0.04]')}
    >
      {selecting && (
        <span className={cn('grid size-5 shrink-0 place-items-center rounded-md border transition-colors', selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>
          {selected && <Check className="size-3.5" />}
        </span>
      )}
      <div className="tabular w-10 shrink-0 text-center leading-tight">
        <div className="text-sm font-semibold">{formatDate(expense.date, 'd')}</div>
        <div className="text-[10px] text-muted-foreground">{formatDate(expense.date, 'EEE')}</div>
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
          {expense.name}
          {expense.ref && (
            <span title="通过 API 推送" className="shrink-0 text-muted-foreground">
              <Plug className="size-3.5" />
            </span>
          )}
          {paid && (
            <span title={`手机卡 ${simLabel(paid.sim)} 的记录`} className="shrink-0 text-muted-foreground">
              <CardSim className="size-3.5" />
            </span>
          )}
        </p>
        {showCard ? <CardChip card={card} showBank={false} className="text-xs text-muted-foreground" /> : (
          <p className="text-xs text-muted-foreground">{expense.source === 'manual' ? '按账单入账金额' : expense.source === 'market' ? '参考汇率折算' : '本币消费'}</p>
        )}
      </div>
      <Shares expense={expense} />
      <div className="shrink-0 text-right">
        <p className="tabular text-sm font-semibold">{money(expense.original, expense.from)}</p>
        {foreign && <p className="tabular text-xs text-muted-foreground">{(expense.source === 'market' ? '≈ ' : '') + money(expense.settled, expense.to)}</p>}
      </div>
    </button>
  )
}

/** Floating bar for charging the selected expenses to a person in one go. */
function SplitBar({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const wallet = useWallet()
  const { update, pending } = useUpdate()
  const apply = (personId: string | null, message: string) =>
    update((w) => assign(w, ids, personId), message).then(onDone)
  return (
    <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 md:bottom-6 md:pl-[var(--sidebar-width)]">
      <div className="flex max-w-full flex-wrap items-center gap-2 rounded-2xl bg-popover p-2 pl-4 shadow-xl ring-1 ring-foreground/10">
        <span className="tabular text-sm font-medium">已选 {ids.length} 笔</span>
        <span className="mx-1 h-4 w-px bg-border" />
        {wallet.split.people.map((p) => (
          <Button key={p.id} size="sm" disabled={!ids.length || pending} onClick={() => void apply(p.id, `已划给${p.name}`)}>
            <PersonDot person={p} className="ring-2 ring-primary-foreground/40" />
            划给{p.name}
          </Button>
        ))}
        <Button size="sm" variant="outline" disabled={!ids.length || pending} onClick={() => void apply(null, '已取消分账')}>
          取消分账
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="退出批量分账" onClick={onDone}>
          <X />
        </Button>
      </div>
    </div>
  )
}

const route = getRouteApi('/_app/expenses')

export function ExpensesPage() {
  const wallet = useWallet()
  const open = useEditor()
  const { card = 'all' } = route.useSearch()
  const navigate = route.useNavigate()
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const list = wallet.expenses.filter((e) => (card === 'all' || e.cardId === card) && (!q || e.name.toLowerCase().includes(q))).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  const months = new Map<string, Expense[]>()
  for (const e of list) months.set(e.date.slice(0, 7), [...(months.get(e.date.slice(0, 7)) ?? []), e])
  const byId = (id: string) => wallet.cards.find((c) => c.id === id)!
  const selected = wallet.cards.find((c) => c.id === card)
  const canSplit = wallet.split.enabled && wallet.split.people.length > 0
  const toggle = (ids: string[], on: boolean) =>
    setPicked((set) => {
      const next = new Set(set)
      for (const id of ids) if (on) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <>
      <PageHeader
        title="消费"
        description="原币和入账金额分开记录；达标任务会自动统计这里的消费"
        actions={
          <>
            {canSplit && (
              <Button variant={picked ? 'secondary' : 'outline'} onClick={() => setPicked(picked ? null : new Set())} disabled={!wallet.expenses.length}>
                <ListChecks />
                {picked ? '退出批量分账' : '批量分账'}
              </Button>
            )}
            <Button onClick={() => open({ kind: 'expense', cardId: selected?.id })} disabled={!wallet.cards.length}>
              记一笔
            </Button>
          </>
        }
      />
      {!wallet.expenses.length ? (
        <EmptyState icon={ShoppingBag} title="还没有消费记录" description="记录消费后，年费刷免、首刷礼这类任务的进度会自动更新。">
          <Button onClick={() => open({ kind: 'expense' })} disabled={!wallet.cards.length}>
            记一笔
          </Button>
        </EmptyState>
      ) : (
        <div className={cn('space-y-8', picked && 'pb-24')}>
          <div className="flex flex-col gap-3 sm:flex-row">
          <Select value={card} onValueChange={(v) => void navigate({ search: v === 'all' ? {} : { card: v as string } })}>
            <SelectTrigger className="w-full sm:w-72">
              <SelectValue>{() => (selected ? <CardChip card={selected} /> : '全部卡片')}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部卡片</SelectItem>
              {wallet.cards.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <CardChip card={c} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <InputGroup className="sm:w-64">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput placeholder="搜索消费说明" value={query} onChange={(e) => setQuery(e.target.value)} />
          </InputGroup>
          </div>
          {[...months].map(([month, rows]) => {
            const totals = new Map<string, number>()
            for (const e of rows) totals.set(e.to, (totals.get(e.to) ?? 0) + e.settled)
            const all = picked !== null && rows.every((e) => picked.has(e.id))
            return (
              <section key={month} className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="flex items-baseline gap-3 text-[15px] font-semibold">
                    {formatDate(month + '-01', 'yyyy年M月')}
                    {picked && (
                      <button type="button" className="text-xs font-normal text-info hover:underline" onClick={() => toggle(rows.map((e) => e.id), !all)}>
                        {all ? '取消全选' : '全选本月'}
                      </button>
                    )}
                  </h2>
                  <p className="tabular text-xs text-muted-foreground">
                    {rows.length} 笔 · {[...totals].map(([c, a]) => money(a, c)).join(' + ')}
                  </p>
                </div>
                <Panel className="divide-y overflow-hidden">
                  {rows.map((e) => (
                    <ExpenseRow
                      key={e.id}
                      expense={e}
                      card={byId(e.cardId)}
                      selected={picked?.has(e.id)}
                      onToggle={picked ? () => toggle([e.id], !picked.has(e.id)) : undefined}
                    />
                  ))}
                </Panel>
              </section>
            )
          })}
          {!list.length && <p className="py-10 text-center text-sm text-muted-foreground">{q ? '没有匹配的消费' : '这张卡还没有消费记录'}</p>}
        </div>
      )}
      {picked && <SplitBar ids={[...picked]} onDone={() => setPicked(null)} />}
    </>
  )
}
