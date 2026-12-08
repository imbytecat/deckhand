import { Link, getRouteApi } from '@tanstack/react-router'
import { ArrowRight, HandCoins, Link2, ListChecks, Pencil, UserPlus } from 'lucide-react'
import { CardChip } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { EmptyState, PageHeader, Panel, Section, ToneBadge } from '@/components/page'
import { PersonAvatar, PersonTag } from '@/components/person-avatar'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Person } from '@/domain/model'
import { balances, ledger, type Balance, type LedgerEntry } from '@/domain/split'
import { useSharedWithMe, useSplitLinks, useWallet, type LinkState } from '@/lib/api'
import { formatDate } from '@/lib/dates'
import { money } from '@/lib/money'
import { cn } from '@/lib/utils'
import { SharedLedgers } from './shared'

const route = getRouteApi('/_app/split')

function PersonCard({ person, rows, selected, onSelect, link }: { person: Person; rows: Balance[]; selected: boolean; onSelect: () => void; link?: LinkState }) {
  const open = useEditor()
  const owed = rows.filter((b) => b.left > 0)
  const count = rows.reduce((n, b) => n + b.count, 0)
  const paid = rows.filter((b) => b.paid > 0)
  return (
    <Panel className={cn('flex flex-col gap-5 p-5 transition', selected && 'ring-2 ring-primary')}>
      <div className="flex items-center gap-3">
        <PersonAvatar person={person} className="size-10 text-base" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{person.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {count ? `${count} 笔消费` : '还没有划分消费'}
            {link && (link.accepted ? ` · 已关联 ${link.member}` : link.expires ? ' · 等待对方接受邀请' : ' · 邀请链接已过期')}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`关联 ${person.name} 的账号`}
          title={link?.accepted ? '已关联账号' : '关联账号'}
          className={cn(link?.accepted && 'text-success')}
          onClick={() => open({ kind: 'link', person })}
        >
          <Link2 />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`编辑 ${person.name}`} onClick={() => open({ kind: 'person', person })}>
          <Pencil />
        </Button>
      </div>
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">待还</p>
        {owed.length ? (
          owed.map((b, i) => (
            <p key={b.currency} className={cn('tabular font-semibold tracking-tight', i === 0 ? 'text-3xl' : 'text-lg')}>
              {money(b.left, b.currency)}
            </p>
          ))
        ) : (
          <div className="flex h-9 items-center">{count ? <ToneBadge tone="ok">已结清</ToneBadge> : <span className="text-3xl font-semibold text-muted-foreground/50">—</span>}</div>
        )}
        {paid.length > 0 && <p className="tabular text-xs text-muted-foreground">已还 {paid.map((b) => money(b.paid, b.currency)).join(' + ')}</p>}
      </div>
      <div className="mt-auto flex gap-2">
        <Button size="sm" className="flex-1" disabled={!owed.length} onClick={() => open({ kind: 'settlement', personId: person.id })}>
          <HandCoins />
          记录还款
        </Button>
        <Button size="sm" variant={selected ? 'secondary' : 'outline'} onClick={onSelect}>
          {selected ? '显示全部' : '只看 TA'}
        </Button>
      </div>
    </Panel>
  )
}

function Entry({ entry, person, showPerson }: { entry: LedgerEntry; person?: Person; showPerson: boolean }) {
  const open = useEditor()
  const wallet = useWallet()
  const card = entry.kind === 'share' ? wallet.cards.find((c) => c.id === entry.expense.cardId) : undefined
  const partial = entry.kind === 'share' && entry.amount < entry.expense.settled
  return (
    <button
      type="button"
      onClick={() => (entry.kind === 'share' ? open({ kind: 'expense', expense: entry.expense }) : open({ kind: 'settlement', settlement: entry.settlement }))}
      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
    >
      <div className="tabular w-10 shrink-0 text-center leading-tight">
        <div className="text-sm font-semibold">{formatDate(entry.date, 'd')}</div>
        <div className="text-[10px] text-muted-foreground">{formatDate(entry.date, 'M月')}</div>
      </div>
      <div className="min-w-0 flex-1">
        {entry.kind === 'share' ? (
          <>
            <p className="truncate text-sm font-medium">{entry.expense.name}</p>
            {card && <CardChip card={card} showBank={false} className="text-xs text-muted-foreground" />}
          </>
        ) : (
          <>
            <p className="truncate text-sm font-medium">收到还款</p>
            <p className="truncate text-xs text-muted-foreground">{entry.settlement.note || '—'}</p>
          </>
        )}
      </div>
      {showPerson && person && <PersonTag person={person} />}
      <div className="shrink-0 text-right">
        <p className={cn('tabular text-sm font-semibold', entry.kind === 'settlement' && 'text-success')}>
          {entry.kind === 'settlement' ? '−' : ''}
          {money(entry.amount, entry.currency)}
        </p>
        {partial && <p className="tabular text-xs text-muted-foreground">共 {money(entry.expense.settled, entry.currency)}</p>}
      </div>
    </button>
  )
}

