import { Fragment, type ReactNode } from 'react'
import { Link, Navigate, getRouteApi } from '@tanstack/react-router'
import { ArrowLeft, Ellipsis, Pencil, Plus, PowerOff, RotateCcw } from 'lucide-react'
import { CardChip } from '@/components/card-face'
import { CopyButton } from '@/components/copy-button'
import { useEditor } from '@/components/editor-context'
import { RegionFlags, RegionLabel } from '@/components/flag'
import { DateStamp, Facts, Panel, Section, StatusBadge, ToneBadge } from '@/components/page'
import { SimFace } from '@/components/sim-face'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { modify, newestFirst, type Sim, type SimLog, type SimLogKind } from '@/domain/model'
import { activePlans, dataText, keepAdvice, keepDeed, keepState, keepStatus, keepText, logKindName, simLabel, suggestedKind, type KeepState } from '@/domain/sims'
import { useUpdate, useWallet } from '@/lib/api'
import { formatFullDate, formatShort, relativeDays, today } from '@/lib/dates'
import { money } from '@/lib/money'
import { formatPhone } from '@/lib/phone'
import { cn } from 'cn'

const route = getRouteApi('/_app/sims/$simId')
const actions: [SimLogKind, string][] = [['use', '记一次使用'], ['topup', '记录充值'], ['plan', '记录买套餐'], ['balance', '记录当前余额']]

function SimFacts({ sim }: { sim: Sim }) {
  const items: [string, ReactNode][] = [
    ['号码地区', <RegionLabel key="region" code={sim.region} />],
    ['形态', sim.form === 'esim' ? 'eSIM' : '实体卡'],
    ['余额币种', sim.currency],
  ]
  if (sim.device) items.push(['所在设备', sim.device])
  if (sim.iccid) items.push(['SIM 卡编号（ICCID）', sim.iccid])
  return <Facts items={items} />
}

function headline(sim: Sim, s: KeepState) {
  switch (s.phase) {
    case 'closed':
      return [`${formatShort(sim.closed)} 已停用`, '']
    case 'none':
      return ['无需保号', '']
    case 'auto':
      return [`${formatShort(s.next!)} 扣费`, relativeDays(s.next!)]
    case 'unknown':
      return ['余额未知', s.next ? `下次扣费 ${formatShort(s.next)}` : '']
    case 'grace':
    case 'lost':
      return [`${formatShort(s.deadline!)} 已到期`, `已过 ${-s.days!} 天`]
    default:
      return [`${formatShort(s.deadline!)} 前${keepDeed(sim.keep)}`, s.days ? `还有 ${s.days} 天` : '今天截止']
  }
}

function KeepPanel({ sim, state }: { sim: Sim; state: KeepState }) {
  const open = useEditor()
  const [title, sub] = headline(sim, state)
  const advice = keepAdvice(sim, state)
  const b = state.balance
  const suggested = suggestedKind(sim.keep)
  const counted = sim.keep.kind === 'use' ? sim.keep.counts : []
  return (
    <Panel className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-muted-foreground">保号</p>
          <p className="tabular text-2xl font-semibold tracking-tight">
            {title}
            {sub && <span className="ml-2 text-sm font-normal text-muted-foreground">{sub}</span>}
          </p>
          <p className="text-sm text-muted-foreground">{keepText(sim.keep, sim.currency)}</p>
        </div>
        <StatusBadge status={keepStatus(state)} className="shrink-0" />
      </div>
      {advice && state.phase !== 'ok' && <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm">{advice}</p>}
      {(b.amount !== null || state.lost) && (
        <div className="tabular flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {b.amount !== null && (
            <span>
              余额 <span className="font-medium">{money(b.amount, sim.currency)}</span>
              {state.covered !== null && <span className="text-muted-foreground"> · 余额够扣 {state.covered} 期</span>}
            </span>
          )}
          {state.next && state.phase !== 'auto' && state.phase !== 'unknown' && <span className="text-muted-foreground">下次扣费 {formatShort(state.next)}</span>}
          {state.lost && sim.keep.grace > 0 && <span className="text-muted-foreground">宽限期到 {formatShort(state.lost)}</span>}
        </div>
      )}
      {b.uncertain && <p className="text-xs text-warning">记录的花费超过了余额，可能漏记了充值，建议记一次当前余额。</p>}
      {state.phase !== 'closed' && (
        <div className="flex flex-wrap gap-2">
          {actions
            .filter(([k]) => k !== 'use' || counted.includes('use') || suggested === 'use')
            .map(([k, label]) => (
              <Button key={k} size="sm" variant={k === suggested && state.phase !== 'none' ? 'default' : 'outline'} onClick={() => open({ kind: 'simlog', sim, logKind: k })}>
                {k === suggested && <Plus />}
                {label}
              </Button>
            ))}
        </div>
      )}
    </Panel>
  )
}

