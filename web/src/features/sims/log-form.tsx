import { useState } from 'react'
import { ConversionPanel } from '@/components/conversion'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { CardSelect, DatePicker, MoneyInput, RegionChips } from '@/components/pickers'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { blankLog, removeExpense, removeSimLog, uid, upsert, type Expense, type Sim, type SimLog, type SimLogKind } from '@/domain/model'
import { keepState, ledger, logKindName, nextValidity, simLabel, suggestedKind } from '@/domain/sims'
import { useConversion } from '@/hooks/use-conversion'
import { useUpdate, useWallet } from '@/lib/api'
import { daysUntil, formatShort, shiftDays, today } from '@/lib/dates'
import { amountInput, money, parseAmount } from '@/lib/money'

type Pay = 'balance' | 'card' | 'other'
const kinds: SimLogKind[] = ['topup', 'plan', 'use', 'balance']
const durations = [1, 3, 7, 10, 14, 30]
const uses = ['发短信', '打电话', '用流量']

export function SimLogForm({ sim, log, kind: initialKind, onDone }: { sim: Sim; log?: SimLog; kind?: SimLogKind; onDone: () => void }) {
  const wallet = useWallet()
  const { update, pending } = useUpdate()
  const currency = sim.currency
  const linked = log?.expenseId ? wallet.expenses.find((e) => e.id === log.expenseId) : undefined
  const others = { ...sim, logs: sim.logs.filter((l) => l.id !== log?.id) }

  const [kind, setKind] = useState<SimLogKind>(log?.kind ?? initialKind ?? suggestedKind(sim.keep))
  const [date, setDate] = useState(log?.date ?? today())
  const [amount, setAmount] = useState(log ? amountInput(log.amount, currency) : '')
  const [pay, setPay] = useState<Pay>(log ? (log.fromBalance ? 'balance' : log.expenseId ? 'card' : 'other') : defaultPay(kind))
  const recentCard = [...wallet.expenses].sort((a, b) => b.date.localeCompare(a.date))[0]?.cardId
  const [cardId, setCardId] = useState(linked?.cardId ?? (sim.keep.cardId || sim.cardIds[0] || recentCard || wallet.cards[0]?.id || ''))
  const [chosenTo, setTo] = useState(linked?.to ?? '')
  const [actual, setActual] = useState(linked?.source === 'manual' ? amountInput(linked.settled, linked.to) : '')
  const [name, setName] = useState(log?.name ?? '')
  const [start, setStart] = useState(log?.start || date)
  const [end, setEnd] = useState(log?.end ?? '')
  const gb = !!log?.data && log.data % 1024 === 0
  const [dataUnit, setDataUnit] = useState<'MB' | 'GB'>(log?.data && !gb ? 'MB' : 'GB')
  const [data, setData] = useState(log?.data ? String(gb ? log.data / 1024 : log.data) : '')
  const [regions, setRegions] = useState(log?.regions ?? [])
  const [until, setUntil] = useState(log ? log.until : estimate(kind, date))
  const [untilTouched, setUntilTouched] = useState(!!log)
  const [note, setNote] = useState(log?.note ?? '')
  const [error, setError] = useState('')

  /** How each kind can be paid: use comes out of the balance or is free, top-ups come from outside. */
  function payments(k: SimLogKind): Pay[] {
    const card: Pay[] = wallet.cards.length ? ['card'] : []
    if (k === 'topup') return [...card, 'other']
    if (k === 'plan') return ['balance', ...card, 'other']
    return k === 'use' ? ['balance', 'other'] : []
  }
  function defaultPay(k: SimLogKind): Pay {
    return payments(k)[0] ?? 'other'
  }
  /** Only a top-up has a predictable new validity, and only when the rule adds fixed days. */
  function estimate(k: SimLogKind, d: string) {
    return k === 'topup' ? nextValidity(others, d) : ''
  }

  const card = wallet.cards.find((c) => c.id === cardId) ?? wallet.cards[0]
  const to = card ? (card.currencies.includes(chosenTo) ? chosenTo : card.currencies.includes(currency) ? currency : card.currencies[0]) : currency
  const conversion = useConversion({ from: currency, to, date, amount, actual, saved: linked })
  const paying = kind !== 'balance'
  const payLabel: Record<Pay, string> = { balance: '余额', card: '信用卡', other: '其他方式' }
  const balance = ledger(others, date).amount
  const showUntil = kind !== 'use' && (sim.keep.kind === 'validity' || !!log?.until)
  // What a top-up buys on a number whose fee comes out of the balance.
  const topUp = parseAmount(amount || '0', currency)
  const after =
    kind === 'topup' && sim.keep.kind === 'cycle' && !sim.keep.cardId && topUp
      ? keepState({ ...others, logs: [...others.logs, { ...blankLog('topup', date), amount: topUp }] })
      : null
  const planNames = [...new Set(wallet.sims.flatMap((s) => s.logs.filter((l) => l.kind === 'plan').map((l) => l.name)))].slice(0, 20)

  // A new entry starts from the usual payment for its kind; an edited one keeps its own unless it no longer fits.
  const changeKind = (k: SimLogKind) => {
    setKind(k)
    if (!log || !payments(k).includes(pay)) setPay(defaultPay(k))
    if (!untilTouched) setUntil(estimate(k, date))
  }
  const changeDate = (d: string) => {
    if (!start || start === date) setStart(d)
    setDate(d)
    if (!untilTouched) setUntil(estimate(kind, d))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const value = parseAmount(amount || '0', currency)
    if (value === null) return setError('金额格式不正确')
    if (kind === 'topup' && !value) return setError('请输入充值金额')
    if (kind === 'plan' && !name.trim()) return setError('请填写套餐名称')
    if (kind === 'plan' && end && end < start) return setError('结束日期不能早于开始日期')
    if (showUntil && until && until < date) return setError('有效期不能早于记录日期')
    const mb = data.trim() ? Math.round(Number(data) * (dataUnit === 'GB' ? 1024 : 1)) : 0
    if (kind === 'plan' && !(mb >= 0 && mb <= 100_000_000)) return setError('流量格式不正确')
    const byCard = paying && pay === 'card' && !!card
    let expense: Expense | undefined
    if (byCard) {
      if (!value) return setError('用信用卡付款时金额须大于 0')
      const booked = conversion.book()
      if (typeof booked === 'string') return setError(booked)
      const auto = (k: SimLogKind, n: string) => `${simLabel(sim)} ${k === 'plan' ? n : logKindName[k]}`.slice(0, 120)
      // A name given to the expense itself survives edits to the entry.
      const renamed = linked && log && linked.name !== auto(log.kind, log.name)
      expense = {
        ...(linked?.ref && { ref: linked.ref }),
        id: linked?.id ?? uid(), cardId: card.id, name: renamed ? linked.name : auto(kind, name.trim()), date, from: currency, to, original: value, ...booked,
        ...(linked?.shares && { shares: linked.shares.map((s) => ({ ...s, amount: Math.min(s.amount, booked.settled) })) }),
      }
    }
    const plan = kind === 'plan'
    const next: SimLog = {
      ...blankLog(kind, date),
      id: log?.id ?? uid(),
      amount: value,
      fromBalance: paying && pay === 'balance',
      expenseId: expense?.id ?? '',
      name: kind === 'plan' || kind === 'use' ? name.trim() : '',
      start: plan ? start : '', end: plan ? end : '', data: plan ? mb : 0, regions: plan ? regions : [],
      until: showUntil ? until : '',
      note: note.trim(),
    }
    await update((w) => {
      let x = log?.expenseId && !expense ? removeExpense(w, log.expenseId) : w
      if (expense) x = { ...x, expenses: upsert(x.expenses, expense) }
      return { ...x, sims: x.sims.map((s) => (s.id === sim.id ? { ...s, logs: upsert(s.logs, next) } : s)) }
    }, log ? '记录已更新' : `已记录${logKindName[kind]}`)
    onDone()
  }

  const remove = log
    ? async () => {
        await update((w) => removeSimLog(w, sim.id, log), '记录已删除')
        onDone()
      }
    : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <ToggleGroup value={[kind]} onValueChange={(x) => x[0] && changeKind(x[0] as SimLogKind)} variant="outline" spacing={0} className="w-full">
          {kinds.map((k) => (
            <ToggleGroupItem key={k} value={k} className="flex-1">
              {logKindName[k]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        {(kind === 'plan' || kind === 'use') && (
          <FormField label={kind === 'plan' ? '套餐名称' : '说明'} htmlFor="name">
            <Input id="name" list="log-names" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'plan' ? '例如 亚太漫游 7 天 5GB' : '选填，例如 发短信'} maxLength={120} />
            <datalist id="log-names">
              {(kind === 'plan' ? planNames : uses).map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </FormField>
        )}
        <FormRow>
          <FormField label={kind === 'balance' ? '读数日期' : kind === 'plan' ? '购买日期' : '日期'}>
            <DatePicker value={date} onChange={(d) => d && changeDate(d)} max={today()} />
          </FormField>
          <FormField
            label={{ topup: '充值金额', plan: '套餐价格', use: '花费', balance: '当前余额' }[kind]}
            htmlFor="amount"
            hint={
              kind === 'balance'
                ? balance !== null
                  ? `按记录推算是 ${money(balance, currency)}`
                  : '以运营商 App 或短信查到的为准'
                : kind === 'use'
                  ? '免费的使用填 0'
                  : after && after.balance.amount !== null && after.deadline
                    ? `充值后余额 ${money(after.balance.amount, currency)}，够扣 ${after.covered ?? 0} 期，保号到 ${formatShort(after.deadline)}`
                    : undefined
            }
          >
            <MoneyInput id="amount" value={amount} onChange={setAmount} currency={currency} />
          </FormField>
        </FormRow>

        {paying && (
          <FormField label="付款方式" hint={pay === 'balance' && balance !== null ? `当前余额 ${money(balance, currency)}` : pay === 'card' ? '会同时记一笔信用卡消费' : undefined}>
            <ToggleGroup value={[pay]} onValueChange={(x) => x[0] && setPay(x[0] as Pay)} variant="outline" spacing={0}>
              {payments(kind).map((p) => (
                <ToggleGroupItem key={p} value={p}>
                  {payLabel[p]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FormField>
        )}
        {paying && pay === 'card' && card && (
          <>
            <FormRow>
              <FormField label="付款卡片">
                <CardSelect cards={wallet.cards} value={card.id} onChange={(id) => { setCardId(id); setTo(''); setActual('') }} />
              </FormField>
              {card.currencies.length > 1 && (
                <FormField label="入账账户">
                  <ToggleGroup value={[to]} onValueChange={(x) => x[0] && (setTo(x[0] as string), setActual(''))} variant="outline" spacing={0}>
                    {card.currencies.map((c) => (
                      <ToggleGroupItem key={c} value={c}>
                        {c}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </FormField>
              )}
            </FormRow>
            {conversion.foreign && <ConversionPanel conversion={conversion} from={currency} to={to} actual={actual} onActual={setActual} />}
          </>
        )}

        {kind === 'plan' && (
          <>
            <FormRow>
              <FormField label="生效日期">
                <DatePicker value={start} onChange={(d) => d && setStart(d)} />
              </FormField>
              <FormField label="到期日期">
                <DatePicker value={end} onChange={setEnd} clearable min={start} placeholder="选填" />
              </FormField>
            </FormRow>
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {durations.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setEnd(shiftDays(start, n))}
                  className={`rounded-full px-2.5 py-0.5 text-xs transition-colors ${end && daysUntil(end, start) === n ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`}
                >
                  {n} 天
                </button>
              ))}
            </div>
            <FormField label="流量" htmlFor="data">
              <div className="flex gap-2 sm:w-1/2">
                <Input id="data" inputMode="decimal" className="tabular" placeholder="选填" value={data} onChange={(e) => setData(e.target.value.replace(/[^\d.]/g, ''))} />
                <ToggleGroup value={[dataUnit]} onValueChange={(x) => x[0] && setDataUnit(x[0] as 'MB' | 'GB')} variant="outline" spacing={0} className="shrink-0">
                  <ToggleGroupItem value="GB">GB</ToggleGroupItem>
                  <ToggleGroupItem value="MB">MB</ToggleGroupItem>
                </ToggleGroup>
              </div>
            </FormField>
            <FormField label="覆盖地区" hint="漫游套餐能用的国家或地区">
              <RegionChips value={regions} onChange={setRegions} />
            </FormField>
          </>
        )}
        {showUntil && (
          <FormField
            label={kind === 'balance' ? '有效期至' : '新有效期至'}
            hint={
              kind === 'balance'
                ? '运营商 App 或短信里显示的到期日，会替换之前推算的日期'
                : kind === 'topup' && sim.keep.extend
                  ? `按规则顺延 ${sim.keep.extend} 天，以运营商短信为准`
                  : '填写运营商短信里的到期日'
            }
          >
            <DatePicker
              value={until}
              onChange={(d) => {
                setUntil(d)
                setUntilTouched(true)
              }}
              clearable
              min={date}
              placeholder="选填"
            />
          </FormField>
        )}
        <FormField label="备注" htmlFor="note">
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="选填" maxLength={600} />
        </FormField>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={log ? '保存' : '记录'} onDelete={remove} deleteWarning={log?.expenseId ? '关联的信用卡消费会一起删除' : undefined} />
    </form>
  )
}
