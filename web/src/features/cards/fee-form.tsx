import { useState } from 'react'
import { FormBody, FormField, FormFooter } from '@/components/form'
import { MoneyInput } from '@/components/pickers'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { clearFeeRecord, setFeeRecord } from '@/domain/billing'
import { modify, outcomeName, type Card, type FeeOutcome } from '@/domain/model'
import { useSave } from '@/lib/api'
import { formatFullDate } from '@/lib/dates'
import { amountInput, parseAmount } from '@/lib/money'

/** Records how one annual fee occurrence was settled. */
export function FeeForm({ card, date, onDone }: { card: Card; date: string; onDone: () => void }) {
  const { save, pending } = useSave(onDone)
  const existing = card.feeLog.find((r) => r.date === date)
  const currency = card.currencies[0]
  const [outcome, setOutcome] = useState<FeeOutcome>(existing?.outcome ?? 'waived')
  const [amount, setAmount] = useState(amountInput(existing?.amount ?? card.fee ?? 0, currency))
  const [error, setError] = useState('')

  const saveCard = (change: (c: Card) => Card, message: string) =>
    save((w) => ({ ...w, cards: modify(w.cards, card.id, change) }), message)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const minor = outcome === 'paid' ? parseAmount(amount || '0', currency) : 0
    if (minor === null) return setError('「实缴金额」只能填数字，例如 600')
    const record = { date, outcome, amount: minor }
    await saveCard((c) => setFeeRecord(c, record), `已记录「${card.bank} ${card.name}」${formatFullDate(date)} 的年费结果`)
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <p className="text-sm text-muted-foreground">{formatFullDate(date)} 的年费</p>
        <FormField label="年费结果">
          <ToggleGroup value={[outcome]} onValueChange={(x) => x[0] && setOutcome(x[0] as FeeOutcome)} spacing={0}>
            {(Object.keys(outcomeName) as FeeOutcome[]).map((o) => (
              <ToggleGroupItem key={o} value={o}>
                {outcomeName[o]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </FormField>
        {outcome === 'paid' && (
          <FormField label="实缴金额" htmlFor="fee-paid">
            <MoneyInput id="fee-paid" value={amount} onChange={setAmount} currency={currency} />
          </FormField>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter
        pending={pending}
        submitLabel="保存年费结果"
        deleteLabel="清除这条年费记录" deleteWarning="只清除这一期的结果，年费日和权益不变；无法恢复"
        onDelete={existing ? () => saveCard((c) => clearFeeRecord(c, date), `已清除「${card.bank} ${card.name}」${formatFullDate(date)} 的年费记录`) : undefined}
      />
    </form>
  )
}
