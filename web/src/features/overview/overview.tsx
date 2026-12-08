import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight, CalendarClock, CardSim, CircleCheck, CreditCard, Gift, Globe, ReceiptText, ShoppingBag, Target, WalletCards, type LucideIcon,
} from 'lucide-react'
import { CardFace } from '@/components/card-face'
import { useEditor, usePerkSheet } from '@/components/editor-context'
import { EmptyState, PageHeader, Panel, Section, ToneBadge } from '@/components/page'
import { PerkGlyph } from '@/components/perk-icon'
import { SimAvatar } from '@/components/sim-face'
import { Button } from '@/components/ui/button'
import { agenda, type AgendaItem, type AgendaKind } from '@/domain/agenda'
import { byUrgency, progress } from '@/domain/perks'
import { byUrgency as simsByUrgency } from '@/domain/sims'
import { PerkTile } from '@/features/perks/tiles'
import { AddSimButton, SimLine } from '@/features/sims/sims'
import { SharedSummary } from '@/features/split/shared'
import { useInHome, useUpdate, useWallet } from '@/lib/api'
import { formatDate, formatFullDate, today } from '@/lib/dates'
import { currencyName, money } from '@/lib/money'
import { cn } from '@/lib/utils'

function greeting() {
  const h = new Date().getHours()
  return h < 6 ? '夜深了' : h < 11 ? '早上好' : h < 14 ? '中午好' : h < 19 ? '下午好' : '晚上好'
}

