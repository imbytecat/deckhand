import { getRouteApi } from '@tanstack/react-router'
import { Gift, Plus } from 'lucide-react'
import { CardChip } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { EmptyState, PageHeader, Panel, Section } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { PerkType } from '@/domain/model'
import { byUrgency, progress } from '@/domain/perks'
import { useWallet } from '@/lib/api'
import { InfoRow, PerkTile } from './tiles'

const route = getRouteApi('/_app/perks')
const groups: { type: PerkType; title: string; description: string }[] = [
  { type: 'quota', title: '可用额度', description: '用一次少一次，按周期自动重置' },
  { type: 'goal', title: '达标任务', description: '根据关联卡片的消费自动统计进度' },
  { type: 'info', title: '保障与服务', description: '不需要计数，用时查条款' },
]

export function PerksPage() {
  const wallet = useWallet()
  const open = useEditor()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const card = search.card ?? 'all'
  const type = search.type ?? 'all'
  const selected = wallet.cards.find((c) => c.id === card)
  const perks = wallet.perks.filter((p) => (card === 'all' || p.cardIds.includes(card)) && (type === 'all' || p.type === type)).sort(byUrgency(wallet))
  const live = wallet.perks.filter((p) => progress(p, wallet).window.state === 'active')
  const left = live.filter((p) => p.type === 'quota' && !progress(p, wallet).exhausted).length
  const running = live.filter((p) => p.type === 'goal' && !progress(p, wallet).reached).length

  return (
    <>
      <PageHeader
        title="权益"
        description={wallet.perks.length ? `${left} 项额度可用 · ${running} 个任务进行中` : '额度、任务和保障，一处跟踪'}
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
                <p className="font-medium">{g.title}</p>
                <p className="text-sm text-muted-foreground">
                  {g.type === 'quota' ? '贵宾厅 6 次/年、每月 $10 打车额度、免房券…记录使用后自动扣减，到期清零前提醒你。' : g.type === 'goal' ? '年费刷免、首刷礼、季度消费返现…从消费记录自动计算还差多少，截止前提醒。' : '道路救援、航班延误险、盗刷保障…集中存好条款和理赔步骤。'}
                </p>
                <Button size="sm" variant="outline" disabled={!wallet.cards.length} onClick={() => open({ kind: 'perk', type: g.type })}>
                  添加{g.title.slice(-2)}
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
              value={[type]}
              onValueChange={(v) => v[0] && void navigate({ search: (s) => ({ ...s, type: v[0] === 'all' ? undefined : (v[0] as PerkType) }) })}
              variant="outline"
              size="sm"
              spacing={0}
            >
              <ToggleGroupItem value="all">全部</ToggleGroupItem>
              {groups.map((g) => (
                <ToggleGroupItem key={g.type} value={g.type}>
                  {g.title.slice(-2)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Select value={card} onValueChange={(v) => void navigate({ search: (s) => ({ ...s, card: v === 'all' ? undefined : (v as string) }) })}>
              <SelectTrigger className="w-full sm:w-64" size="sm">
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
              <Section key={g.type} title={`${g.title} · ${rows.length}`} description={g.description}>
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
          {!perks.length && <p className="py-10 text-center text-sm text-muted-foreground">没有符合条件的权益</p>}
        </div>
      )}
    </>
  )
}