export function SplitPage() {
  const wallet = useWallet()
  const open = useEditor()
  const { person: filter } = route.useSearch()
  const navigate = route.useNavigate()
  const people = wallet.split.people
  const table = balances(wallet)
  const entries = ledger(wallet, filter)
  const byId = (id: string) => people.find((p) => p.id === id)
  const links = useSplitLinks(wallet.split.enabled)
  const incoming = useSharedWithMe()
  const others = incoming.data?.length ?? 0

  if (!wallet.split.enabled)
    return others ? (
      <>
        <PageHeader title="分账" description="别人记给你的账；想记录别人欠你的钱，可以在设置里开启分账" />
        <div className="space-y-8">
          <SharedLedgers />
        </div>
      </>
    ) : (
      <EmptyState icon={HandCoins} title="分账没有开启" description="在设置里打开“分账”后，可以把副卡或代付的消费划给家人朋友。">
        <Button render={<Link to="/settings" />}>前往设置</Button>
      </EmptyState>
    )

  return (
    <>
      <PageHeader
        title="分账"
        description="把消费划给成员，记录还款，随时看到谁还欠你多少"
        actions={
          <>
            <Button variant="outline" onClick={() => open({ kind: 'person' })}>
              <UserPlus />
              添加成员
            </Button>
            <Button onClick={() => open({ kind: 'settlement' })} disabled={!people.length}>
              <HandCoins />
              记录还款
            </Button>
          </>
        }
      />
      {!people.length ? (
        <EmptyState icon={UserPlus} title="先添加一位成员" description="比如给家人开的副卡：添加这位家人，再把副卡的消费划给 TA。" className="py-16">
          <Button onClick={() => open({ kind: 'person' })}>添加成员</Button>
        </EmptyState>
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {people.map((p) => (
              <PersonCard
                key={p.id}
                person={p}
                rows={table.get(p.id) ?? []}
                selected={filter === p.id}
                onSelect={() => void navigate({ search: filter === p.id ? {} : { person: p.id } })}
                link={links.data?.find((l) => l.personId === p.id)}
              />
            ))}
          </div>

          <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
              <ListChecks className="size-[18px]" />
            </span>
            <p className="flex-1 text-sm text-muted-foreground">在消费页点“批量分账”，勾选副卡或代付的消费，一次划给成员；单笔消费也可以在编辑时只划一部分金额。</p>
            <Button variant="outline" size="sm" render={<Link to="/expenses" />}>
              去划分消费 <ArrowRight />
            </Button>
          </Panel>

          <Section
            title="明细"
            action={
              people.length > 1 && (
                <ToggleGroup
                  value={[filter ?? 'all']}
                  onValueChange={(v) => v[0] && void navigate({ search: v[0] === 'all' ? {} : { person: v[0] as string } })}
                  variant="outline"
                  size="sm"
                  spacing={0}
                >
                  <ToggleGroupItem value="all">全部</ToggleGroupItem>
                  {people.map((p) => (
                    <ToggleGroupItem key={p.id} value={p.id}>
                      {p.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )
            }
          >
            {entries.length ? (
              <Panel className="divide-y overflow-hidden">
                {entries.map((e) => (
                  <Entry key={e.key} entry={e} person={byId(e.personId)} showPerson={!filter && people.length > 1} />
                ))}
              </Panel>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">还没有记录</p>
            )}
          </Section>
        </div>
      )}
      <div className="mt-8 empty:hidden">
        <SharedLedgers />
      </div>
    </>
  )
}
