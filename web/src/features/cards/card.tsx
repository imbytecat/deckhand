import { Link, Navigate, getRouteApi } from '@tanstack/react-router'
import { ArrowLeft, Ellipsis, LayoutTemplate, Pencil, Plus, ShoppingBag } from 'lucide-react'
import { CardFace } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { RegionLabel } from '@/components/flag'
import { Facts, Panel, Section, ToneBadge } from '@/components/page'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { feeDates, feeLabel } from '@/domain/billing'
import { networkName, newestFirst, outcomeName, type Card } from '@/domain/model'
import { perksByUrgency, yearValue } from '@/domain/perks'
import { keepState, simLabel } from '@/domain/sims'
import { linkedTemplate, saveAsTemplate } from '@/domain/templates'
import { ExpenseRow } from '@/features/expenses/expenses'
import { InfoRow, PerkTile } from '@/features/perks/tiles'
import { SimLine } from '@/features/sims/sims'
import { useUpdate, useWallet } from '@/lib/api'
import { daysUntil, formatDate, formatShort } from '@/lib/dates'
import { money } from '@/lib/money'
import { BillRow, MissingStatements } from './bills'

const route = getRouteApi('/_app/cards/$cardId')

function CardFacts({ card }: { card: Card }) {
  const fee = feeDates(card)
  return (
    <Facts
      items={[
        ['账单日', card.statementDay ? `每月 ${card.statementDay} 日` : '未设置'],
        ['还款日', card.dueDay ? (card.dueMode === 'after' ? `账单日后 ${card.dueDay} 天` : `每月 ${card.dueDay} 日`) : '未设置'],
        ['年费', feeLabel(card)],
        ['下次年费日', fee ? `${formatShort(fee.next.date)}（${daysUntil(fee.next.date) === 0 ? '今天' : `${daysUntil(fee.next.date)} 天后`}）` : '未设置'],
        ['结算币种', card.currencies.join(' / ')],
        ['发卡地区', <RegionLabel key="region" code={card.region} />],
      ]}
    />
  )
}

/** Numbers that receive this card's verification codes, and numbers whose fee it pays. */
function Numbers({ card }: { card: Card }) {
  const wallet = useWallet()
  const verify = wallet.sims.filter((s) => s.cardIds.includes(card.id))
  const autopay = wallet.sims.filter((s) => s.keep.kind === 'cycle' && s.keep.cardId === card.id)
  // A verification number that is closed or about to go should be replaced at the bank first.
  const risky = verify.filter((s) => ['closed', 'grace', 'lost'].includes(keepState(s).phase))
  const groups = [
    { title: '收验证码的手机号', sims: verify },
    { title: '用这张卡扣月租的手机号', sims: autopay },
  ].filter((g) => g.sims.length)
  if (!groups.length) return null
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g.title} className="space-y-2">
          <p className="text-xs text-muted-foreground">{g.title}</p>
          <Panel className="divide-y overflow-hidden">
            {g.sims.map((s) => (
              <SimLine key={s.id} sim={s} className="px-4 py-2.5" />
            ))}
          </Panel>
        </div>
      ))}
      {risky.length > 0 && <p className="text-xs text-warning">{risky.map(simLabel).join('、')} 已停用或快保不住了，记得到银行改绑验证手机号。</p>}
    </div>
  )
}

