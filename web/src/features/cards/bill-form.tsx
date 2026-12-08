import { useState } from 'react'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { CardSelect, DatePicker, MoneyInput } from '@/components/pickers'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cycleSpend, dueAfter, lastStatement } from '@/domain/billing'
import { uid, upsert, type Bill } from '@/domain/model'
import { useUpdate, useWallet } from '@/lib/api'
import { formatShort, today } from '@/lib/dates'
import { amountInput, money, parseAmount } from '@/lib/money'

export function BillForm({ bill, cardId, statement, onDone }: { bill?: Bill; cardId?: string; statement?: string; onDone: () => void }) {
  const wallet = useWallet()
  const { update, pending } = useUpdate()
  const [card, setCard] = useState(bill?.cardId ?? cardId ?? wallet.cards[0].id)
  const current = wallet.cards.find((c) => c.id === card) ?? wallet.cards[0]
  const initialStatement = bill?.statement ?? statement ?? (lastStatement(current) || today())
  const [currency, setCurrency] = useState(bill?.currency ?? current.currencies[0])
  // Until the user types, the amount follows the spending recorded in this statement cycle.
  const [typed, setTyped] = useState<string | null>(bill ? amountInput(bill.amount, bill.currency) : null)
  const [close, setClose] = useState(initialStatement)
  const [due, setDue] = useState(bill?.due ?? (dueAfter(current, initialStatement) || ''))
  const [paid, setPaid] = useState(bill?.paid ?? false)
  const [paidOn, setPaidOn] = useState(bill?.paidOn || today())
  const [error, setError] = useState('')
  const unit = current.currencies.includes(currency) ? currency : current.currencies[0]
  const spend = cycleSpend(current, wallet.expenses, close, unit)
  const amount = typed ?? (spend.amount ? amountInput(spend.amount, unit) : '')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const minor = parseAmount(amount, unit)
    if (!minor) return setError('请输入账单金额')
    if (!close || !due) return setError('请选择出账日和还款日')
    if (due < close) return setError('还款日不能早于出账日')
    const next: Bill = { id: bill?.id ?? uid(), cardId: current.id, currency: unit, amount: minor, statement: close, due, paid, paidOn: paid ? paidOn : '' }
    await update((w) => ({ ...w, bills: upsert(w.bills, next) }), bill ? '账单已更新' : '已添加账单')
    onDone()
  }
  const remove = bill
    ? async () => {
        await update((w) => ({ ...w, bills: w.bills.filter((b) => b.id !== bill.id) }), '账单已删除')
        onDone()
      }
    : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <FormField label="卡片">
          <CardSelect
            cards={wallet.cards}
            value={current.id}
            onChange={(id) => {
              setCard(id)
              const c = wallet.cards.find((x) => x.id === id)!
              setCurrency(c.currencies[0])
              const s = lastStatement(c) || close
              setClose(s)
              setDue(dueAfter(c, s) || due)
            }}
          />
        </FormField>
        <FormRow>
          <FormField
            label="账单金额"
            htmlFor="bill-amount"
            hint={
              spend.cycle && spend.count > 0 ? (
                <>
                  本期 {formatShort(spend.cycle.start)}–{formatShort(spend.cycle.end)} 已记 {spend.count} 笔，合计 {money(spend.amount, unit)}
                  {typed !== null && typed !== amountInput(spend.amount, unit) && (
                    <button type="button" className="ml-1 text-info hover:underline" onClick={() => setTyped(null)}>
                      用合计
                    </button>
                  )}
                </>
              ) : undefined
            }
          >
            <MoneyInput id="bill-amount" value={amount} onChange={setTyped} currency={unit} />
          </FormField>
          {current.currencies.length > 1 && (
            <FormField label="币种账户">
              <ToggleGroup value={[unit]} onValueChange={(x) => x[0] && setCurrency(x[0] as string)} variant="outline" size="sm" spacing={0}>
                {current.currencies.map((c) => (
                  <ToggleGroupItem key={c} value={c}>
                    {c}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </FormField>
          )}
        </FormRow>
        <FormRow>
          <FormField label="出账日">
            <DatePicker
              value={close}
              onChange={(d) => {
                setClose(d)
                const auto = dueAfter(current, d)
                if (auto) setDue(auto)
              }}
            />
          </FormField>
          <FormField label="还款日" hint={current.dueDay ? '已按卡片账期自动推算' : undefined}>
            <DatePicker value={due} onChange={setDue} min={close} />
          </FormField>
        </FormRow>
        <div className="flex items-center justify-between gap-4 rounded-2xl bg-muted/50 px-4 py-3">
          <label htmlFor="paid" className="text-sm">
            已还清
          </label>
          <Switch id="paid" checked={paid} onCheckedChange={setPaid} />
        </div>
        {paid && (
          <FormField label="还款日期">
            <DatePicker value={paidOn} onChange={setPaidOn} max={today()} />
          </FormField>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={bill ? '保存' : '添加账单'} onDelete={remove} />
    </form>
  )
}
