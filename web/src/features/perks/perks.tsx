import { getRouteApi } from '@tanstack/react-router'
import { Gift, Plus } from 'lucide-react'
import { CardChip } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { EmptyState, PageHeader, Panel, Section } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { PerkType } from '@/domain/model'
import { perksByUrgency, perkSummary, perkTypeName } from '@/domain/perks'
import { useWallet } from '@/lib/api'
import { InfoRow, PerkTile } from './tiles'

const route = getRouteApi('/_app/perks')
const groups: { type: PerkType; description: string }[] = [
  { type: 'quota', description: '用一次少一次，按周期自动重置' },
  { type: 'goal', description: '根据关联卡片的消费自动统计进度' },
  { type: 'info', description: '不需要计数，用时查条款' },
]

export function PerksPage() {
  const wallet = useWallet()
  const open = useEditor()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const type = search.type ?? 'all'
  // A link to a card that is gone shows every card instead of an empty list.
  const selected = wallet.cards.find((c) => c.id === search.card)
  const card = selected?.id ?? 'all'
  const perks = perksByUrgency(wallet, wallet.perks.filter((p) => (card === 'all' || p.cardIds.includes(card)) && (type === 'all' || p.type === type)))
  const { usable, running } = perkSummary(wallet)

  return (
    <>
      <PageHeader
        title="权益"
        description={wallet.perks.length ? `${usable} 项额度可用 · ${running} 个任务进行中` : '额度、任务、保障与服务，一处跟踪'}
        actions={
          <Button onClick={() => open({ kind: 'perk', cardId: selected?.id })} disabled={!wallet.cards.length}>
            <Plus />
            添加权益
          </Button>
        }
      />
      {!wallet.perks.length ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {groups.map((g) => (
              <Panel key={g.type} className="space-y-2 p-5">
                <p className="font-medium">{perkTypeName[g.type].full}</p>
                <p className="text-sm text-muted-foreground">
                  {g.type === 'quota' ? '贵宾厅 6 次/年、每月 $10 打车额度、免房券…记录使用后自动扣减，到期清零前提醒你。' : g.type === 'goal' ? '刷满免年费、首刷礼、季度消费返现…从消费记录自动计算还差多少，截止前提醒。' : '道路救援、航班延误险、盗刷保障…集中存好条款和理赔步骤。'}
                </p>
                <Button size="sm" variant="outline" disabled={!wallet.cards.length} onClick={() => open({ kind: 'perk', type: g.type })}>
                  添加{perkTypeName[g.type].short}
                </Button>
              </Panel>
            ))}
          </div>
          {!wallet.cards.length && <EmptyState icon={Gift} title="先添加一张卡" description="权益挂在卡片上，添加卡片后即可设置。" />}
        </div>
      ) : (
        <div className="space-y-8">
          <div className="flex flex-wrap items-center gap-3">
            <ToggleGroup
              aria-label="按权益类型筛选"
              value={[type]}
              onValueChange={(v) => v[0] && void navigate({ search: (s) => ({ ...s, type: v[0] === 'all' ? undefined : (v[0] as PerkType) }) })}
              size="sm"
              spacing={0}
            >
              <ToggleGroupItem value="all">全部</ToggleGroupItem>
              {groups.map((g) => (
                <ToggleGroupItem key={g.type} value={g.type}>
                  {perkTypeName[g.type].short}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Select value={card} onValueChange={(v) => void navigate({ search: (s) => ({ ...s, card: v === 'all' ? undefined : (v as string) }) })}>
              <SelectTrigger className="w-full sm:w-64" size="sm" aria-label="按卡片筛选">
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
          </div>
          {groups.map((g) => {
            const rows = perks.filter((p) => p.type === g.type)
            if (!rows.length) return null
            return (
              <Section key={g.type} title={`${perkTypeName[g.type].full} · ${rows.length}`} description={g.description}>
                {g.type === 'info' ? (
                  <Panel className="divide-y overflow-hidden">
                    {rows.map((p) => (
                      <InfoRow key={p.id} perk={p} />
                    ))}
                  </Panel>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {rows.map((p) => (
                      <PerkTile key={p.id} perk={p} showCards={card === 'all'} />
                    ))}
                  </div>
                )}
              </Section>
            )
          })}
          {!perks.length && <p className="py-10 text-center text-sm text-muted-foreground">没有符合筛选条件的权益，换个类型或卡片试试</p>}
        </div>
      )}
    </>
  )
}