function FeeTab({ card }: { card: Card }) {
  const wallet = useWallet()
  const open = useEditor()
  const fee = feeDates(card)
  const waivers = wallet.perks.filter((p) => p.cardIds.includes(card.id) && p.type === 'goal' && p.waivesFee)
  const year = yearValue(card, wallet.perks)
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Panel className="space-y-1 p-5">
          <p className="text-xs text-muted-foreground">下次年费</p>
          <p className="tabular text-2xl font-semibold tracking-tight">{feeLabel(card)}</p>
          <p className="text-xs text-muted-foreground">
            {fee ? `${formatShort(fee.next.date)} · ${daysUntil(fee.next.date) === 0 ? '今天' : `${daysUntil(fee.next.date)} 天后`}` : '在卡片资料中填写「年费日」后，会在扣年费前提醒你'}
          </p>
          {fee?.next.record && <ToneBadge tone="ok" className="mt-2">{outcomeName[fee.next.record.outcome]}</ToneBadge>}
        </Panel>
        <Panel className="space-y-1 p-5">
          <p className="text-xs text-muted-foreground">
            本用卡年度权益价值（{formatShort(year.period.start)} – {formatShort(year.period.end)}）
          </p>
          <p className="tabular text-2xl font-semibold tracking-tight">{money(year.value, card.currencies[0], { trim: true })}</p>
          <p className="text-xs text-muted-foreground">
            {card.fee ? `约为年费的 ${Math.round((year.value / card.fee) * 100)}% · ` : ''}按「可用额度」的实际使用和「每次约值」估算
          </p>
        </Panel>
      </div>
      {card.feeNote && <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm">减免政策：{card.feeNote}</p>}
      {waivers.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {waivers.map((p) => (
            <PerkTile key={p.id} perk={p} showCards={false} />
          ))}
        </div>
      )}
      {fee && (
        <Section
          title="年费记录"
          action={
            // The coming fee once the last one is recorded or the coming one is near; until then the last
            // one, so a fee that went unrecorded can still be filled in.
            <Button size="sm" variant="outline" onClick={() => open({ kind: 'fee', card, date: fee.last.record || daysUntil(fee.next.date) <= 60 ? fee.next.date : fee.last.date })}>
              记录年费结果
            </Button>
          }
        >
          {card.feeLog.length ? (
            <Panel className="divide-y overflow-hidden">
              {[...card.feeLog].reverse().map((r) => (
                <button key={r.date} type="button" onClick={() => open({ kind: 'fee', card, date: r.date })} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm hover:bg-muted/50">
                  <span>{formatDate(r.date, 'yyyy年M月d日')}</span>
                  <span className="flex items-center gap-2">
                    {r.outcome === 'paid' && <span className="tabular text-muted-foreground">{money(r.amount, card.currencies[0])}</span>}
                    <ToneBadge tone={r.outcome === 'paid' ? 'muted' : 'ok'}>{outcomeName[r.outcome]}</ToneBadge>
                  </span>
                </button>
              ))}
            </Panel>
          ) : (
            <p className="text-sm text-muted-foreground">还没有记录。每年年费处理后记一笔，方便回看哪年减免了、哪年交了钱。</p>
          )}
        </Section>
      )}
    </div>
  )
}

