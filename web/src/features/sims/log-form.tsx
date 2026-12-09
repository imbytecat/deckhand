import { useState } from 'react'
import { ConversionPanel } from '@/components/conversion'
import { FormBody, FormField, FormFooter, FormRow } from '@/components/form'
import { CardSelect, DatePicker, MoneyInput, RegionChips } from '@/components/pickers'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { blankLog, modify, newestFirst, removeExpense, removeSimLog, uid, upsert, type Expense, type Sim, type SimLog, type SimLogKind } from '@/domain/model'
import { keepState, logKindName, nextValidity, simLabel, simLedger, simLogExpense, suggestedKind } from '@/domain/sims'
import { useChargeTarget } from '@/hooks/use-charge-target'
import { useConversion } from '@/hooks/use-conversion'
import { useSave, useWallet } from '@/lib/api'
import { daysUntil, formatShort, shiftDays, today } from '@/lib/dates'
import { amountInput, money, parseAmount } from '@/lib/money'

type Pay = 'balance' | 'card' | 'other'
const kinds: SimLogKind[] = ['topup', 'plan', 'use', 'balance']
const durations = [1, 3, 7, 10, 14, 30]
const uses = ['发短信', '打电话', '用流量']

export function SimLogForm({ sim, log, kind: initialKind, onDone }: { sim: Sim; log?: SimLog; kind?: SimLogKind; onDone: () => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const currency = sim.currency
  const linked = log?.expenseId ? wallet.expenses.find((e) => e.id === log.expenseId) : undefined
  const others = { ...sim, logs: sim.logs.filter((l) => l.id !== log?.id) }

  const [kind, setKind] = useState<SimLogKind>(log?.kind ?? initialKind ?? suggestedKind(sim.keep))
  const [date, setDate] = useState(log?.date ?? today())
  const [amount, setAmount] = useState(log ? amountInput(log.amount, currency) : '')
  const [pay, setPay] = useState<Pay>(log ? (log.fromBalance ? 'balance' : log.expenseId ? 'card' : 'other') : defaultPay(kind))
  const target = useChargeTarget(
    wallet.cards,
    {
      cardId: linked?.cardId ?? (sim.keep.cardId || sim.cardIds[0] || newestFirst(wallet.expenses)[0]?.cardId || ''),
      to: linked?.to ?? '',
      actual: linked?.source === 'manual' ? amountInput(linked.settled, linked.to) : '',
    },
    currency,
  )
  const { card, to, actual } = target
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

  const conversion = useConversion({ from: currency, to, date, amount, actual, saved: linked })
  const paying = kind !== 'balance'
  const amountLabel = { topup: '充值金额', plan: '套餐价格', use: '本次花费', balance: '当前余额' }[kind]
  const dateLabel = kind === 'balance' ? '查询日期' : kind === 'plan' ? '购买日期' : '日期'
  const untilLabel = kind === 'balance' ? '有效期至' : '新有效期至'
  const payLabel: Record<Pay, string> = { balance: '余额', card: '信用卡', other: '其他方式' }
  const balance = simLedger(others, date).amount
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
    if (value === null) return setError(`「${amountLabel}」只能填数字，例如 30.00`)
    if (kind === 'topup' && !value) return setError('请填写「充值金额」，例如 30.00')
    if (kind === 'plan' && !name.trim()) return setError('请填写「套餐名称」，例如 亚太漫游 7 天 5GB')
    if (kind === 'plan' && end && end < start) return setError('「到期日期」不能早于「生效日期」')
    if (showUntil && until && until < date) return setError(`「${untilLabel}」不能早于「${dateLabel}」`)
    const mb = data.trim() ? Math.round(Number(data) * (dataUnit === 'GB' ? 1024 : 1)) : 0
    if (kind === 'plan' && !(mb >= 0 && mb <= 100_000_000)) return setError('「流量」只能填数字，例如 5')
    const byCard = paying && pay === 'card' && !!card
    let expense: Expense | undefined
    if (byCard) {
      if (!value) return setError(`选了信用卡付款，「${amountLabel}」需要大于 0`)
      const booked = conversion.book()
      if (typeof booked === 'string') return setError(booked)
      expense = simLogExpense(sim, { kind, name: name.trim(), date }, { log, expense: linked }, { cardId: card.id, to, original: value, booking: booked })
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
    await save((w) => {
      let x = log?.expenseId && !expense ? removeExpense(w, log.expenseId) : w
      if (expense) x = { ...x, expenses: upsert(x.expenses, expense) }
      return { ...x, sims: modify(x.sims, sim.id, (s) => ({ ...s, logs: upsert(s.logs, next) })) }
    }, log ? `已更新「${simLabel(sim)}」的${logKindName[kind]}记录` : `已为「${simLabel(sim)}」添加${logKindName[kind]}记录`)
  }

  const remove = log ? () => save((w) => removeSimLog(w, sim.id, log), `已删除「${simLabel(sim)}」的${logKindName[log.kind]}记录`) : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <ToggleGroup value={[kind]} onValueChange={(x) => x[0] && changeKind(x[0] as SimLogKind)} spacing={0} className="w-full">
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
          <FormField label={dateLabel}>
            <DatePicker value={date} onChange={changeDate} max={today()} />
          </FormField>
          <FormField
            label={amountLabel}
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
            <ToggleGroup value={[pay]} onValueChange={(x) => x[0] && setPay(x[0] as Pay)} spacing={0}>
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
                <CardSelect cards={wallet.cards} value={card.id} onChange={target.setCard} />
              </FormField>
              {card.currencies.length > 1 && (
                <FormField label="入账账户">
                  <ToggleGroup value={[to]} onValueChange={(x) => x[0] && target.setTo(x[0] as string)} spacing={0}>
                    {card.currencies.map((c) => (
                      <ToggleGroupItem key={c} value={c}>
                        {c}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </FormField>
              )}
            </FormRow>
            {conversion.foreign && <ConversionPanel conversion={conversion} from={currency} to={to} actual={actual} onActual={target.setActual} />}
          </>
        )}

        {kind === 'plan' && (
          <>
            <FormRow>
              <FormField label="生效日期">
                <DatePicker value={start} onChange={setStart} />
              </FormField>
              <FormField label="到期日期">
                <DatePicker value={end} onChange={setEnd} clearable min={start} placeholder="不填则无固定到期日" />
              </FormField>
            </FormRow>
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {durations.map((n) => (
                <button
                  key={n}
                  type="button"
                  title={`到期日期设为生效后 ${n} 天`}
                  aria-label={`到期日期设为生效后 ${n} 天`}
                  onClick={() => setEnd(shiftDays(start, n))}
                  className={`rounded-full px-2.5 py-0.5 text-xs transition-colors ${end && daysUntil(end, start) === n ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`}
                >
                  {n} 天
                </button>
              ))}
            </div>
            <FormField label="流量" htmlFor="data">
              <div className="flex gap-2 sm:w-1/2">
                <Input id="data" inputMode="decimal" className="tabular" placeholder="例如 5" value={data} onChange={(e) => setData(e.target.value.replace(/[^\d.]/g, ''))} />
                <ToggleGroup value={[dataUnit]} onValueChange={(x) => x[0] && setDataUnit(x[0] as 'MB' | 'GB')} spacing={0} className="shrink-0">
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
            label={untilLabel}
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
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="选填，例如 在机场门店充的" maxLength={600} />
        </FormField>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={log ? '保存记录' : '添加记录'} onDelete={remove} deleteLabel="删除这条记录" deleteWarning={log?.expenseId ? '这条记录对应的信用卡消费会一起删除，无法恢复' : '删除后无法恢复'} />
    </form>
  )
}
