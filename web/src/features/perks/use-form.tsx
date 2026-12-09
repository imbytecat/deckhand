import { useState } from 'react'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { DatePicker, MoneyInput } from '@/components/pickers'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { feeDates, setFeeRecord } from '@/domain/billing'
import { uid, type Perk } from '@/domain/model'
import { addPerkLog, measure, progress } from '@/domain/perks'
import { useSave, useWallet } from '@/lib/api'
import { formatFullDate, formatShort, today } from '@/lib/dates'
import { parseAmount } from '@/lib/money'

/** Records one use of a quota, a manual adjustment to a goal, or marks a goal as redeemed. */
export function UseForm({ perk, onDone }: { perk: Perk; onDone: () => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const p = progress(perk, wallet)
  const goal = perk.type === 'goal'
  const [mode, setMode] = useState<'use' | 'done'>(goal && p.reached && !p.done ? 'done' : 'use')
  const [date, setDate] = useState(p.window.end && p.window.end < today() ? p.window.end : today())
  const [count, setCount] = useState(!goal && perk.count > 0 ? '1' : '')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  // Only the fields on screen count: a hidden one must not block saving or add a value.
  const askCount = perk.count > 0 || goal
  const askAmount = perk.amount > 0 || goal
  const dateLabel = mode === 'done' ? '兑现日期' : goal ? '补记日期' : '使用日期'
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
    const typing = mode === 'use'
    const countLabel = goal ? '补记笔数' : '使用数量'
    const amountLabel = goal ? '补记金额' : '使用金额'
    const n = typing && askCount && count.trim() ? Number(count) : 0
    const a = typing && askAmount && amount.trim() ? parseAmount(amount, perk.currency) : 0
    if (!Number.isInteger(n) || n < 0) return setError(`「${countLabel}」须为 0 或正整数，例如 1`)
    if (a === null) return setError(`「${amountLabel}」只能填数字，例如 100.00`)
    if (typing && !n && !a && !note.trim()) return setError(`请至少填写${[askCount && `「${countLabel}」`, askAmount && `「${amountLabel}」`, '「备注」'].filter(Boolean).join('、')}中的一项`)
    if (date < min) return setError(`「${dateLabel}」不能早于这项权益的生效日期（${formatFullDate(min)}）`)
    if (date > max) return setError(max === today() ? `「${dateLabel}」不能晚于今天` : `「${dateLabel}」不能晚于这项权益的截止日期（${formatFullDate(max)}）`)
    const log = { id: uid(), date, count: n, amount: a, note: note.trim(), done: mode === 'done' }
    const fees = mode === 'done' ? waived : []
    await save(
      (w) => ({
        ...addPerkLog(w, perk.id, log),
        cards: w.cards.map((c) => {
          const fee = fees.find((f) => f.card.id === c.id)
          return fee ? setFeeRecord(c, { date: fee.date, outcome: 'waived', amount: 0 }) : c
        }),
      }),
      mode === 'done' ? (fees.length ? `已将「${perk.name}」标记为已兑现，年费记为已减免` : `已将「${perk.name}」标记为已兑现`) : `已为「${perk.name}」添加一条记录`,
    )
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
          <ToggleGroup value={[mode]} onValueChange={(x) => x[0] && setMode(x[0] as typeof mode)} size="sm" spacing={0}>
            <ToggleGroupItem value="use">补记进度</ToggleGroupItem>
            <ToggleGroupItem value="done">标记已兑现</ToggleGroupItem>
          </ToggleGroup>
        )}
        {mode === 'done' && <p className="text-xs text-muted-foreground">「已兑现」表示这一期的奖励或年费减免已经拿到。</p>}
        <FormField label={dateLabel}>
          <DatePicker value={date} onChange={setDate} min={min} max={max} />
        </FormField>
        {mode === 'use' && (
          <FormRow>
            {askCount && (
              <FormField label={goal ? `补记笔数（${perk.unit}）` : `使用数量（${perk.unit}）`} htmlFor="use-count">
                <Input id="use-count" inputMode="numeric" className="tabular" value={count} onChange={(e) => setCount(e.target.value)} placeholder="例如 1" />
              </FormField>
            )}
            {askAmount && (
              <FormField label={goal ? '补记金额' : '使用金额'} htmlFor="use-amount">
                <MoneyInput id="use-amount" value={amount} onChange={setAmount} currency={perk.currency} />
              </FormField>
            )}
          </FormRow>
        )}
        <FormField label="备注" htmlFor="use-note" hint={goal && mode === 'use' ? '银行口径与消费记录不一致时，可在这里补记差额' : undefined}>
          <Input id="use-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1200} placeholder={mode === 'done' ? '例如 年费已减免、礼品已到账' : '例如 浦东 T2 贵宾厅'} />
        </FormField>
        {mode === 'done' && waived.map((f) => (
          <p key={f.card.id} className="rounded-2xl bg-success/10 px-4 py-3 text-sm text-success">
            同时将 {f.card.bank} {f.card.name} {formatShort(f.date)} 的年费记为「已减免」
          </p>
        ))}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={mode === 'done' ? '标记为已兑现' : '保存记录'} />
    </form>
  )
}