function LogRow({ sim, log }: { sim: Sim; log: SimLog }) {
  const wallet = useWallet()
  const open = useEditor()
  const expense = log.expenseId ? wallet.expenses.find((e) => e.id === log.expenseId) : undefined
  const card = expense && wallet.cards.find((c) => c.id === expense.cardId)
  const sign = log.kind === 'topup' ? '+' : log.fromBalance ? '−' : ''
  // How it was paid, then what a plan covers, then the rest.
  const parts: ReactNode[] = [
    card ? <CardChip card={card} showBank={false} className="align-middle" /> : log.fromBalance ? '从余额扣' : log.kind !== 'balance' && '其他方式付款',
    log.regions.length > 0 && <RegionFlags codes={log.regions} className="align-middle" />,
    dataText(log.data),
    log.end && `${formatShort(log.start)} – ${formatShort(log.end)}`,
    log.until && `有效期至 ${formatShort(log.until)}`,
    log.note,
  ].filter(Boolean)
  return (
    <button type="button" onClick={() => open({ kind: 'simlog', sim, log })} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50">
      <DateStamp date={log.date} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate text-sm font-medium">
          <ToneBadge tone={log.kind === 'balance' ? 'muted' : log.kind === 'topup' ? 'ok' : 'info'}>{logKindName[log.kind]}</ToneBadge>
          <span className="truncate">{log.name || (log.kind === 'balance' ? '查询到的余额' : '')}</span>
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {parts.map((part, i) => (
            <Fragment key={i}>
              {i > 0 && ' · '}
              {part}
            </Fragment>
          ))}
        </p>
      </div>
      <p className={cn('tabular shrink-0 text-sm font-semibold', log.kind === 'topup' && 'text-success')}>
        {log.amount || log.kind !== 'use' ? sign + money(log.amount, sim.currency) : '免费'}
      </p>
    </button>
  )
}

