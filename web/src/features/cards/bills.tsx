import { getRouteApi } from '@tanstack/react-router'
import { CircleCheck, ReceiptText } from 'lucide-react'
import { CardChip } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { EmptyState, PageHeader, Panel, Section, StatusBadge } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { billsFromPrompt, dueTone, markPaid, statementPrompts } from '@/domain/billing'
import type { Bill, Card } from '@/domain/model'
import { useUpdate, useWallet } from '@/lib/api'
import { formatShort } from '@/lib/dates'
import { money, moneySum, sumByCurrency } from '@/lib/money'

export function BillRow({ bill, card, showCard = true }: { bill: Bill; card: Card; showCard?: boolean }) {
  const open = useEditor()
  const { update, pending } = useUpdate()
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <button type="button" onClick={() => open({ kind: 'bill', bill })} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="min-w-0 flex-1">
          {showCard && <CardChip card={card} className="text-sm" />}
          <p className="tabular mt-0.5 text-xs text-muted-foreground">
            {formatShort(bill.statement)} 出账 · {formatShort(bill.due)} 到期
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="tabular text-sm font-semibold">{money(bill.amount, bill.currency)}</p>
          <StatusBadge status={dueTone(bill)} />
        </div>
      </button>
      {!bill.paid && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="标记这笔账单已还清"
          title="标记这笔账单已还清"
          disabled={pending}
          onClick={() => void update((w) => markPaid(w, bill.id), `已将「${card.bank} ${card.name}」${money(bill.amount, bill.currency)} 的账单标为已还清`)}
        >
          <CircleCheck />
        </Button>
      )}
    </div>
  )
}

/** Closed statements to record; one click books the recorded spending when the due date is known. */
export function MissingStatements({ cards }: { cards: Card[] }) {
  const wallet = useWallet()
  const open = useEditor()
  const { update, pending } = useUpdate()
  const ids = new Set(cards.map((c) => c.id))
  const prompts = statementPrompts(wallet).filter((p) => ids.has(p.card.id))
  if (!prompts.length) return null
  return (
    <Section title="待录入的账单" description="这些卡已经出账，但还没记录本期账单金额。本期记过消费的，可以按消费合计一键添加账单。">
      <Panel className="divide-y overflow-hidden border-dashed bg-muted/30 shadow-none">
        {prompts.map((p) => {
          const quick = billsFromPrompt(p)
          return (
            <div key={p.card.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <CardChip card={p.card} className="text-sm" />
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatShort(p.statement)} 已出账{p.due && ` · ${formatShort(p.due)} 到期`}
                  {p.spend.length
                    ? ` · 本期已记 ${p.spend.reduce((n, s) => n + s.count, 0)} 笔消费，合计 ${moneySum(p.spend.map((s) => [s.currency, s.amount]))}`
                    : ' · 金额待录入'}
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => open({ kind: 'bill', cardId: p.card.id, statement: p.statement })}>
                  {quick.length ? '修改金额后记账' : '录入账单'}
                </Button>
                {quick.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => void update((w) => ({ ...w, bills: [...w.bills, ...quick] }), `已按本期消费合计添加账单：${moneySum(quick.map((b) => [b.currency, b.amount]))}`)}
                  >
                    按合计记账
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </Panel>
    </Section>
  )
}

const route = getRouteApi('/_app/bills')

export function BillsPage() {
  const wallet = useWallet()
  const open = useEditor()
  const { tab = 'pending' } = route.useSearch()
  const navigate = route.useNavigate()
  const card = (id: string) => wallet.cards.find((c) => c.id === id)!
  const unpaid = wallet.bills.filter((b) => !b.paid)
  const shown = wallet.bills
    .filter((b) => tab === 'all' || b.paid === (tab === 'paid'))
    .sort((a, b) => (tab === 'pending' ? a.due.localeCompare(b.due) : b.due.localeCompare(a.due)))
  const totals = sumByCurrency(unpaid, (b) => b.currency, (b) => b.amount)

  return (
    <>
      <PageHeader
        title="账单"
        description={unpaid.length ? `${unpaid.length} 笔待还 · ${moneySum(totals)}` : '没有待还账单'}
        actions={
          <Button onClick={() => open({ kind: 'bill' })} disabled={!wallet.cards.length}>
            添加账单
          </Button>
        }
      />
      {!wallet.cards.length ? (
        <EmptyState icon={ReceiptText} title="还没有信用卡" description="添加信用卡并填写账单日后，这里会提醒你录入每期账单、记录还款。" />
      ) : (
        <div className="space-y-8">
          <MissingStatements cards={wallet.cards} />
          <Section
            title={
              <Tabs value={tab} onValueChange={(v) => void navigate({ search: { tab: v as typeof tab } })}>
                <TabsList>
                  <TabsTrigger value="pending">待还 {unpaid.length || ''}</TabsTrigger>
                  <TabsTrigger value="paid">已还</TabsTrigger>
                  <TabsTrigger value="all">全部</TabsTrigger>
                </TabsList>
              </Tabs>
            }
          >
            {shown.length ? (
              <Panel className="divide-y overflow-hidden">
                {shown.map((b) => (
                  <BillRow key={b.id} bill={b} card={card(b.cardId)} />
                ))}
              </Panel>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">{tab === 'pending' ? '全部还清了' : tab === 'paid' ? '还没有已还清的账单' : '还没有账单。点「添加账单」记录第一期。'}</p>
            )}
          </Section>
        </div>
      )}
    </>
  )
}
