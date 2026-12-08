import { useState } from 'react'
import { FormBody, FormField, FormFooter } from '@/components/form'
import { MoneyInput } from '@/components/pickers'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { outcomeName, type Card, type FeeOutcome } from '@/domain/model'
import { useUpdate } from '@/lib/api'
import { formatFullDate } from '@/lib/dates'
import { amountInput, parseAmount } from '@/lib/money'

/** Records how one annual fee occurrence was settled. */
export function FeeForm({ card, date, onDone }: { card: Card; date: string; onDone: () => void }) {
  const { update, pending } = useUpdate()
  const existing = card.feeLog.find((r) => r.date === date)
  const currency = card.currencies[0]
  const [outcome, setOutcome] = useState<FeeOutcome>(existing?.outcome ?? 'waived')
  const [amount, setAmount] = useState(amountInput(existing?.amount ?? card.fee ?? 0, currency))
  const [error, setError] = useState('')

  const save = (feeLog: Card['feeLog'], message: string) =>
    update((w) => ({ ...w, cards: w.cards.map((c) => (c.id === card.id ? { ...c, feeLog } : c)) }), message).then(onDone)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const minor = outcome === 'paid' ? parseAmount(amount || '0', currency) : 0
    if (minor === null) return setError('金额格式不正确')
    const record = { date, outcome, amount: minor }
    await save([...card.feeLog.filter((r) => r.date !== date), record].sort((a, b) => a.date.localeCompare(b.date)), '年费结果已记录')
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <p className="text-sm text-muted-foreground">{formatFullDate(date)} 的年费</p>
        <FormField label="结果">
          <ToggleGroup value={[outcome]} onValueChange={(x) => x[0] && setOutcome(x[0] as FeeOutcome)} variant="outline" spacing={0}>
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
        submitLabel="记录"
        deleteLabel="清除记录"
        onDelete={existing ? () => void save(card.feeLog.filter((r) => r.date !== date), '已清除记录') : undefined}
      />
    </form>
  )
}
