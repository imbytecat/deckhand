import { useState } from 'react'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { PersonDot } from '@/components/person-avatar'
import { CurrencySelect, DatePicker, MoneyInput } from '@/components/pickers'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { uid, upsert, type Settlement } from '@/domain/model'
import { balances } from '@/domain/split'
import { useSave, useWallet } from '@/lib/api'
import { today } from '@/lib/dates'
import { amountInput, money, parseAmount } from '@/lib/money'

/** Records money a person paid back; defaults to settling their largest balance in full. */
export function SettlementForm({ settlement, personId, onDone }: { settlement?: Settlement; personId?: string; onDone: () => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const people = wallet.split.people
  const [person, setPerson] = useState(settlement?.personId ?? personId ?? people[0]?.id ?? '')
  const owed = balances(wallet).get(person)?.filter((b) => b.left > 0) ?? []
  const [currency, setCurrency] = useState(settlement?.currency ?? owed[0]?.currency ?? wallet.homeCurrency)
  const [amount, setAmount] = useState(settlement ? amountInput(settlement.amount, settlement.currency) : owed[0] ? amountInput(owed[0].left, owed[0].currency) : '')
  const [date, setDate] = useState(settlement?.date ?? today())
  const [note, setNote] = useState(settlement?.note ?? '')
  const [error, setError] = useState('')
  const left = owed.find((b) => b.currency === currency)?.left ?? 0
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? ''

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const minor = parseAmount(amount, currency)
    if (!person) return setError('请选择「谁还的钱」')
    if (!minor) return setError('请填写「还款金额」，例如 100.00')
    const next: Settlement = { id: settlement?.id ?? uid(), personId: person, date, currency, amount: minor, note: note.trim() }
    await save((w) => ({ ...w, split: { ...w.split, settlements: upsert(w.split.settlements, next) } }), settlement ? `已更新 ${nameOf(person)} 的还款记录` : `已记录 ${nameOf(person)} 还款 ${money(minor, currency)}`)
  }
  const remove = settlement
    ? () => save((w) => ({ ...w, split: { ...w.split, settlements: w.split.settlements.filter((s) => s.id !== settlement.id) } }), `已删除 ${nameOf(settlement.personId)} 的一笔还款`)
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
          <FormField label="还款金额" htmlFor="settle-amount" hint={left > 0 ? `TA 目前还欠你 ${money(left, currency)}` : `TA 目前没有待还的 ${currency}，这笔会抵扣之后的分账`}>
            <div className="flex gap-2">
              <CurrencySelect compact value={currency} onChange={setCurrency} className="w-24 shrink-0" />
              <MoneyInput id="settle-amount" value={amount} onChange={setAmount} currency={currency} />
            </div>
          </FormField>
          <FormField label="日期">
            <DatePicker value={date} onChange={setDate} max={today()} />
          </FormField>
        </FormRow>
        <FormField label="备注" htmlFor="settle-note">
          <Input id="settle-note" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如 微信转账" />
        </FormField>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={settlement ? '保存还款' : '记录还款'} onDelete={remove} deleteLabel="删除这笔还款" deleteWarning="删除后，TA 的待还金额会相应增加" />
    </form>
  )
}
