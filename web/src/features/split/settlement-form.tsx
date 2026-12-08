import { useState } from 'react'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { PersonDot } from '@/components/person-avatar'
import { CurrencySelect, DatePicker, MoneyInput } from '@/components/pickers'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { uid, type Settlement } from '@/domain/model'
import { balances } from '@/domain/split'
import { useUpdate, useWallet } from '@/lib/api'
import { today } from '@/lib/dates'
import { amountInput, money, parseAmount } from '@/lib/money'

/** Records money a person paid back; defaults to settling their largest balance in full. */
export function SettlementForm({ settlement, personId, onDone }: { settlement?: Settlement; personId?: string; onDone: () => void }) {
  const wallet = useWallet()
  const { update, pending } = useUpdate()
  const people = wallet.split.people
  const [person, setPerson] = useState(settlement?.personId ?? personId ?? people[0]?.id ?? '')
  const owed = balances(wallet).get(person)?.filter((b) => b.left > 0) ?? []
  const [currency, setCurrency] = useState(settlement?.currency ?? owed[0]?.currency ?? wallet.homeCurrency)
  const [amount, setAmount] = useState(settlement ? amountInput(settlement.amount, settlement.currency) : owed[0] ? amountInput(owed[0].left, owed[0].currency) : '')
  const [date, setDate] = useState(settlement?.date ?? today())
  const [note, setNote] = useState(settlement?.note ?? '')
  const [error, setError] = useState('')
  const left = owed.find((b) => b.currency === currency)?.left ?? 0

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const minor = parseAmount(amount, currency)
    if (!person) return setError('请选择成员')
    if (!minor) return setError('请输入金额')
    const next: Settlement = { id: settlement?.id ?? uid(), personId: person, date, currency, amount: minor, note: note.trim() }
    await update(
      (w) => ({
        ...w,
        split: { ...w.split, settlements: settlement ? w.split.settlements.map((s) => (s.id === settlement.id ? next : s)) : [...w.split.settlements, next] },
      }),
      settlement ? '还款已更新' : '已记录还款',
    )
    onDone()
  }
  const remove = settlement
    ? async () => {
        await update((w) => ({ ...w, split: { ...w.split, settlements: w.split.settlements.filter((s) => s.id !== settlement.id) } }), '还款已删除')
        onDone()
      }
    : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <FormField label="谁还的钱">
          <ToggleGroup
            value={[person]}
            onValueChange={(v) => {
              if (!v[0]) return
              setPerson(v[0] as string)
              const next = balances(wallet).get(v[0] as string)?.find((b) => b.left > 0)
              if (next && !settlement) {
                setCurrency(next.currency)
                setAmount(amountInput(next.left, next.currency))
              }
            }}
            variant="outline"
            spacing={1.5}
            className="flex-wrap"
          >
            {people.map((p) => (
              <ToggleGroupItem key={p.id} value={p.id} className="gap-1.5 rounded-full px-3">
                <PersonDot person={p} />
                {p.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </FormField>
        <FormRow>
          <FormField label="金额" htmlFor="settle-amount" hint={left > 0 ? `还欠 ${money(left, currency)}` : undefined}>
            <div className="flex gap-2">
              <CurrencySelect compact value={currency} onChange={setCurrency} className="w-24 shrink-0" />
              <MoneyInput id="settle-amount" value={amount} onChange={setAmount} currency={currency} />
            </div>
          </FormField>
          <FormField label="日期">
            <DatePicker value={date} onChange={(d) => d && setDate(d)} max={today()} />
          </FormField>
        </FormRow>
        <FormField label="备注" htmlFor="settle-note">
          <Input id="settle-note" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如 微信转账" />
        </FormField>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={settlement ? '保存' : '记录还款'} onDelete={remove} />
    </form>
  )
}
