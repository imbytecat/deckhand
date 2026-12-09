import { useState } from 'react'
import { CardChip } from '@/components/card-face'
import { ConversionPanel } from '@/components/conversion'
import { useEditor } from '@/components/editor-context'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { PersonDot } from '@/components/person-avatar'
import { CardSelect, CurrencySelect, DatePicker, MoneyInput } from '@/components/pickers'
import { SimAvatar } from '@/components/sim-face'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { expenseFrom, newestFirst, removeExpense, upsert, type Expense, type Share } from '@/domain/model'
import { logKindName, simLabel, simPayment } from '@/domain/sims'
import { useChargeTarget } from '@/hooks/use-charge-target'
import { useConversion } from '@/hooks/use-conversion'
import { useSave, useWallet } from '@/lib/api'
import { formatFullDate, today } from '@/lib/dates'
import { amountInput, money, parseAmount } from '@/lib/money'
import { cn } from 'cn'

export function ExpenseForm({ expense, cardId, onDone }: { expense?: Expense; cardId?: string; onDone: () => void }) {
  const wallet = useWallet()
  const open = useEditor()
  const { save, pending } = useSave(onDone)
  // A top-up or plan recorded on a SIM owns the card, date and amount of the expense it created.
  const paid = expense && simPayment(wallet, expense.id)
  const recent = newestFirst(wallet.expenses)
  const startCard = expense?.cardId ?? cardId ?? recent[0]?.cardId
  const [from, setFrom] = useState(expense?.from ?? (wallet.cards.find((c) => c.id === startCard) ?? wallet.cards[0]).currencies[0])
  const target = useChargeTarget(
    wallet.cards,
    { cardId: startCard ?? '', to: expense?.to ?? '', actual: expense?.source === 'manual' ? amountInput(expense.settled, expense.to) : '' },
    from,
  )
  const { to, actual } = target
  const current = target.card ?? wallet.cards[0]
  const [amount, setAmount] = useState(expense ? amountInput(expense.original, expense.from) : '')
  const [date, setDate] = useState(expense?.date ?? today())
  const [name, setName] = useState(expense?.name ?? '')
  const share = expense?.shares?.[0]
  const [person, setPerson] = useState(share?.personId ?? '')
  const [partial, setPartial] = useState(!!share && share.amount < expense!.settled)
  const [shareAmount, setShareAmount] = useState(share && expense && share.amount < expense.settled ? amountInput(share.amount, expense.to) : '')
  const [error, setError] = useState('')
  const people = wallet.split.enabled ? wallet.split.people : []

  const conversion = useConversion({ from, to, date, amount, actual, saved: expense })
  const original = parseAmount(amount, from)
  const quick = [...new Set([...current.currencies, ...recent.map((e) => e.from)])].slice(0, 5)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) return setError('请填写「说明」，例如 东京晚餐')
    if (!original) return setError('请填写「消费金额」，例如 128.00')
    const entry = conversion.book()
    if (typeof entry === 'string') return setError(entry)
    let shares: Share[] | undefined
    if (person && people.some((p) => p.id === person)) {
      const owed = partial ? parseAmount(shareAmount, to) : entry.settled
      if (!owed || owed > entry.settled) return setError(`分账的「部分金额」须大于 0，且不超过入账金额 ${money(entry.settled, to)}`)
      shares = [{ personId: person, amount: owed }]
    } else if (!people.length && expense?.shares) shares = expense.shares // the feature is off: keep existing shares untouched
    const next = expenseFrom(expense, { cardId: current.id, name: name.trim(), date, from, to, original, booking: entry, shares })
    await save((w) => ({ ...w, expenses: upsert(w.expenses, next) }), expense ? `已更新消费「${next.name}」` : `已记录消费「${next.name}」`)
  }

  const remove = expense ? () => save((w) => removeExpense(w, expense.id), `已删除消费「${expense.name}」`) : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        {paid && (
          <div className="flex items-center gap-3 rounded-2xl bg-muted/50 p-3">
            <SimAvatar sim={paid.sim} />
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">
              来自 {simLabel(paid.sim)} 的{logKindName[paid.log.kind]}记录；卡片、日期和金额请在记录里修改
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: 'simlog', sim: paid.sim, log: paid.log })}>
              编辑手机卡记录
            </Button>
          </div>
        )}
        {paid ? (
          <FormRow>
            <FormField label="付款卡片">
              <CardChip card={current} className="h-9 text-sm" />
            </FormField>
            <FormField label="消费金额">
              <p className="tabular flex h-9 items-center text-sm font-medium">
                {money(original ?? 0, from)} · {formatFullDate(date)}
              </p>
            </FormField>
          </FormRow>
        ) : (
          <>
            <FormField label="付款卡片">
              <CardSelect
                cards={wallet.cards}
                value={current.id}
                onChange={target.setCard}
              />
            </FormField>
            <FormField label="消费金额" htmlFor="amount">
              <div className="flex gap-2">
                <CurrencySelect compact value={from} onChange={(c) => { setFrom(c); target.setActual('') }} className="w-24 shrink-0" />
                <MoneyInput id="amount" value={amount} onChange={setAmount} currency={from} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quick.map((c) => (
                  <button
                    type="button"
                    key={c}
                    onClick={() => { setFrom(c); target.setActual('') }}
                    className={cn('rounded-full px-2.5 py-0.5 text-xs transition-colors', c === from ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </FormField>
          </>
        )}
        {current.currencies.length > 1 && (
          <FormField label="入账账户" hint="这笔消费记入卡片的哪个币种账户">
            <ToggleGroup value={[to]} onValueChange={(x) => x[0] && target.setTo(x[0] as string)} size="sm" spacing={0}>
              {current.currencies.map((c) => (
                <ToggleGroupItem key={c} value={c}>
                  {c}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FormField>
        )}
        <FormRow>
          {!paid && (
            <FormField label="消费日期">
              <DatePicker value={date} onChange={setDate} max={today()} />
            </FormField>
          )}
          <FormField label="说明" htmlFor="name">
            <Input id="name" list="expense-names" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如 东京晚餐" maxLength={240} />
            <datalist id="expense-names">
              {[...new Set(recent.map((x) => x.name))].slice(0, 20).map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </FormField>
        </FormRow>
        {conversion.foreign && <ConversionPanel conversion={conversion} from={from} to={to} actual={actual} onActual={target.setActual} />}
        {people.length > 0 && (
          <FormField label="分账" hint={person ? '划给成员的金额会计入 TA 的待还' : '副卡或代付的消费可以划给成员'}>
            <ToggleGroup value={[person || 'none']} onValueChange={(v) => v[0] && setPerson(v[0] === 'none' ? '' : (v[0] as string))} spacing={1.5} className="flex-wrap">
              <ToggleGroupItem value="none" className="rounded-full px-3">
                不分账
              </ToggleGroupItem>
              {people.map((p) => (
                <ToggleGroupItem key={p.id} value={p.id} className="gap-1.5 rounded-full px-3">
                  <PersonDot person={p} />
                  {p.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {person && (
              <div className="flex flex-wrap items-center gap-2">
                <ToggleGroup value={[partial ? 'part' : 'all']} onValueChange={(v) => v[0] && setPartial(v[0] === 'part')} size="sm" spacing={0}>
                  <ToggleGroupItem value="all">全部金额</ToggleGroupItem>
                  <ToggleGroupItem value="part">部分金额</ToggleGroupItem>
                </ToggleGroup>
                {partial && (
                  <div className="w-40">
                    <MoneyInput value={shareAmount} onChange={setShareAmount} currency={to} placeholder="例如 50.00" />
                  </div>
                )}
              </div>
            )}
          </FormField>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={expense ? '保存消费' : '记录这笔消费'} onDelete={remove} deleteLabel="删除这笔消费" deleteWarning={`将删除「${expense?.name}」，${paid ? '手机卡上的那条记录会保留，只是不再关联这笔消费' : '用它计算的达标任务进度会随之减少'}；无法恢复`} />
    </form>
  )
}