export function CardPage() {
  const { cardId } = route.useParams()
  const wallet = useWallet()
  const open = useEditor()
  const { update } = useUpdate()
  const card = wallet.cards.find((c) => c.id === cardId)
  // Deleting happens inside the edit dialog; leave the page once the card is gone.
  if (!card) return <Navigate to="/cards" replace />
  const perks = perksByUrgency(wallet, wallet.perks.filter((p) => p.cardIds.includes(card.id)))
  const tracked = perks.filter((p) => p.type !== 'info')
  const infos = perks.filter((p) => p.type === 'info')
  const bills = wallet.bills.filter((b) => b.cardId === card.id).sort((a, b) => b.due.localeCompare(a.due))
  const expenses = newestFirst(wallet.expenses.filter((e) => e.cardId === card.id))
  const linked = linkedTemplate(wallet, card)
  const saveTemplate = () =>
    void update((w) => saveAsTemplate(w, card.id), linked ? `已用这张卡的资料和权益更新模板「${card.bank} ${card.name}」` : `已把「${card.bank} ${card.name}」存为模板，添加信用卡时可选用`)

  return (
    <div className="space-y-8">
      <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" render={<Link to="/cards" />}>
        <ArrowLeft />
        信用卡
      </Button>
      <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,360px)_1fr] md:items-start">
        <CardFace card={card} className="w-full max-w-[420px] shadow-xl" />
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {card.bank} · {networkName[card.network]}
              </p>
              <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{card.name}</h1>
              {card.last4 && <p className="tabular text-sm text-muted-foreground">尾号 {card.last4}</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" onClick={() => open({ kind: 'card', card })}>
                <Pencil />
                编辑信用卡
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label={`「${card.name}」的更多操作`} />}>
                  <Ellipsis />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem onClick={() => open({ kind: 'expense', cardId: card.id })}>
                    <ShoppingBag />
                    记一笔消费
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={saveTemplate}>
                    <LayoutTemplate />
                    {linked ? '用这张卡更新模板' : '存为模板'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <CardFacts card={card} />
          {card.note && <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">{card.note}</p>}
          <Numbers card={card} />
        </div>
      </div>

      <Tabs defaultValue="perks" className="gap-6">
        <TabsList>
          <TabsTrigger value="perks">权益 {perks.length || ''}</TabsTrigger>
          <TabsTrigger value="bills">账单 {bills.filter((b) => !b.paid).length || ''}</TabsTrigger>
          <TabsTrigger value="expenses">消费</TabsTrigger>
          <TabsTrigger value="fee">年费</TabsTrigger>
        </TabsList>
        <TabsContent value="perks" className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => open({ kind: 'perk', cardId: card.id, type: 'quota' })}>
              <Plus />
              添加额度
            </Button>
            <Button size="sm" variant="outline" onClick={() => open({ kind: 'perk', cardId: card.id, type: 'goal' })}>
              添加任务
            </Button>
            <Button size="sm" variant="outline" onClick={() => open({ kind: 'perk', cardId: card.id, type: 'info' })}>
              添加服务
            </Button>
          </div>
          {tracked.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {tracked.map((p) => (
                <PerkTile key={p.id} perk={p} showCards={p.cardIds.length > 1} />
              ))}
            </div>
          )}
          {infos.length > 0 && (
            <Section title="保障与服务">
              <Panel className="divide-y overflow-hidden">
                {infos.map((p) => (
                  <InfoRow key={p.id} perk={p} />
                ))}
              </Panel>
            </Section>
          )}
          {!perks.length && <p className="text-sm text-muted-foreground">还没有权益。贵宾厅、延误险这类按次数或金额使用的，点「添加额度」；刷满免年费、首刷礼这类要刷够金额的，点「添加任务」。</p>}
        </TabsContent>
        <TabsContent value="bills" className="space-y-4">
          <MissingStatements cards={[card]} />
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => open({ kind: 'bill', cardId: card.id })}>
              <Plus />
              添加账单
            </Button>
          </div>
          {bills.length ? (
            <Panel className="divide-y overflow-hidden">
              {bills.map((b) => (
                <BillRow key={b.id} bill={b} card={card} showCard={false} />
              ))}
            </Panel>
          ) : (
            <p className="text-sm text-muted-foreground">这张卡还没有账单。点「添加账单」记录第一期。</p>
          )}
        </TabsContent>
        <TabsContent value="expenses" className="space-y-4">
          <div className="flex justify-between gap-2">
            <Button size="sm" variant="ghost" render={<Link to="/expenses" search={{ card: card.id }} />}>
              查看全部 {expenses.length} 笔消费
            </Button>
            <Button size="sm" variant="outline" onClick={() => open({ kind: 'expense', cardId: card.id })}>
              <Plus />
              记一笔消费
            </Button>
          </div>
          {expenses.length ? (
            <Panel className="divide-y overflow-hidden">
              {expenses.slice(0, 12).map((e) => (
                <ExpenseRow key={e.id} expense={e} card={card} showCard={false} />
              ))}
            </Panel>
          ) : (
            <p className="text-sm text-muted-foreground">这张卡还没有消费记录。点「记一笔消费」开始记录。</p>
          )}
        </TabsContent>
        <TabsContent value="fee">
          <FeeTab card={card} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
