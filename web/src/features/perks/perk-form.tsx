import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { FormBody, FormField, FormFooter, FormRow, FormSection } from '@/components/form'
import { PerkGlyph } from '@/components/perk-icon'
import { perkIcons } from '@/components/perk-icons'
import { CardToggles, CurrencySelect, DatePicker, MoneyInput } from '@/components/pickers'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Anchor, Cadence, Card, PerkIcon, PerkSpec, PerkType } from '@/domain/model'
import { cadenceName, periodAt, suggestIcon } from '@/domain/perks'
import { today } from '@/lib/dates'
import { amountInput, parseAmount } from '@/lib/money'
import { cn } from '@/lib/utils'

const kinds: { type: PerkType; title: string; text: string }[] = [
  { type: 'quota', title: '可用额度', text: '用一次少一次，如贵宾厅 6 次/年、打车 $10/月' },
  { type: 'goal', title: '达标任务', text: '刷够笔数或金额，如年费刷免、首刷礼' },
  { type: 'info', title: '保障与服务', text: '无需计数，如道路救援、航延险条款' },
]
const units = ['次', '笔', '晚', '张', '份']
const cadences: Cadence[] = ['none', 'month', 'quarter', 'half', 'year']
const nat = (s: string) => (/^\d{1,9}$/.test(s.trim()) ? Number(s) : null)

const schema = z
  .object({
    type: z.enum(['quota', 'goal', 'info']),
    name: z.string().trim().min(1, '请填写名称').max(80),
    icon: z.string(),
    cardIds: z.array(z.string()),
    measure: z.enum(['count', 'amount']),
    count: z.string(),
    unit: z.string().trim().max(8),
    amount: z.string(),
    currency: z.string(),
    logic: z.enum(['any', 'all']),
    cadence: z.enum(['none', 'month', 'quarter', 'half', 'year']),
    anchor: z.enum(['calendar', 'card']),
    capOn: z.boolean(),
    capCount: z.string(),
    capCadence: z.enum(['none', 'month', 'quarter', 'half', 'year']),
    auto: z.boolean(),
    waivesFee: z.boolean(),
    minSpend: z.string(),
    value: z.string(),
    start: z.string(),
    end: z.string(),
    notes: z.string().max(4000),
    source: z.union([z.literal(''), z.url({ protocol: /^https?$/, message: '请输入 http(s) 链接' })]),
    template: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (!v.template && !v.cardIds.length) issue('cardIds', '至少选择一张卡')
    if (!v.template && !v.start) issue('start', '请选择生效日期')
    if (v.end && v.start && v.end < v.start) issue('end', '截止日期早于生效日期')
    if (v.type === 'quota') {
      if (v.measure === 'count' && !nat(v.count)) issue('count', '请输入次数')
      if (v.measure === 'amount' && !parseAmount(v.amount, v.currency)) issue('amount', '请输入额度')
      if (v.measure === 'count' && !v.unit) issue('unit', '请填写单位')
      if (v.capOn && !(v.measure === 'count' ? nat(v.capCount) : parseAmount(v.capCount, v.currency))) issue('capCount', '请输入上限')
    }
    if (v.type === 'goal') {
      const c = v.count.trim() ? nat(v.count) : 0
      const a = v.amount.trim() ? parseAmount(v.amount, v.currency) : 0
      if (c === null) issue('count', '请输入整数')
      if (a === null) issue('amount', '金额格式不正确')
      if (!c && !a) issue('count', '笔数和金额至少填一项')
      if (v.minSpend.trim() && parseAmount(v.minSpend, v.currency) === null) issue('minSpend', '金额格式不正确')
    }
    if (v.value.trim() && parseAmount(v.value, v.currency) === null) issue('value', '金额格式不正确')
  })
type Values = z.infer<typeof schema>

/** Default start: the first day of the current period, so this period's spending already counts. */
function periodStart(cadence: Cadence, anchor: Anchor, cards: Card[]) {
  if (cadence === 'none') return today()
  const anniversary = anchor === 'card' ? cards.find((c) => c.anniversary)?.anniversary : undefined
  return periodAt(anniversary ?? '2000-01-01', cadence, today())?.start ?? today()
}

