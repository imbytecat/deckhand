import { useState } from 'react'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { DatePicker, MoneyInput } from '@/components/pickers'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { feeDates } from '@/domain/billing'
import { uid, type Perk, type PerkLog } from '@/domain/model'
import { measure, progress } from '@/domain/perks'
import { useUpdate, useWallet } from '@/lib/api'
import { formatShort, today } from '@/lib/dates'
import { parseAmount } from '@/lib/money'

/** Records one use of a quota, a manual adjustment to a goal, or marks a goal as redeemed. */
export function UseForm({ perk, onDone }: { perk: Perk; onDone: () => void }) {
  const wallet = useWallet()
  const { update, pending } = useUpdate()
  const p = progress(perk, wallet)
  const goal = perk.type === 'goal'
  const [mode, setMode] = useState<'use' | 'done'>(goal && p.reached && !p.done ? 'done' : 'use')
  const [date, setDate] = useState(p.window.end && p.window.end < today() ? p.window.end : today())
  const [count, setCount] = useState(goal ? '' : '1')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const min = perk.start
  const max = perk.end && perk.end < today() ? perk.end : today()
  // A fee-waiver goal settles the annual fee charged right after its period.
  const waived = perk.waivesFee
    ? wallet.cards.flatMap((card) => {
        const fee = perk.cardIds.includes(card.id) ? feeDates(card, p.window.end || today()) : null
        return fee && !fee.next.record ? [{ card, date: fee.next.date }] : []
      })
    : []

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const n = count.trim() ? Number(count) : 0
    const a = amount.trim() ? parseAmount(amount, perk.currency) : 0
    if (!Number.isInteger(n) || n < 0 || a === null) return setError('请检查数量和金额')
    if (mode === 'use' && !n && !a && !note.trim()) return setError('请填写数量、金额或备注')
    if (date < min || date > max) return setError('日期需在权益有效期内，且不晚于今天')
    const log: PerkLog = mode === 'done'
      ? { id: uid(), date, count: 0, amount: 0, note: note.trim(), done: true }
      : { id: uid(), date, count: n, amount: a, note: note.trim(), done: false }
    const fees = mode === 'done' ? waived : []
    await update(
      (w) => ({
        ...w,
        perks: w.perks.map((x) => (x.id === perk.id ? { ...x, logs: [...x.logs, log] } : x)),
        cards: w.cards.map((c) => {
          const fee = fees.find((f) => f.card.id === c.id)
          return fee ? { ...c, feeLog: [...c.feeLog, { date: fee.date, outcome: 'waived' as const, amount: 0 }].sort((a, b) => a.date.localeCompare(b.date)) } : c
        }),
      }),
      mode === 'done' ? (fees.length ? '已标记兑现，年费记为已减免' : '已标记兑现') : '已记录',
    )
    onDone()
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <div className="rounded-2xl bg-muted/50 px-4 py-3 text-sm">
          {perk.type === 'quota'
            ? `本期剩余 ${measure(perk, p.left)}`
            : `本期已完成 ${[...(perk.count ? [`${p.count} / ${perk.count} ${perk.unit}`] : []), ...(perk.amount ? [`${measure(perk, p.amount, false)} / ${measure(perk, perk.amount, false)}`] : [])].join('，')}`}
        </div>
        {goal && (
          <ToggleGroup value={[mode]} onValueChange={(x) => x[0] && setMode(x[0] as typeof mode)} variant="outline" size="sm" spacing={0}>
            <ToggleGroupItem value="use">补记进度</ToggleGroupItem>
            <ToggleGroupItem value="done">标记已兑现</ToggleGroupItem>
          </ToggleGroup>
        )}
        <FormField label="日期">
          <DatePicker value={date} onChange={setDate} min={min} max={max} />
        </FormField>
        {mode === 'use' && (
          <FormRow>
            {(perk.count > 0 || goal) && (
              <FormField label={goal ? `补记笔数（${perk.unit}）` : `使用数量（${perk.unit}）`} htmlFor="use-count">
                <Input id="use-count" inputMode="numeric" className="tabular" value={count} onChange={(e) => setCount(e.target.value)} placeholder="0" />
              </FormField>
            )}
            {(perk.amount > 0 || goal) && (
              <FormField label={goal ? '补记金额' : '使用金额'} htmlFor="use-amount">
                <MoneyInput id="use-amount" value={amount} onChange={setAmount} currency={perk.currency} />
              </FormField>
            )}
          </FormRow>
        )}
        <FormField label="备注" htmlFor="use-note" hint={goal && mode === 'use' ? '银行口径与消费记录不一致时，可在这里补记差额' : undefined}>
          <Input id="use-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === 'done' ? '例如 年费已减免、礼品已到账' : '例如 浦东 T2 贵宾厅'} />
        </FormField>
        {mode === 'done' && waived.map((f) => (
          <p key={f.card.id} className="rounded-2xl bg-success/10 px-4 py-3 text-sm text-success">
            同时记录 {f.card.bank} {f.card.name} {formatShort(f.date)} 的年费为“已减免”
          </p>
        ))}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={mode === 'done' ? '标记兑现' : '记录'} />
    </form>
  )
}
