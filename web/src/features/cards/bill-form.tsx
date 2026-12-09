import { useState } from 'react'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { CardSelect, DatePicker, MoneyInput } from '@/components/pickers'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cycleSpend, dueAfter, lastStatement } from '@/domain/billing'
import { uid, upsert, type Bill } from '@/domain/model'
import { useSave, useWallet } from '@/lib/api'
import { formatShort, today } from '@/lib/dates'
import { amountInput, money, parseAmount } from '@/lib/money'

export function BillForm({ bill, cardId, statement, onDone }: { bill?: Bill; cardId?: string; statement?: string; onDone: () => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const [card, setCard] = useState(bill?.cardId ?? cardId ?? wallet.cards[0].id)
  const current = wallet.cards.find((c) => c.id === card) ?? wallet.cards[0] // the card may be deleted in another tab or on another device while the form is open
  const initialStatement = bill?.statement ?? statement ?? (lastStatement(current) || today())
  const [currency, setCurrency] = useState(bill?.currency ?? current.currencies[0])
  // Until the user types, the amount follows the spending recorded in this statement cycle.
  const [typed, setTyped] = useState<string | null>(bill ? amountInput(bill.amount, bill.currency) : null)
  const [close, setClose] = useState(initialStatement)
  const [due, setDue] = useState(bill?.due ?? (dueAfter(current, initialStatement) || ''))
  const [paid, setPaid] = useState(bill?.paid ?? false)
  const [paidOn, setPaidOn] = useState(bill?.paidOn || today())
  const [error, setError] = useState('')
  const spend = cycleSpend(current, wallet.expenses, close, currency)
  const amount = typed ?? (spend.amount ? amountInput(spend.amount, currency) : '')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const minor = parseAmount(amount, currency)
    if (!minor) return setError('请填写「账单金额」，例如 1280.50')
    if (!close || !due) return setError('请选择「账单日」和「还款日」')
    if (due < close) return setError('「还款日」不能早于「账单日」，请重新选择')
    const next: Bill = { id: bill?.id ?? uid(), cardId: current.id, currency, amount: minor, statement: close, due, paid, paidOn: paid ? paidOn : '' }
    await save((w) => ({ ...w, bills: upsert(w.bills, next) }), bill ? `已更新「${current.bank} ${current.name}」的账单` : `已添加「${current.bank} ${current.name}」的账单`)
  }
  const remove = bill ? () => save((w) => ({ ...w, bills: w.bills.filter((b) => b.id !== bill.id) }), `已删除「${current.bank} ${current.name}」的账单`) : undefined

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
              setTyped(null)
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
                  本期 {formatShort(spend.cycle.start)}–{formatShort(spend.cycle.end)} 已记 {spend.count} 笔，合计 {money(spend.amount, currency)}
                  {typed !== null && typed !== amountInput(spend.amount, currency) && (
                    <button type="button" className="ml-1 text-info hover:underline" onClick={() => setTyped(null)}>
                      用合计
                    </button>
                  )}
                </>
              ) : undefined
            }
          >
            <MoneyInput id="bill-amount" value={amount} onChange={setTyped} currency={currency} />
          </FormField>
          {current.currencies.length > 1 && (
            <FormField label="币种账户">
              <ToggleGroup value={[currency]} onValueChange={(x) => {
                  if (!x[0]) return
                  setCurrency(x[0] as string)
                  setTyped(null)
                }} size="sm" spacing={0}>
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
          <FormField label="账单日">
            <DatePicker
              value={close}
              onChange={(d) => {
                setClose(d)
                const auto = dueAfter(current, d)
                if (auto) setDue(auto)
              }}
            />
          </FormField>
          <FormField label="还款日" hint={current.dueDay ? '已按这张卡的账单日和还款日推算，可手动修改' : undefined}>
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
          <FormField label="实际还款日期">
            <DatePicker value={paidOn} onChange={setPaidOn} max={today()} />
          </FormField>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={bill ? '保存账单' : '添加账单'} onDelete={remove} deleteLabel="删除账单" deleteWarning="只删除这笔账单记录，已记的消费不受影响；无法恢复" />
    </form>
  )
}
