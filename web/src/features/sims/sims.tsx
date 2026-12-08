import { Link, useNavigate } from '@tanstack/react-router'
import { CardSim, Plus } from 'lucide-react'
import { useEditor } from '@/components/editor-context'
import { EmptyState, PageHeader, Section, StatusBadge } from '@/components/page'
import { SimAvatar, SimFace } from '@/components/sim-face'
import { Button } from '@/components/ui/button'
import type { Sim } from '@/domain/model'
import { activePlans, byUrgency, keepState, keepStatus, simLabel, yearCost, type KeepState } from '@/domain/sims'
import { useWallet } from '@/lib/api'
import { formatShort } from '@/lib/dates'
import { money } from '@/lib/money'
import { formatPhone } from '@/lib/phone'
import { regionName } from '@/lib/regions'
import { cn } from '@/lib/utils'

export function AddSimButton({ variant }: { variant?: 'outline' }) {
  const open = useEditor()
  const navigate = useNavigate()
  return (
    <Button variant={variant} onClick={() => open({ kind: 'sim', onSaved: (s) => void navigate({ to: '/sims/$simId', params: { simId: s.id } }) })}>
      <Plus />
      添加手机卡
    </Button>
  )
}

/** Balance, deadline and the running plan in one line. */
function simSummary(sim: Sim, state: KeepState) {
  const plan = activePlans(sim).find((p) => p.started)
  return [
    state.balance.amount !== null && `余额 ${money(state.balance.amount, sim.currency)}`,
    state.phase === 'grace' ? `宽限期到 ${formatShort(state.lost!)}` : state.phase !== 'lost' && state.deadline && `保号到 ${formatShort(state.deadline)}`,
    state.phase === 'auto' && state.next && `${formatShort(state.next)} 扣费`,
    plan?.log.name,
  ].filter(Boolean).join(' · ') || regionName(sim.region)
}

/** A compact row linking to the number: icon, label, number, summary and status. */
export function SimLine({ sim, state = keepState(sim), className }: { sim: Sim; state?: KeepState; className?: string }) {
  return (
    <Link to="/sims/$simId" params={{ simId: sim.id }} className={cn('flex min-w-0 items-center gap-3 transition-colors hover:bg-muted/50', className)}>
      <SimAvatar sim={sim} className="size-9 text-lg" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {simLabel(sim)}
          {sim.number && <span className="tabular ml-2 font-normal text-muted-foreground">{formatPhone(sim.number)}</span>}
        </p>
        <p className="tabular truncate text-xs text-muted-foreground">{simSummary(sim, state)}</p>
      </div>
      <StatusBadge status={keepStatus(state)} className="shrink-0" />
    </Link>
  )
}

function SimTile({ sim, state, className }: { sim: Sim; state: KeepState; className?: string }) {
  return (
    <Link to="/sims/$simId" params={{ simId: sim.id }} className={cn('group block space-y-3 rounded-3xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}>
      <SimFace sim={sim} className="transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl" />
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="truncate font-medium">{simLabel(sim)}</p>
          <p className="tabular truncate text-xs text-muted-foreground">{simSummary(sim, state)}</p>
        </div>
        <StatusBadge status={keepStatus(state)} className="mt-0.5 shrink-0" />
      </div>
    </Link>
  )
}

export function SimsPage() {
  const wallet = useWallet()
  const rows = byUrgency(wallet.sims)
  const open = rows.filter((r) => r.state.phase !== 'closed')
  const closed = rows.filter((r) => r.state.phase === 'closed')
  const cost = [...yearCost(wallet.sims)].filter(([, n]) => n > 0).map(([c, n]) => money(n, c, { trim: true }))
  return (
    <>
      <PageHeader
        title="手机卡"
        description={wallet.sims.length ? `${open.length} 个号码在用${cost.length ? ` · 近一年花费 ${cost.join(' + ')}` : ''}` : '实体卡和 eSIM 集中管理，按时保号'}
        actions={<AddSimButton />}
      />
      {wallet.sims.length ? (
        <div className="space-y-10">
          <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
            {open.map((r) => (
              <SimTile key={r.sim.id} sim={r.sim} state={r.state} />
            ))}
          </div>
          {closed.length > 0 && (
            <Section title="已停用" description="不再提醒保号，记录仍然保留">
              <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                {closed.map((r) => (
                  <SimTile key={r.sim.id} sim={r.sim} state={r.state} className="opacity-60 grayscale-[40%] hover:opacity-100" />
                ))}
              </div>
            </Section>
          )}
        </div>
      ) : (
        <EmptyState icon={CardSim} title="还没有手机卡" description="添加号码后，会按运营商的保号规则提醒充值或使用，也能记录套餐、余额和绑定的账户。" className="py-16">
          <AddSimButton />
        </EmptyState>
      )}
    </>
  )
}
