import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { FormBody, FormField, FormFooter, FormRow, FormSection } from '@/components/form'
import { CardSelect, CardToggles, CurrencySelect, DatePicker, MoneyInput, PhoneInput, TagsInput } from '@/components/pickers'
import { SimAvatar, SimFace } from '@/components/sim-face'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { blankKeep, blankLog, blankSim, newestFirst, themes, upsert, type Keep, type Sim } from '@/domain/model'
import { carriers, keepPresets, simLabel } from '@/domain/sims'
import { useDebounced } from '@/hooks/use-debounced'
import { useCarrierIcons, useSave, useWallet } from '@/lib/api'
import { formatShort, today } from '@/lib/dates'
import { amountInput, parseAmount } from '@/lib/money'
import { possiblePhone } from '@/lib/phone'
import { currenciesForRegion } from '@/lib/regions'
import { cn } from 'cn'

const services = ['Apple ID', 'Google', '微信', '支付宝', 'WhatsApp', 'Telegram', 'PayPal', '银行 App']
const countable = [['use', '使用'], ['topup', '充值'], ['plan', '买套餐']] as const

const whole = (s: string) => (/^\d{1,4}$/.test(s.trim()) ? Number(s) : NaN)

const schema = z
  .object({
    carrier: z.string().trim().min(1, '请填写「运营商」，例如 giffgaff').max(120, '「运营商」最多 120 个字'),
    name: z.string().trim().max(120, '「备注名」最多 120 个字'),
    number: z.string(),
    region: z.string(),
    currency: z.string(),
    form: z.enum(['physical', 'esim']),
    iccid: z.string().regex(/^(\d{18,22})?$/, '「SIM 卡编号（ICCID）」应为 18–22 位数字，不含空格和横线'),
    theme: z.enum(themes.map((t) => t.id) as [Sim['theme'], ...Sim['theme'][]]),
    icon: z.string(),
    kind: z.enum(['none', 'cycle', 'use', 'validity']),
    fee: z.string(),
    every: z.string(),
    unit: z.enum(['day', 'month']),
    since: z.string(),
    until: z.string(),
    extend: z.string(),
    grace: z.string(),
    counts: z.array(z.enum(['use', 'topup', 'plan'])),
    payer: z.string(),
    balance: z.string(),
    cardIds: z.array(z.string()),
    services: z.array(z.string()),
    device: z.string().max(120, '「所在设备」最多 120 个字'),
    note: z.string().max(1200, '「备注」最多 1200 个字'),
    closed: z.string(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (v.number && !possiblePhone(v.number)) issue('number', '「手机号码」位数不对，请检查是否多填或漏填')
    else if (!v.region) issue('number', '请选择「手机号码」所属的地区：点左侧旗帜，或输入以 + 和国家代码开头的号码，例如 +44')
    if (v.balance.trim() && parseAmount(v.balance, v.currency) === null) issue('balance', '「当前余额」只能填数字，例如 10.50')
    if (v.kind === 'none') return
    const grace = whole(v.grace || '0')
    if (!(grace <= 400)) issue('grace', '「宽限期」请填 0–400 的整数天数')
    if (v.kind === 'validity') {
      if (!v.until) issue('until', '请选择「有效期至」的日期')
      if (!(whole(v.extend || '0') <= 1100)) issue('extend', '「每次充值延长」请填 0–1100 的整数天数')
      return
    }
    const every = whole(v.every)
    if (!(every >= 1 && every <= (v.unit === 'day' ? 1100 : 36))) issue('every', `「${v.kind === 'cycle' ? '扣费周期' : '最长间隔'}」请填 ${v.unit === 'day' ? '1–1100 的整数天数' : '1–36 的整数月数'}`)
    if (!v.since) issue('since', v.kind === 'cycle' ? '请选择「最近一次扣费」的日期' : '请选择「上次使用」的日期')
    if (v.kind === 'cycle' && !parseAmount(v.fee, v.currency)) issue('fee', '请填写「每期费用」，例如 30.00')
    if (v.kind === 'use' && !v.counts.length) issue('counts', '请在「算作使用」里至少选一项')
  })
type Values = z.infer<typeof schema>

/** The rule as saved: only the fields its kind uses. */
function keepFrom(v: Values): Keep {
  const grace = whole(v.grace || '0')
  switch (v.kind) {
    case 'none':
      return blankKeep()
    case 'cycle':
      return { ...blankKeep(), kind: 'cycle', fee: parseAmount(v.fee, v.currency)!, every: whole(v.every), unit: v.unit, since: v.since, grace, cardId: v.payer }
    case 'use':
      return { ...blankKeep(), kind: 'use', every: whole(v.every), unit: v.unit, since: v.since, grace, counts: v.counts }
    case 'validity':
      return { ...blankKeep(), kind: 'validity', until: v.until, extend: whole(v.extend || '0'), grace }
  }
}

export function SimForm({ sim, onDone, onSaved }: { sim?: Sim; onDone: () => void; onSaved?: (sim: Sim) => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const base = sim ?? blankSim()
  const k = base.keep
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      carrier: base.carrier, name: base.name, number: base.number, region: sim?.region ?? '',
      currency: base.currency, form: base.form, iccid: base.iccid, theme: base.theme, icon: base.icon,
      kind: k.kind, fee: k.fee ? amountInput(k.fee, base.currency) : '', every: k.every ? String(k.every) : '', unit: k.unit,
      since: k.since, until: k.until, extend: k.extend ? String(k.extend) : '', grace: k.grace ? String(k.grace) : '',
      counts: k.counts, payer: k.cardId, balance: '', cardIds: base.cardIds, services: base.services,
      device: base.device, note: base.note, closed: base.closed,
    },
  })
  const v = useWatch({ control: form.control }) as Values
  const errors = form.formState.errors
  const number = possiblePhone(v.number) ?? ''
  // Porting can briefly put one number on two SIMs, so a repeat is pointed out, not refused.
  const twin = number ? wallet.sims.find((s) => s.id !== base.id && !s.closed && s.number === number) : undefined
  // Validity reported by a later entry replaces the rule's date.
  const reported = sim && newestFirst(sim.logs).find((l) => l.until)

  // Suggest the operator's icon as the carrier name is typed, until one is picked by hand.
  const [picked, setPicked] = useState(!!sim)
  const query = useDebounced(v.carrier.trim(), 450)
  const icons = useCarrierIcons(v.region, query, query.length > 1 || picked)
  const best = query && !icons.isPlaceholderData ? (icons.data?.[0]?.icon ?? '') : null
  // Until one is picked by hand the suggestion is shown, and saved with the number.
  const icon = !picked && best !== null ? best : v.icon

  const setRegion = (code: string) => {
    form.setValue('region', code)
    if (!sim?.logs.length) form.setValue('currency', currenciesForRegion([form.getValues('currency')], code)[0])
  }
  const applyPreset = (p: (typeof keepPresets)[number]) => {
    form.setValue('kind', p.keep.kind)
    form.setValue('unit', p.keep.unit)
    form.setValue('every', p.keep.every ? String(p.keep.every) : '')
    form.setValue('counts', p.keep.counts)
    if (p.keep.kind !== 'none' && p.keep.kind !== 'validity' && !form.getValues('since')) form.setValue('since', today())
    form.clearErrors()
  }

  const submit = form.handleSubmit(async (values) => {
    if (sim?.logs.length && values.currency !== sim.currency) {
      form.setError('currency', { message: `这个号码已有充值或套餐记录，「余额币种」不能再改（当前为 ${sim.currency}）` })
      return
    }
    const balance = values.balance.trim() ? parseAmount(values.balance, values.currency) : null
    const next: Sim = {
      ...base,
      carrier: values.carrier.trim(), name: values.name.trim(), region: values.region, number: values.number,
      form: values.form, iccid: values.iccid, currency: values.currency, theme: values.theme, icon,
      keep: keepFrom(values), cardIds: values.cardIds, services: values.services,
      device: values.device.trim(), note: values.note.trim(), closed: values.closed,
      logs: sim ? sim.logs : balance !== null ? [{ ...blankLog('balance'), amount: balance }] : [],
    }
    if (await save((w) => ({ ...w, sims: upsert(w.sims, next) }), sim ? `已保存手机卡「${simLabel(next)}」的修改` : `已添加手机卡「${simLabel(next)}」`)) onSaved?.(next)
  })

  const remove = sim ? () => save((w) => ({ ...w, sims: w.sims.filter((s) => s.id !== sim.id) }), `已删除手机卡「${simLabel(sim)}」`) : undefined

  const preset = keepPresets.find((p) => p.keep.kind === v.kind && (v.kind === 'none' || v.kind === 'validity' || (String(p.keep.every) === v.every && p.keep.unit === v.unit)))
  const chip = (on: boolean) =>
    cn('rounded-full border px-3 py-1 text-xs transition-colors', on ? 'border-primary bg-primary/[0.06] text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <div className="mx-auto w-full max-w-[300px] py-1">
          <SimFace sim={{ ...v, icon, number }} />
        </div>

        <FormSection title="号码">
          <FormRow>
            <FormField label="运营商" htmlFor="carrier" error={errors.carrier?.message}>
              <Input id="carrier" list="carrier-list" placeholder="例如 giffgaff" {...form.register('carrier')} />
              <datalist id="carrier-list">
                {[...new Set([...wallet.sims.map((s) => s.carrier), ...carriers])].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </FormField>
            <FormField label="备注名" htmlFor="name" error={errors.name?.message}>
              <Input id="name" placeholder="选填，例如 PayGo、主力号" {...form.register('name')} />
            </FormField>
          </FormRow>
          <FormField
            label="手机号码"
            htmlFor="number"
            error={errors.number?.message}
            hint={twin ? `${simLabel(twin)} 也登记了这个号码` : '输入 + 和国家代码会自动切换地区；没有号码的，点旗帜选地区'}
          >
            <Controller
              control={form.control}
              name="number"
              render={({ field }) => <PhoneInput id="number" value={field.value} onChange={field.onChange} region={v.region} onRegionChange={setRegion} invalid={!!errors.number} />}
            />
          </FormField>
          <FormRow>
            <FormField label="余额币种" error={errors.currency?.message} hint="充值、套餐和月租都按这个币种记">
              <Controller control={form.control} name="currency" render={({ field }) => <CurrencySelect value={field.value} onChange={field.onChange} />} />
            </FormField>
            <FormField label="卡的形态">
              <Controller
                control={form.control}
                name="form"
                render={({ field }) => (
                  <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} spacing={0} className="w-full">
                    <ToggleGroupItem value="physical" className="flex-1">实体卡</ToggleGroupItem>
                    <ToggleGroupItem value="esim" className="flex-1">eSIM</ToggleGroupItem>
                  </ToggleGroup>
                )}
              />
            </FormField>
          </FormRow>
        </FormSection>

        <FormSection title="图标与配色" aside={icons.isFetching && <Spinner className="size-3.5 text-muted-foreground" />}>
          <div className="flex flex-wrap gap-2">
            {[{ icon: '', name: '地区旗帜' }, ...(icons.data ?? []).slice(0, 11)].map((o) => (
              <button
                key={o.icon || 'flag'}
                type="button"
                title={o.name}
                aria-label={o.name}
                aria-pressed={icon === o.icon}
                onClick={() => {
                  setPicked(true)
                  form.setValue('icon', o.icon)
                }}
                className={cn('rounded-[28%] ring-offset-2 ring-offset-background transition', icon === o.icon ? 'ring-2 ring-primary' : 'hover:scale-105')}
              >
                <SimAvatar sim={{ icon: o.icon, region: v.region }} className="size-10" />
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {icons.isError ? '运营商图标暂时无法获取，先用地区旗帜。' : '选一个运营商图标；没有合适的就用地区旗帜。'}
          </p>
          <Controller
            control={form.control}
            name="theme"
            render={({ field }) => (
              <div className="grid grid-cols-6 gap-2 sm:grid-cols-11">
                {themes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    title={t.name}
                    aria-label={t.name}
                    aria-pressed={field.value === t.id}
                    onClick={() => field.onChange(t.id)}
                    className={cn('rounded-[7px] ring-offset-2 ring-offset-background transition', field.value === t.id ? 'ring-2 ring-primary' : 'hover:scale-105')}
                  >
                    <span className={cn('card-face block w-full shadow-none', 'face-' + t.id)} />
                  </button>
                ))}
              </div>
            )}
          />
        </FormSection>

        <FormSection title="保号规则">
          <p className="-mt-2 text-xs text-muted-foreground">保号：运营商要求定期扣费、充值或使用，否则号码会被停机或回收。选一个最接近的规则，再填具体日期。</p>
          <div className="flex flex-wrap gap-1.5">
            {keepPresets.map((p) => (
              <button key={p.name} type="button" title={p.hint} onClick={() => applyPreset(p)} className={chip(preset === p)}>
                {p.name}
              </button>
            ))}
          </div>
          {preset && <p className="-mt-2 text-xs text-muted-foreground">{preset.hint}</p>}

          {(v.kind === 'cycle' || v.kind === 'use') && (
            <FormRow>
              <FormField label={v.kind === 'cycle' ? '扣费周期' : '最长间隔'} htmlFor="every" error={errors.every?.message} hint={v.kind === 'cycle' ? '隔多久扣一次月租' : '两次使用之间最多隔多久'}>
                <div className="flex gap-2">
                  <Input id="every" inputMode="numeric" className="tabular min-w-0" placeholder={v.unit === 'day' ? '30' : '6'} {...form.register('every')} />
                  <Controller
                    control={form.control}
                    name="unit"
                    render={({ field }) => (
                      <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} spacing={0} className="shrink-0">
                        <ToggleGroupItem value="day">天</ToggleGroupItem>
                        <ToggleGroupItem value="month">个月</ToggleGroupItem>
                      </ToggleGroup>
                    )}
                  />
                </div>
              </FormField>
              {v.kind === 'cycle' ? (
                <FormField label="每期费用" htmlFor="fee" error={errors.fee?.message}>
                  <Controller control={form.control} name="fee" render={({ field }) => <MoneyInput id="fee" value={field.value} onChange={field.onChange} currency={v.currency} invalid={!!errors.fee} />} />
                </FormField>
              ) : (
                <FormField label="算作使用" error={errors.counts?.message} hint="运营商认可的计费行为，只收短信通常不算">
                  <Controller
                    control={form.control}
                    name="counts"
                    render={({ field }) => (
                      <ToggleGroup multiple value={field.value} onValueChange={(x) => field.onChange(countable.map(([c]) => c).filter((c) => x.includes(c)))} spacing={0}>
                        {countable.map(([c, label]) => (
                          <ToggleGroupItem key={c} value={c}>
                            {label}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    )}
                  />
                </FormField>
              )}
            </FormRow>
          )}
          {(v.kind === 'cycle' || v.kind === 'use') && (
            <FormRow>
              <FormField label={v.kind === 'cycle' ? '最近一次扣费' : '上次使用'} error={errors.since?.message} hint={v.kind === 'cycle' ? '任选一次已知的扣费日，用来推算以后的扣费日' : '之后每次使用记一笔，截止日会自动顺延'}>
                <Controller control={form.control} name="since" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} />} />
              </FormField>
              {v.kind === 'cycle' && (
                <FormField label="扣费方式">
                  <div className="flex flex-col gap-2">
                    <ToggleGroup value={[v.payer ? 'card' : 'balance']} onValueChange={(x) => x[0] && form.setValue('payer', x[0] === 'card' ? (wallet.cards[0]?.id ?? '') : '')} spacing={0}>
                      <ToggleGroupItem value="balance">从余额扣</ToggleGroupItem>
                      <ToggleGroupItem value="card" disabled={!wallet.cards.length}>信用卡自动扣</ToggleGroupItem>
                    </ToggleGroup>
                    {v.payer && <CardSelect cards={wallet.cards} value={v.payer} onChange={(id) => form.setValue('payer', id)} />}
                  </div>
                </FormField>
              )}
            </FormRow>
          )}
          {v.kind === 'validity' && (
            <FormRow>
              <FormField
                label="有效期至"
                error={errors.until?.message}
                hint={reported ? `${formatShort(reported.date)}的记录已把有效期更新为 ${formatShort(reported.until)}，以最新记录为准` : '以运营商短信或 App 里的到期日为准'}
              >
                <Controller control={form.control} name="until" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} />} />
              </FormField>
              <FormField label="每次充值延长" htmlFor="extend" error={errors.extend?.message} hint="固定延长的天数；按金额折算的留空，充值时手动填新有效期">
                <div className="flex items-center gap-2">
                  <Input id="extend" inputMode="numeric" className="tabular" placeholder="例如 30" {...form.register('extend')} />
                  <span className="shrink-0 text-sm text-muted-foreground">天</span>
                </div>
              </FormField>
            </FormRow>
          )}
          {v.kind !== 'none' && (
            <FormField label="宽限期" htmlFor="grace" error={errors.grace?.message} hint="过了截止日还能挽回的天数，例如停机保号期或转出号码的期限">
              <div className="flex items-center gap-2 sm:w-1/2">
                <Input id="grace" inputMode="numeric" className="tabular" placeholder="例如 30" {...form.register('grace')} />
                <span className="shrink-0 text-sm text-muted-foreground">天</span>
              </div>
            </FormField>
          )}
          {!sim && (
            <FormField label="当前余额" htmlFor="balance" error={errors.balance?.message} hint="选填，记下后会按记录推算余额和扣费">
              <Controller control={form.control} name="balance" render={({ field }) => <MoneyInput id="balance" value={field.value} onChange={field.onChange} currency={v.currency} placeholder="例如 10.50" />} />
            </FormField>
          )}
        </FormSection>

        <FormSection title="绑定">
          {wallet.cards.length > 0 && (
            <FormField label="用这个号码收验证码的信用卡">
              <Controller control={form.control} name="cardIds" render={({ field }) => <CardToggles cards={wallet.cards} value={field.value} onChange={field.onChange} />} />
            </FormField>
          )}
          <FormField label="其他绑定的账户" hint="回车添加；换号前要逐个改绑">
            <Controller
              control={form.control}
              name="services"
              render={({ field }) => <TagsInput value={field.value} onChange={field.onChange} placeholder="例如 Apple ID、WhatsApp" suggestions={services} />}
            />
          </FormField>
        </FormSection>

        <FormSection title="其他">
          <FormRow>
            <FormField label="所在设备" htmlFor="device" error={errors.device?.message}>
              <Input id="device" placeholder="例如 iPhone 卡槽 2" {...form.register('device')} />
            </FormField>
            <FormField label="SIM 卡编号（ICCID）" htmlFor="iccid" error={errors.iccid?.message} hint="选填，印在实体 SIM 卡上的 18–22 位数字">
              <Input id="iccid" inputMode="numeric" className="tabular" placeholder="例如 8944100000123456789" {...form.register('iccid')} />
            </FormField>
          </FormRow>
          {sim && (
            <FormField label="停用日期" hint="号码不再保留时填写，之后不再提醒">
              <Controller control={form.control} name="closed" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable placeholder="仍在使用" max={today()} />} />
            </FormField>
          )}
          <FormField label="备注" htmlFor="note" error={errors.note?.message}>
            <Textarea id="note" rows={2} placeholder="选填，例如 PUK 码存放位置、转出方式" {...form.register('note')} />
          </FormField>
        </FormSection>
      </FormBody>
      <FormFooter pending={pending} submitLabel={sim ? '保存手机卡' : '添加手机卡'} onDelete={remove} deleteLabel="删除手机卡" deleteWarning={sim ? `将删除「${simLabel(sim)}」及它的全部充值、套餐等记录，无法恢复；已记到信用卡的消费会保留` : undefined} />
    </form>
  )
}
