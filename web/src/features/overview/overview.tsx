import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight, CalendarClock, CardSim, CircleCheck, CreditCard, Gift, Globe, ReceiptText, ShoppingBag, Target, WalletCards, type LucideIcon,
} from 'lucide-react'
import { CardFace } from '@/components/card-face'
import { useEditor, usePerkSheet } from '@/components/editor-context'
import { DateStamp, EmptyState, PageHeader, Panel, Section, ToneBadge } from '@/components/page'
import { PerkGlyph } from '@/components/perk-icon'
import { SimAvatar } from '@/components/sim-face'
import { Button } from '@/components/ui/button'
import { agenda, type AgendaItem, type AgendaKind } from '@/domain/agenda'
import { markPaid } from '@/domain/billing'
import { perkSummary } from '@/domain/perks'
import { simsByUrgency } from '@/domain/sims'
import { PerkTile } from '@/features/perks/tiles'
import { AddSimButton, SimLine } from '@/features/sims/sims'
import { SharedSummary } from '@/features/split/shared'
import { useInHome, useUpdate, useWallet } from '@/lib/api'
import { formatFullDate, today } from '@/lib/dates'
import { currencyName, money, sumByCurrency } from '@/lib/money'
import { cn } from 'cn'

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
  const totals = sumByCurrency(unpaid, (b) => b.currency, (b) => b.amount)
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
              <DateStamp date={next.due} className="grid size-10 place-items-center rounded-xl bg-background shadow-xs" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  最近一笔待还：{card.bank} {card.name}
                </p>
                <p className="tabular text-xs text-muted-foreground">
                  {money(next.amount, next.currency)} · {formatFullDate(next.due)} 到期
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() => void update((w) => markPaid(w, next.id), `已将「${card.bank} ${card.name}」${money(next.amount, next.currency)} 的账单标为已还清`)}
              >
                <CircleCheck />
                标记这笔已还清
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
        {/* Wide screens stack the tiles in a column with room for the hint at their side; narrower ones put it under the figures. */}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3 sm:block">
            <p className="truncate text-xs text-muted-foreground">{label}</p>
            <p className="tabular text-base font-semibold tracking-tight whitespace-nowrap sm:text-xl">{value}</p>
          </div>
          <p className="text-xs text-pretty text-muted-foreground lg:hidden">{hint}</p>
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
      <DateStamp date={item.date} className="w-11" />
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
  const spent = useInHome(sumByCurrency(monthly, (e) => e.to, (e) => e.settled), wallet.homeCurrency)
  const { usable, running, urgent } = perkSummary(wallet)
  const highlight = urgent.slice(0, 6)
  const regions = new Set(wallet.cards.map((c) => c.region)).size
  const sims = simsByUrgency(wallet.sims).filter((r) => r.state.phase !== 'closed')
  const hasCards = wallet.cards.length > 0

  if (!hasCards && !wallet.sims.length)
    return (
      <>
        <PageHeader title={greeting()} description={formatFullDate(today())} />
        <div className="space-y-6">
          <SharedSummary />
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
        </div>
      </>
    )

  return (
    <div className="space-y-8">
      <PageHeader title={greeting()} description={`${formatFullDate(today())} · ${items.length ? `有 ${items.length} 件事需要留意` : '近期没有待办'}`} />
      <SharedSummary />
      {hasCards && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Outstanding />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-1 lg:gap-4">
            <Stat icon={WalletCards} label="信用卡" value={`${wallet.cards.length} 张`} hint={`${regions} 个地区`} to="/cards" />
            <Stat
              icon={ShoppingBag}
              label="本月消费"
              value={monthly.length ? (spent.foreign ? '≈ ' : '') + money(spent.total, wallet.homeCurrency, { trim: true }) : '—'}
              hint={monthly.length ? `${monthly.length} 笔` : '本月还没有记录'}
              to="/expenses"
            />
            <Stat icon={Gift} label="可用额度" value={`${usable} 项`} hint={running ? `${running} 个任务进行中` : '暂无进行中的任务'} to="/perks" />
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
            {items.length > 8 && <p className="px-4 py-3 text-xs text-muted-foreground">另有 {items.length - 8} 件日期更晚的事项，前面的处理完后会显示在这里</p>}
          </Panel>
        </Section>
        {hasCards && (
          <Section
            title="我的信用卡"
            action={
              <Button variant="ghost" size="sm" render={<Link to="/cards" />}>
                全部信用卡 <ArrowRight />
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
              全部手机卡 <ArrowRight />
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
