import { useState } from 'react'
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router'
import { ChevronDown, LayoutTemplate, Plus, Search, WalletCards } from 'lucide-react'
import { CardFace } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { Flag } from '@/components/flag'
import { EmptyState, PageHeader, ToneBadge } from '@/components/page'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { dueTone, feeSummary } from '@/domain/billing'
import type { Card } from '@/domain/model'
import { useWallet } from '@/lib/api'
import { formatShort } from '@/lib/dates'
import { money } from '@/lib/money'
import { regionName } from '@/lib/regions'
import { FeeSchedule } from './fees'

function CardTile({ card }: { card: Card }) {
  const wallet = useWallet()
  const next = wallet.bills.filter((b) => b.cardId === card.id && !b.paid).sort((a, b) => a.due.localeCompare(b.due))[0]
  const perks = wallet.perks.filter((p) => p.cardIds.includes(card.id)).length
  const tone = next && dueTone(next)
  return (
    <Link to="/cards/$cardId" params={{ cardId: card.id }} className="group block space-y-3 rounded-3xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <CardFace card={card} className="transition duration-300 group-hover:-translate-y-1 group-hover:shadow-xl" />
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="truncate font-medium">
            {card.bank} {card.name}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            <Flag code={card.region} className="mr-1" />
            {regionName(card.region)} · {card.currencies.join(' / ')}
            {perks > 0 && ` · ${perks} 项权益`}
          </p>
        </div>
        {next && tone ? (
          <div className="shrink-0 text-right">
            <p className="tabular text-sm font-medium">{money(next.amount, next.currency)}</p>
            <ToneBadge tone={tone.tone} className="mt-0.5">
              {formatShort(next.due)} 还款
            </ToneBadge>
          </div>
        ) : null}
      </div>
    </Link>
  )
}

function AddCardButton() {
  const wallet = useWallet()
  const open = useEditor()
  const navigate = useNavigate()
  const onSaved = (c: Card) => void navigate({ to: '/cards/$cardId', params: { cardId: c.id } })
  if (!wallet.templates.length)
    return (
      <Button onClick={() => open({ kind: 'card', onSaved })}>
        <Plus />
        添加信用卡
      </Button>
    )
  return (
    <div className="flex">
      <Button className="rounded-r-none" onClick={() => open({ kind: 'card', onSaved })}>
        <Plus />
        添加信用卡
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button className="rounded-l-none border-l border-l-primary-foreground/20 px-2" aria-label="从模板添加信用卡" />}>
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>从模板添加（含权益）</DropdownMenuLabel>
            {wallet.templates.map((t) => (
              <DropdownMenuItem key={t.key} onClick={() => open({ kind: 'card', template: t, onSaved })}>
                <LayoutTemplate />
                <span className="truncate">
                  {t.bank} {t.name}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">{t.perks.length} 项权益</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link to="/settings" />}>到设置里管理模板…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

const route = getRouteApi('/_app/cards')

export function CardsPage() {
  const wallet = useWallet()
  const { view = 'cards' } = route.useSearch()
  const navigate = route.useNavigate()
  const [region, setRegion] = useState('all')
  const [query, setQuery] = useState('')
  const regions = [...new Set(wallet.cards.map((c) => c.region))]
  const q = query.trim().toLowerCase()
  const cards = wallet.cards.filter(
    (c) => (region === 'all' || c.region === region) && (!q || `${c.bank} ${c.name} ${c.last4} ${c.network}`.toLowerCase().includes(q)),
  )
  return (
    <>
      <PageHeader
        title="信用卡"
        description={
          !wallet.cards.length ? '添加你的第一张信用卡' : view === 'fees' ? feeSummary(wallet.cards) : `${wallet.cards.length} 张卡，分布在 ${regions.length} 个地区`
        }
        actions={<AddCardButton />}
      />
      {wallet.cards.length > 0 && (
        <Tabs value={view} onValueChange={(v) => void navigate({ search: v === 'fees' ? { view: 'fees' } : {} })} className="mb-6">
          <TabsList>
            <TabsTrigger value="cards">我的卡片</TabsTrigger>
            <TabsTrigger value="fees">年费</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {wallet.cards.length > 0 && view === 'fees' ? (
        <FeeSchedule />
      ) : wallet.cards.length > 0 ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {regions.length > 1 ? (
              <ToggleGroup value={[region]} onValueChange={(v) => v[0] && setRegion(v[0] as string)} size="sm" spacing={1.5}>
                <ToggleGroupItem value="all" className="rounded-full px-3">
                  全部
                </ToggleGroupItem>
                {regions.map((r) => (
                  <ToggleGroupItem key={r} value={r} className="rounded-full px-3">
                    <Flag code={r} />
                    {regionName(r)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : (
              <span />
            )}
            <InputGroup className="w-full sm:w-64">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput placeholder="搜索银行、卡片名称或卡号后四位" aria-label="搜索信用卡" value={query} onChange={(e) => setQuery(e.target.value)} />
            </InputGroup>
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map((c) => (
              <CardTile key={c.id} card={c} />
            ))}
          </div>
          {!cards.length && <p className="py-10 text-center text-sm text-muted-foreground">没有符合条件的卡片，换个关键词或地区试试</p>}
        </div>
      ) : (
        <EmptyState icon={WalletCards} title="还没有信用卡" description="添加卡片后，可以记录账单、年费，并跟踪每张卡的权益。" className="py-16">
          <AddCardButton />
        </EmptyState>
      )}
    </>
  )
}