export type PerkDraft = PerkSpec & { cardIds: string[] }

export function PerkForm({
  initial, cards, currencies, template = false, pending, onSubmit, onDelete,
}: {
  initial: PerkDraft
  /** Cards that can share this perk; empty for template perks. */
  cards: Card[]
  /** Template currencies; perks on cards use the selected cards' currencies. */
  currencies?: string[]
  template?: boolean
  pending?: boolean
  onSubmit: (draft: PerkDraft) => void | Promise<void>
  onDelete?: () => void
}) {
  const fresh = !initial.name
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: initial.type, name: initial.name, icon: initial.icon, cardIds: initial.cardIds,
      measure: initial.type === 'quota' && initial.amount > 0 ? 'amount' : 'count',
      count: initial.count ? String(initial.count) : '', unit: initial.unit,
      amount: amountInput(initial.amount, initial.currency), currency: initial.currency, logic: initial.logic,
      cadence: initial.cadence, anchor: initial.anchor,
      capOn: !!(initial.cap.count || initial.cap.amount),
      capCount: initial.cap.count ? String(initial.cap.count) : initial.cap.amount ? amountInput(initial.cap.amount, initial.currency) : '',
      capCadence: initial.cap.cadence === 'none' && !initial.cap.count && !initial.cap.amount ? 'year' : initial.cap.cadence,
      auto: initial.auto, waivesFee: initial.waivesFee, minSpend: amountInput(initial.minSpend, initial.currency), value: amountInput(initial.value, initial.currency),
      start: initial.start || (template ? '' : periodStart(initial.cadence, initial.anchor, cards.filter((c) => initial.cardIds.includes(c.id)))),
      end: initial.end, notes: initial.notes, source: initial.source, template,
    },
  })
  const v = useWatch({ control: form.control }) as Values
  const errors = form.formState.errors
  const [iconTouched, setIconTouched] = useState(!fresh)
  const [startTouched, setStartTouched] = useState(!fresh)
  const [waiveTouched, setWaiveTouched] = useState(!fresh)
  const chosen = cards.filter((c) => v.cardIds.includes(c.id))
  const allowed = currencies ?? [...new Set((chosen.length ? chosen : cards).flatMap((c) => c.currencies))]
  const byCount = v.measure === 'count'

  const resetStart = (cadence: Cadence, anchor: Anchor, ids = v.cardIds) => {
    if (!template && !startTouched) form.setValue('start', periodStart(cadence, anchor, cards.filter((c) => ids.includes(c.id))))
  }

  const submit = form.handleSubmit((x) => {
    const money = (s: string) => (s.trim() ? (parseAmount(s, x.currency) ?? 0) : 0)
    const quota = x.type === 'quota', goal = x.type === 'goal'
    const count = quota ? (byCount ? (nat(x.count) ?? 0) : 0) : goal ? (nat(x.count) ?? 0) : 0
    const amount = quota ? (byCount ? 0 : money(x.amount)) : goal ? money(x.amount) : 0
    const capValue = quota && x.capOn ? (byCount ? (nat(x.capCount) ?? 0) : money(x.capCount)) : 0
    return onSubmit({
      type: x.type, name: x.name.trim(), icon: x.icon as PerkIcon, cardIds: template ? [] : x.cardIds,
      count, unit: x.unit || '次', amount, currency: allowed.includes(x.currency) ? x.currency : allowed[0],
      logic: x.logic,
      cadence: x.type === 'info' ? 'none' : x.cadence,
      anchor: x.type === 'info' || x.cadence === 'none' || x.cadence === 'month' ? 'calendar' : x.anchor,
      cap: { count: byCount ? capValue : 0, amount: byCount ? 0 : capValue, cadence: capValue ? x.capCadence : 'none' },
      auto: goal && x.auto, waivesFee: goal && x.waivesFee && (template || x.cardIds.length === 1), minSpend: goal && x.auto ? money(x.minSpend) : 0,
      value: quota && byCount ? money(x.value) : 0,
      notes: x.notes.trim(), source: x.source, start: x.start, end: x.end,
    })
  })

  const currencyField = (
    <Controller
      control={form.control}
      name="currency"
      render={({ field }) =>
        allowed.length <= 4 ? (
          <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} variant="outline" size="sm" spacing={0}>
            {allowed.map((c) => (
              <ToggleGroupItem key={c} value={c} className="px-2.5">
                {c}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <CurrencySelect compact value={field.value} onChange={field.onChange} options={allowed} className="w-28" />
        )
      }
    />
  )

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <div role="radiogroup" aria-label="权益类型" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {kinds.map((k) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={field.value === k.type}
                  key={k.type}
                  onClick={() => {
                    field.onChange(k.type)
                    if (k.type === 'goal') {
                      if (!waiveTouched) form.setValue('waivesFee', suggestIcon(v.name) === 'fee')
                      form.setValue('auto', true)
                      if (!v.unit || v.unit === '次') form.setValue('unit', '笔')
                    }
                  }}
                  className={cn(
                    'rounded-2xl border p-3 text-left transition-colors',
                    field.value === k.type ? 'border-primary bg-primary/[0.03] ring-1 ring-primary' : 'hover:bg-muted/60',
                  )}
                >
                  <div className="text-sm font-medium">{k.title}</div>
                  <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{k.text}</div>
                </button>
              ))}
            </div>
          )}
        />

        <FormField label="名称" htmlFor="perk-name" error={errors.name?.message}>
          <div className="flex gap-2">
            <Popover>
              <PopoverTrigger render={<button type="button" aria-label="选择图标" className="rounded-xl ring-offset-2 focus-visible:ring-2 focus-visible:ring-ring" />}>
                <PerkGlyph icon={v.icon as PerkIcon} />
              </PopoverTrigger>
              <PopoverContent className="w-auto p-2" align="start">
                <div className="grid grid-cols-7 gap-1">
                  {(Object.keys(perkIcons) as PerkIcon[]).map((icon) => (
                    <button
                      type="button"
                      key={icon}
                      title={perkIcons[icon].name}
                      onClick={() => {
                        form.setValue('icon', icon)
                        setIconTouched(true)
                      }}
                      className={cn('rounded-xl p-0.5', v.icon === icon && 'ring-2 ring-primary')}
                    >
                      <PerkGlyph icon={icon} />
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            <Input
              id="perk-name"
              placeholder={v.type === 'goal' ? '例如 年费刷免' : v.type === 'quota' ? '例如 机场贵宾厅' : '例如 道路救援'}
              {...form.register('name', {
                onChange: (e) => {
                  if (!iconTouched) form.setValue('icon', suggestIcon(e.target.value))
                  if (!waiveTouched) form.setValue('waivesFee', suggestIcon(e.target.value) === 'fee')
                },
              })}
            />
          </div>
        </FormField>

        {!template && (
          <FormField label="适用卡片" error={errors.cardIds?.message} hint={v.cardIds.length > 1 ? '多张卡共享同一份额度或进度' : undefined}>
            <Controller
              control={form.control}
              name="cardIds"
              render={({ field }) => (
                <CardToggles
                  cards={cards}
                  value={field.value}
                  onChange={(ids) => {
                    field.onChange(ids)
                    const next = [...new Set(cards.filter((c) => ids.includes(c.id)).flatMap((c) => c.currencies))]
                    if (next.length && !next.includes(form.getValues('currency'))) form.setValue('currency', next[0])
                    resetStart(v.cadence, v.anchor, ids)
                  }}
                />
              )}
            />
          </FormField>
        )}

        {v.type === 'quota' && (
          <FormSection title="额度">
            <Controller
              control={form.control}
              name="measure"
              render={({ field }) => (
                <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} variant="outline" size="sm" spacing={0}>
                  <ToggleGroupItem value="count">按次数</ToggleGroupItem>
                  <ToggleGroupItem value="amount">按金额</ToggleGroupItem>
                </ToggleGroup>
              )}
            />
            {byCount ? (
              <FormRow>
                <FormField label="每期可用" htmlFor="count" error={errors.count?.message}>
                  <Input id="count" inputMode="numeric" className="tabular" placeholder="6" {...form.register('count')} />
                </FormField>
                <FormField label="单位" error={errors.unit?.message}>
                  <div className="flex gap-1.5">
                    <Controller
                      control={form.control}
                      name="unit"
                      render={({ field }) => (
                        <>
                          <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} variant="outline" size="sm" spacing={0}>
                            {units.map((u) => (
                              <ToggleGroupItem key={u} value={u} className="px-2.5">
                                {u}
                              </ToggleGroupItem>
                            ))}
                          </ToggleGroup>
                          <Input aria-label="自定义单位" value={units.includes(field.value) ? '' : field.value} onChange={(e) => field.onChange(e.target.value)} placeholder="其他" className="h-7 w-16" />
                        </>
                      )}
                    />
                  </div>
                </FormField>
              </FormRow>
            ) : (
              <FormRow>
                <FormField label="每期额度" htmlFor="amount" error={errors.amount?.message}>
                  <Controller control={form.control} name="amount" render={({ field }) => <MoneyInput id="amount" value={field.value} onChange={field.onChange} currency={v.currency} invalid={!!errors.amount} />} />
                </FormField>
                <FormField label="币种">{currencyField}</FormField>
              </FormRow>
            )}
            {byCount && (
              <FormRow>
                <FormField label="每次约值" htmlFor="value" error={errors.value?.message} hint="选填，用于估算这张卡的权益价值">
                  <Controller control={form.control} name="value" render={({ field }) => <MoneyInput id="value" value={field.value} onChange={field.onChange} currency={v.currency} placeholder="例如 200" />} />
                </FormField>
                <FormField label="计价币种">{currencyField}</FormField>
              </FormRow>
            )}
            <div className="space-y-3 rounded-2xl bg-muted/50 p-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  另有总上限
                  <span className="block text-xs text-muted-foreground">例如每月 2 次，但每年最多 6 次</span>
                </span>
                <Controller control={form.control} name="capOn" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
              </label>
              {v.capOn && (
                <FormRow>
                  <FormField label="上限" htmlFor="cap" error={errors.capCount?.message}>
                    <Input id="cap" inputMode="decimal" className="tabular" placeholder={byCount ? '6' : '1000'} {...form.register('capCount')} />
                  </FormField>
                  <FormField label="上限周期">
                    <Controller
                      control={form.control}
                      name="capCadence"
                      render={({ field }) => (
                        <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} variant="outline" size="sm" spacing={0}>
                          <ToggleGroupItem value="year">每年</ToggleGroupItem>
                          <ToggleGroupItem value="half">半年</ToggleGroupItem>
                          <ToggleGroupItem value="none">累计</ToggleGroupItem>
                        </ToggleGroup>
                      )}
                    />
                  </FormField>
                </FormRow>
              )}
            </div>
          </FormSection>
        )}

        {v.type === 'goal' && (
          <FormSection title="达标条件">
            <FormRow>
              <FormField label="消费笔数" htmlFor="goal-count" error={errors.count?.message}>
                <Input id="goal-count" inputMode="numeric" className="tabular" placeholder="例如 6（选填）" {...form.register('count')} />
              </FormField>
              <FormField label="消费金额" htmlFor="goal-amount" error={errors.amount?.message}>
                <div className="flex gap-2">
                  <Controller control={form.control} name="amount" render={({ field }) => <MoneyInput id="goal-amount" value={field.value} onChange={field.onChange} currency={v.currency} placeholder="选填" />} />
                  {allowed.length > 1 && currencyField}
                </div>
              </FormField>
            </FormRow>
            {!!v.count.trim() && !!v.amount.trim() && (
              <Controller
                control={form.control}
                name="logic"
                render={({ field }) => (
                  <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} variant="outline" size="sm" spacing={0}>
                    <ToggleGroupItem value="any">达到任一即可</ToggleGroupItem>
                    <ToggleGroupItem value="all">两项都要达到</ToggleGroupItem>
                  </ToggleGroup>
                )}
              />
            )}
            <div className="space-y-3 rounded-2xl bg-muted/50 p-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  按消费记录自动统计
                  <span className="block text-xs text-muted-foreground">关联卡片的消费自动计入，个别交易可在详情里排除</span>
                </span>
                <Controller control={form.control} name="auto" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
              </label>
              {v.auto && (
                <FormField label="单笔至少" htmlFor="min" error={errors.minSpend?.message} hint="低于此金额的交易不计入，留空表示不限">
                  <Controller control={form.control} name="minSpend" render={({ field }) => <MoneyInput id="min" value={field.value} onChange={field.onChange} currency={v.currency} placeholder="不限" />} />
                </FormField>
              )}
            </div>
            {(template || v.cardIds.length === 1) && (
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-muted/50 p-3 text-sm">
                <span>
                  达成后免除年费
                  <span className="block text-xs text-muted-foreground">标记兑现时，会同时把这张卡对应的年费记为“已减免”，年费页也会显示进度</span>
                </span>
                <Controller
                  control={form.control}
                  name="waivesFee"
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onCheckedChange={(on) => {
                        field.onChange(on)
                        setWaiveTouched(true)
                      }}
                    />
                  )}
                />
              </label>
            )}
          </FormSection>
        )}

        <FormSection title={v.type === 'info' ? '有效期' : '周期'}>
          {v.type !== 'info' && (
          <Controller
            control={form.control}
            name="cadence"
            render={({ field }) => (
              <ToggleGroup
                value={[field.value]}
                onValueChange={(x) => {
                  if (!x[0]) return
                  field.onChange(x[0])
                  resetStart(x[0] as Cadence, v.anchor)
                }}
                variant="outline"
                size="sm"
                spacing={0}
                className="flex-wrap"
              >
                {cadences.map((c) => (
                  <ToggleGroupItem key={c} value={c}>
                    {c === 'none' ? '一次性' : cadenceName[c]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
          />
          )}
          {(v.cadence === 'quarter' || v.cadence === 'half' || v.cadence === 'year') && v.type !== 'info' && (
            <Controller
              control={form.control}
              name="anchor"
              render={({ field }) => (
                <div className="space-y-1.5">
                  <ToggleGroup
                    value={[field.value]}
                    onValueChange={(x) => {
                      if (!x[0]) return
                      field.onChange(x[0])
                      resetStart(v.cadence, x[0] as Anchor)
                    }}
                    variant="outline"
                    size="sm"
                    spacing={0}
                  >
                    <ToggleGroupItem value="calendar">自然{v.cadence === 'year' ? '年' : v.cadence === 'half' ? '半年' : '季度'}</ToggleGroupItem>
                    <ToggleGroupItem value="card">用卡年度</ToggleGroupItem>
                  </ToggleGroup>
                  <p className="text-xs text-muted-foreground">
                    {field.value === 'card'
                      ? chosen.some((c) => c.anniversary)
                        ? '从卡片的“年费日 / 用卡年度起算”开始计算，每年同日重置。'
                        : '所选卡片还没设置年费日，暂按生效日期起算；在卡片里设置后会自动对齐。'
                      : '按自然日历重置，例如每年 1 月 1 日。'}
                  </p>
                </div>
              )}
            />
          )}
          <FormRow>
            <FormField label={template ? '活动开始（选填）' : '生效日期'} error={errors.start?.message} hint={template ? undefined : '当期从这天开始计算'}>
              <Controller
                control={form.control}
                name="start"
                render={({ field }) => (
                  <DatePicker
                    value={field.value}
                    clearable={template}
                    onChange={(d) => {
                      field.onChange(d)
                      setStartTouched(true)
                    }}
                  />
                )}
              />
            </FormField>
            <FormField label="截止日期（选填）" error={errors.end?.message} hint="活动或权益到期日，长期有效可留空">
              <Controller control={form.control} name="end" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable placeholder="长期有效" />} />
            </FormField>
          </FormRow>
        </FormSection>

        <FormSection title="说明">
          <FormField label="条款与使用方式" htmlFor="notes">
            <Textarea id="notes" rows={4} placeholder="资格、排除项、领取或理赔步骤…" {...form.register('notes')} />
          </FormField>
          <FormField label="来源链接" htmlFor="source" error={errors.source?.message}>
            <Input id="source" type="url" placeholder="https://" {...form.register('source')} />
          </FormField>
        </FormSection>
      </FormBody>
      <FormFooter pending={pending} submitLabel={fresh ? '添加' : '保存'} onDelete={onDelete} deleteWarning={template ? undefined : '使用记录将一并删除'} />
    </form>
  )
}