function Outstanding() {
  const wallet = useWallet()
  const open = useEditor()
  const { update, pending } = useUpdate()
  const home = wallet.homeCurrency
  const unpaid = wallet.bills.filter((b) => !b.paid).sort((a, b) => a.due.localeCompare(b.due))
  const totals = new Map<string, number>()
  for (const b of unpaid) totals.set(b.currency, (totals.get(b.currency) ?? 0) + b.amount)
  const { total, foreign, missing, pending: converting } = useInHome(totals, home)
  const next = unpaid[0]
  const card = next && wallet.cards.find((c) => c.id === next.cardId)

  return (
    <Panel className="relative overflow-hidden p-6 lg:col-span-2">
      <div className="pointer-events-none absolute -top-24 -right-20 size-72 rounded-full bg-[radial-gradient(closest-side,oklch(0.62_0.17_280/0.14),transparent)]" />
      <div className="relative flex h-full flex-col gap-6">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">待还总额{foreign && ` · 折合${currencyName(home)}`}</p>
          <p className="tabular text-4xl font-semibold tracking-tight md:text-5xl">
            {foreign && <span className="mr-1 align-[0.12em] text-[0.6em] font-normal text-muted-foreground">≈</span>}
            {converting ? '…' : money(total, home)}
          </p>
          {missing && <p className="text-xs text-muted-foreground">部分币种暂无参考汇率，未计入合计</p>}
        </div>
        {totals.size > 0 && (
          <div className="flex flex-wrap gap-2">
            {[...totals].map(([c, amount]) => (
              <span key={c} className="tabular rounded-full bg-muted px-3 py-1 text-xs font-medium">
                {money(amount, c)}
              </span>
            ))}
          </div>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-3 rounded-2xl bg-muted/50 p-3">
          {next && card ? (
            <>
              <div className="grid size-10 place-items-center rounded-xl bg-background text-center leading-none shadow-xs">
                <span className="tabular text-sm font-semibold">{formatDate(next.due, 'd')}</span>
                <span className="text-[10px] text-muted-foreground">{formatDate(next.due, 'M月')}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  下一笔：{card.bank} {card.name}
                </p>
                <p className="tabular text-xs text-muted-foreground">
                  {money(next.amount, next.currency)} · {formatFullDate(next.due)}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() =>
                  void update((w) => ({ ...w, bills: w.bills.map((b) => (b.id === next.id ? { ...b, paid: true, paidOn: today() } : b)) }), '已标记还清')
                }
              >
                <CircleCheck />
                标记已还
              </Button>
            </>
          ) : (
            <>
              <CircleCheck className="size-5 text-success" />
              <p className="flex-1 text-sm text-muted-foreground">没有待还账单</p>
              <Button size="sm" variant="ghost" onClick={() => open({ kind: 'bill' })} disabled={!wallet.cards.length}>
                添加账单
              </Button>
            </>
          )}
        </div>
      </div>
    </Panel>
  )
}

function Stat({ icon: Icon, label, value, hint, to }: { icon: typeof CreditCard; label: string; value: string; hint: string; to: '/cards' | '/expenses' | '/perks' }) {
  return (
    <Link to={to} className="group">
      <Panel className="flex h-full items-center gap-4 p-3 transition group-hover:shadow-md sm:p-4">
        <span className="hidden size-10 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground md:grid">
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3 sm:block">
          <p className="truncate text-xs text-muted-foreground">{label}</p>
          <p className="tabular text-base font-semibold tracking-tight whitespace-nowrap sm:text-xl">{value}</p>
        </div>
        <span className="hidden max-w-28 text-right text-xs text-muted-foreground lg:block">{hint}</span>
      </Panel>
    </Link>
  )
}

const agendaKinds = {
  bill: { label: '还款', icon: ReceiptText },
  statement: { label: '账单', icon: ReceiptText },
  fee: { label: '年费', icon: CalendarClock },
  quota: { label: '额度', icon: Gift },
  goal: { label: '任务', icon: Target },
  keep: { label: '保号', icon: CardSim },
  plan: { label: '套餐', icon: Globe },
} satisfies Record<AgendaKind, { label: string; icon: LucideIcon }>

function AgendaRow({ item }: { item: AgendaItem }) {
  const open = useEditor()
  const showPerk = usePerkSheet()
  const navigate = useNavigate()
  const wallet = useWallet()
  const Icon = agendaKinds[item.kind].icon
  const perk = item.target.perkId ? wallet.perks.find((p) => p.id === item.target.perkId) : undefined
  const act = () => {
    if (item.kind === 'bill') open({ kind: 'bill', bill: wallet.bills.find((b) => b.id === item.target.billId) })
    else if (item.kind === 'statement') open({ kind: 'bill', cardId: item.card?.id, statement: item.date })
    else if (item.kind === 'fee' && item.card) open({ kind: 'fee', card: item.card, date: item.date })
    else if (item.sim && item.target.logKind) open({ kind: 'simlog', sim: item.sim, logKind: item.target.logKind })
    else if (item.sim) void navigate({ to: '/sims/$simId', params: { simId: item.sim.id } })
    else if (perk) showPerk(perk.id)
  }
  return (
    <button type="button" onClick={act} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50">
      <div className="tabular w-11 shrink-0 text-center leading-tight">
        <div className="text-sm font-semibold">{formatDate(item.date, 'd')}</div>
        <div className="text-[10px] text-muted-foreground">{formatDate(item.date, 'M月')}</div>
      </div>
      {perk ? (
        <PerkGlyph icon={perk.icon} className="size-8" />
      ) : item.sim ? (
        <SimAvatar sim={item.sim} className="rounded-xl" />
      ) : (
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{item.title}</p>
        <p className="truncate text-xs text-muted-foreground">
          {item.card ? `${item.card.bank} ${item.card.name} · ` : ''}
          {item.detail}
        </p>
      </div>
      <ToneBadge tone={item.tone} className="shrink-0">
        {agendaKinds[item.kind].label}
      </ToneBadge>
    </button>
  )
}

export function OverviewPage() {
  const wallet = useWallet()
  const open = useEditor()
  const items = agenda(wallet)
  const month = today().slice(0, 7)
  const monthly = wallet.expenses.filter((e) => e.date.startsWith(month))
  const monthTotals = new Map<string, number>()
  for (const e of monthly) monthTotals.set(e.to, (monthTotals.get(e.to) ?? 0) + e.settled)
  const spent = useInHome(monthTotals, wallet.homeCurrency)
  const live = wallet.perks.filter((p) => p.type !== 'info' && progress(p, wallet).window.state === 'active')
  const usable = live.filter((p) => p.type === 'quota' && !progress(p, wallet).exhausted)
  const goals = live.filter((p) => p.type === 'goal' && !progress(p, wallet).done)
  const highlight = [...live].sort(byUrgency(wallet)).slice(0, 6)
  const regions = new Set(wallet.cards.map((c) => c.region)).size
  const sims = simsByUrgency(wallet.sims).filter((r) => r.state.phase !== 'closed')
  const hasCards = wallet.cards.length > 0

  if (!hasCards && !wallet.sims.length)
    return (
      <>
        <PageHeader title={greeting()} description={formatFullDate(today())} />
        <div className="mb-6 space-y-3 empty:hidden">
          <SharedSummary />
        </div>
        <EmptyState
          icon={WalletCards}
          title="从添加第一张卡开始"
          description="信用卡记录账期、年费和权益，每一笔消费自动计入；手机卡按运营商的规则提醒保号。"
          className="py-16"
        >
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => open({ kind: 'card' })}>添加信用卡</Button>
            <AddSimButton variant="outline" />
          </div>
        </EmptyState>
      </>
    )

  return (
    <div className="space-y-8">
      <PageHeader title={greeting()} description={`${formatFullDate(today())} · ${items.length ? `有 ${items.length} 件事需要留意` : '近期没有待办'}`} />
      <div className="space-y-3 empty:hidden">
        <SharedSummary />
      </div>
      {hasCards && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Outstanding />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-1 lg:gap-4">
            <Stat icon={WalletCards} label="信用卡" value={`${wallet.cards.length} 张`} hint={`${regions} 个地区`} to="/cards" />
            <Stat
              icon={ShoppingBag}
              label="本月消费"
              value={monthly.length ? (spent.foreign ? '≈ ' : '') + money(spent.total, wallet.homeCurrency, { trim: true }) : '—'}
              hint={monthly.length ? `${monthly.length} 笔` : '还没有记录'}
              to="/expenses"
            />
            <Stat icon={Gift} label="可用额度" value={`${usable.length} 项`} hint={goals.length ? `${goals.length} 个任务进行中` : '暂无进行中的任务'} to="/perks" />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <Section title="近期待办" description={hasCards ? '还款、账单、年费、保号和即将清零的权益' : '保号和快到期的套餐'} className={hasCards ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <Panel className="divide-y overflow-hidden">
            {items.length ? items.slice(0, 8).map((item) => <AgendaRow key={item.key} item={item} />) : (
              <div className="flex items-center gap-3 px-4 py-8 text-sm text-muted-foreground">
                <CircleCheck className="size-5 text-success" />
                一切就绪，近期没有需要处理的事项
              </div>
            )}
          </Panel>
        </Section>
        {hasCards && (
          <Section
            title="我的信用卡"
            action={
              <Button variant="ghost" size="sm" render={<Link to="/cards" />}>
                全部 <ArrowRight />
              </Button>
            }
          >
            <div className="flex flex-col pb-2">
              {wallet.cards.slice(0, 4).map((c, i) => (
                <Link
                  key={c.id}
                  to="/cards/$cardId"
                  params={{ cardId: c.id }}
                  // Each card overlaps the previous one, leaving its top 64px visible.
                  className={cn('relative block transition-transform duration-200 hover:-translate-y-2', i > 0 && 'mt-[calc(-63.05%+64px)]')}
                >
                  <CardFace card={c} />
                </Link>
              ))}
            </div>
          </Section>
        )}
      </div>

      {sims.length > 0 && (
        <Section
          title="我的手机卡"
          description="按保号紧急程度排序"
          action={
            <Button variant="ghost" size="sm" render={<Link to="/sims" />}>
              全部 <ArrowRight />
            </Button>
          }
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {sims.slice(0, 6).map((r) => (
              <Panel key={r.sim.id} className="overflow-hidden">
                <SimLine sim={r.sim} state={r.state} className="px-4 py-3" />
              </Panel>
            ))}
          </div>
        </Section>
      )}

      {highlight.length > 0 && (
        <Section
          title="权益速览"
          description="按紧急程度排序：快到期的额度和快截止的任务在前"
          action={
            <Button variant="ghost" size="sm" render={<Link to="/perks" />}>
              全部权益 <ArrowRight />
            </Button>
          }
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {highlight.map((p) => (
              <PerkTile key={p.id} perk={p} />
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