export function SimPage() {
  const { simId } = route.useParams()
  const wallet = useWallet()
  const open = useEditor()
  const { update } = useUpdate()
  const sim = wallet.sims.find((s) => s.id === simId)
  // Deleting happens inside the edit dialog; leave the page once the number is gone.
  if (!sim) return <Navigate to="/sims" replace />
  const state = keepState(sim)
  const plans = activePlans(sim)
  const cards = wallet.cards.filter((c) => sim.cardIds.includes(c.id))
  const payer = sim.keep.cardId ? wallet.cards.find((c) => c.id === sim.keep.cardId) : undefined
  const logs = newestFirst(sim.logs)
  const setClosed = (closed: string) =>
    void update((w) => ({ ...w, sims: modify(w.sims, sim.id, (s) => ({ ...s, closed })) }), closed ? `已将「${simLabel(sim)}」标记为停用，不再提醒保号` : `已恢复使用「${simLabel(sim)}」`)

  return (
    <div className="space-y-8">
      <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" render={<Link to="/sims" />}>
        <ArrowLeft />
        手机卡
      </Button>
      <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,360px)_1fr] md:items-start">
        <SimFace sim={sim} className="w-full max-w-[420px] shadow-xl" />
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {sim.carrier} · {sim.form === 'esim' ? 'eSIM' : '实体卡'}
              </p>
              <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{sim.number ? formatPhone(sim.number) : sim.name || sim.carrier}</h1>
              {sim.number && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  {sim.name && <span>{sim.name}</span>}
                  <CopyButton text={sim.number} label="复制号码" />
                </div>
              )}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" onClick={() => open({ kind: 'sim', sim })}>
                <Pencil />
                编辑手机卡
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="更多手机卡操作" />}>
                  <Ellipsis />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  {sim.closed ? (
                    <DropdownMenuItem onClick={() => setClosed('')}>
                      <RotateCcw />
                      恢复为在用
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => setClosed(today())}>
                      <PowerOff />
                      标记为已停用
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <SimFacts sim={sim} />
          {sim.note && <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm whitespace-pre-line text-muted-foreground">{sim.note}</p>}
        </div>
      </div>

      <KeepPanel sim={sim} state={state} />

      {plans.length > 0 && (
        <Section title="套餐">
          <Panel className="divide-y overflow-hidden">
            {plans.map(({ log, started, days }) => (
              <button key={log.id} type="button" onClick={() => open({ kind: 'simlog', sim, log })} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/50">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{log.name}</p>
                  <p className="tabular truncate text-xs text-muted-foreground">
                    <RegionFlags codes={log.regions} className="mr-1.5 align-middle" />
                    {[dataText(log.data), `${formatShort(log.start)} – ${formatShort(log.end)}`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <ToneBadge tone={started ? (days <= 2 ? 'warn' : 'info') : 'muted'}>
                  {started ? (days ? `${days} 天后到期` : '今天到期') : `${formatShort(log.start)} 生效`}
                </ToneBadge>
              </button>
            ))}
          </Panel>
        </Section>
      )}

      {(cards.length > 0 || sim.services.length > 0 || payer) && (
        <Section title="绑定" description="换号或停用前，记得先改绑这些账户">
          <Panel className="space-y-4 p-5">
            {payer && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">月租自动扣款的信用卡</p>
                <Link to="/cards/$cardId" params={{ cardId: payer.id }} className="flex rounded-xl px-2 py-1.5 text-sm hover:bg-muted">
                  <CardChip card={payer} />
                </Link>
              </div>
            )}
            {cards.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">用这个号码收验证码的信用卡</p>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {cards.map((c) => (
                    <Link key={c.id} to="/cards/$cardId" params={{ cardId: c.id }} className="flex min-w-0 rounded-xl px-2 py-1.5 text-sm hover:bg-muted">
                      <CardChip card={c} />
                    </Link>
                  ))}
                </div>
              </div>
            )}
            {sim.services.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">其他账户</p>
                <div className="flex flex-wrap gap-1.5">
                  {sim.services.map((s) => (
                    <span key={s} className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Panel>
        </Section>
      )}

      <Section
        title="记录"
        description={logs.length ? `共 ${logs.length} 条，最早 ${formatFullDate(logs.at(-1)!.date)}` : undefined}
        action={
          <Button size="sm" variant="outline" onClick={() => open({ kind: 'simlog', sim })}>
            <Plus />
            添加记录
          </Button>
        }
      >
        {logs.length ? (
          <Panel className="divide-y overflow-hidden">
            {logs.map((l) => (
              <LogRow key={l.id} sim={sim} log={l} />
            ))}
          </Panel>
        ) : (
          <p className="text-sm text-muted-foreground">还没有记录。充值、买套餐、使用一次（比如发条短信）都可以添加一条，保号截止日和余额会自动推算。</p>
        )}
      </Section>
    </div>
  )
}
