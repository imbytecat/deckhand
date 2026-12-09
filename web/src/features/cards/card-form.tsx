import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ImagePlus, Images, X } from 'lucide-react'
import { z } from 'zod'
import { CardFace } from '@/components/card-face'
import { FormBody, FormField, FormFooter, FormRow, FormSection } from '@/components/form'
import { CurrencyChips, CurrencySelect, DatePicker, FeeInput, NetworkPicker, RegionPicker } from '@/components/pickers'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { blankCard, networks, removeCard, themes, upsert, type Card, type Template, type Wallet } from '@/domain/model'
import { cardFromTemplate, perksFromTemplate } from '@/domain/templates'
import { useFilePicker } from '@/hooks/use-file-picker'
import { useSave, useUploadFace, useWallet } from '@/lib/api'
import { pictureProblem } from '@/lib/image'
import { amountInput, parseFee, withPrimary } from '@/lib/money'
import { currenciesForRegion } from '@/lib/regions'
import { cn } from 'cn'
import { ArtPicker } from './art-picker'

const banks = ['招商银行', '工商银行', '建设银行', '中国银行', '农业银行', '交通银行', '中信银行', '浦发银行', '民生银行', '光大银行', '兴业银行', '平安银行', '广发银行', '华夏银行', '汇丰银行', '中银香港', '恒生银行', '渣打银行', 'American Express', 'Chase', 'Citi', 'Capital One', 'Bank of America']

const schema = z
  .object({
    bank: z.string().trim().min(1, '请填写「发卡银行」，例如 招商银行').max(180, '「发卡银行」最多 180 个字'),
    name: z.string().trim().min(1, '请填写「卡片名称」，例如 经典白金卡').max(240, '「卡片名称」最多 240 个字'),
    network: z.enum(networks),
    region: z.string().length(2),
    primary: z.string(),
    extra: z.array(z.string()),
    last4: z.string().regex(/^(\d{4})?$/, '「卡号后四位」只能填 4 位数字，例如 1234'),
    theme: z.enum(themes.map((t) => t.id) as [Card['theme'], ...Card['theme'][]]),
    image: z.string(),
    statementDay: z.number().int().min(0).max(31),
    dueMode: z.enum(['day', 'after']),
    dueDay: z.number().int().min(0).max(60),
    feeKnown: z.boolean(),
    fee: z.string(),
    anniversary: z.string(),
    feeNote: z.string().max(600, '「减免政策」最多 600 个字'),
    note: z.string().max(1200, '「备注」最多 1200 个字'),
  })
  .superRefine((v, ctx) => {
    if (parseFee(v.feeKnown, v.fee, v.primary) === undefined) ctx.addIssue({ code: 'custom', path: ['fee'], message: '「年费金额」只能填数字，例如 600；免年费填 0' })
  })
type Values = z.infer<typeof schema>

/** Currencies that existing records depend on, so they cannot be removed from the card. */
function usedCurrencies(w: Wallet, cardId: string) {
  return new Set([
    ...w.bills.filter((b) => b.cardId === cardId).map((b) => b.currency),
    ...w.expenses.filter((e) => e.cardId === cardId).map((e) => e.to),
    ...w.perks.filter((p) => p.cardIds.length === 1 && p.cardIds[0] === cardId).map((p) => p.currency),
  ])
}

export function CardForm({
  card, template, onDone, onSaved,
}: { card?: Card; template?: Template; onDone: () => void; onSaved?: (card: Card) => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const base = card ?? (template ? cardFromTemplate(template) : blankCard())
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      bank: base.bank, name: base.name, network: base.network, region: base.region,
      primary: base.currencies[0], extra: base.currencies.slice(1), last4: card?.last4 ?? '',
      theme: card?.theme ?? 'obsidian', image: card?.image ?? '',
      statementDay: card?.statementDay ?? 0, dueMode: card?.dueMode ?? 'day', dueDay: card?.dueDay ?? 0,
      feeKnown: base.fee !== null, fee: base.fee ? amountInput(base.fee, base.currencies[0]) : '',
      anniversary: card?.anniversary ?? '', feeNote: base.feeNote, note: card?.note ?? '',
    },
  })
  const v = useWatch({ control: form.control }) as Values
  const errors = form.formState.errors
  const [imageError, setImageError] = useState('')
  const [picking, setPicking] = useState(false)
  const uploadFace = useUploadFace()
  const { pick, input } = useFilePicker('image/png,image/jpeg,image/webp', async (file) => {
    const problem = pictureProblem(file)
    if (problem) return setImageError(problem)
    setImageError('')
    try {
      form.setValue('image', (await uploadFace.mutateAsync(file)).image)
    } catch (err) {
      setImageError((err as Error).message)
    }
  })

  const submit = form.handleSubmit(async (values) => {
    const currencies = withPrimary([values.primary, ...values.extra], values.primary)
    if (card) {
      const missing = [...usedCurrencies(wallet, card.id)].filter((c) => !currencies.includes(c))
      if (missing.length) {
        form.setError('extra', { message: `${missing.join('、')} 已被这张卡的账单、消费或权益使用，不能从「外币账户」中移除` })
        return
      }
    }
    const next: Card = {
      ...(card ?? blankCard()),
      bank: values.bank.trim(), name: values.name.trim(), network: values.network, region: values.region, currencies,
      last4: values.last4, theme: values.theme, image: values.image,
      statementDay: values.statementDay, dueMode: values.dueMode, dueDay: values.dueMode === 'day' ? Math.min(values.dueDay, 31) : values.dueDay,
      fee: parseFee(values.feeKnown, values.fee, values.primary) ?? null,
      anniversary: values.anniversary, feeNote: values.feeNote.trim(), note: values.note.trim(),
      product: card?.product ?? template?.key ?? '',
    }
    const saved = await save(
      (w) => ({
        ...w,
        cards: upsert(w.cards, next),
        perks: template && !card ? [...w.perks, ...perksFromTemplate(template, next).filter((p) => currencies.includes(p.currency))] : w.perks,
      }),
      card ? `已更新信用卡「${next.bank} ${next.name}」` : template?.perks.length ? `已添加信用卡「${next.bank} ${next.name}」和 ${template.perks.length} 项权益` : `已添加信用卡「${next.bank} ${next.name}」`,
    )
    if (saved) onSaved?.(next)
  })

  const remove = card ? () => save((w) => removeCard(w, card.id), `已删除信用卡「${card.bank} ${card.name}」`) : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <div className="mx-auto w-full max-w-[300px] py-1">
          <CardFace card={{ ...v, currencies: [v.primary, ...v.extra] }} />
        </div>

        <FormSection title="基本信息">
          <FormField label="卡组织">
            <Controller control={form.control} name="network" render={({ field }) => <NetworkPicker value={field.value} onChange={field.onChange} />} />
          </FormField>
          <FormRow>
            <FormField label="发卡银行" htmlFor="bank" error={errors.bank?.message}>
              <Input id="bank" list="bank-list" placeholder="例如 招商银行" {...form.register('bank')} />
              <datalist id="bank-list">
                {[...new Set([...wallet.cards.map((c) => c.bank), ...banks])].map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </FormField>
            <FormField label="卡片名称" htmlFor="name" error={errors.name?.message}>
              <Input id="name" placeholder="例如 经典白金卡" {...form.register('name')} />
            </FormField>
          </FormRow>
          <FormField label="发卡地区" hint="切换地区会自动带出当地结算币种">
            <Controller
              control={form.control}
              name="region"
              render={({ field }) => (
                <RegionPicker
                  value={field.value}
                  onChange={(code) => {
                    field.onChange(code)
                    const [primary, ...extra] = currenciesForRegion([form.getValues('primary'), ...form.getValues('extra')], code)
                    form.setValue('primary', primary)
                    form.setValue('extra', extra)
                  }}
                />
              )}
            />
          </FormField>
          <FormRow>
            <FormField label="主结算币种" hint="卡片主要入账的币种，年费按它计价">
              <Controller
                control={form.control}
                name="primary"
                render={({ field }) => (
                  <CurrencySelect
                    value={field.value}
                    onChange={(code) => {
                      field.onChange(code)
                      form.setValue('extra', withPrimary([code, ...form.getValues('extra')], code).slice(1))
                    }}
                  />
                )}
              />
            </FormField>
            <FormField label="卡号后四位" htmlFor="last4" error={errors.last4?.message}>
              <Input id="last4" inputMode="numeric" maxLength={4} placeholder="选填，例如 1234" className="tabular" {...form.register('last4')} />
            </FormField>
          </FormRow>
          <FormField label="外币账户" error={errors.extra?.message} hint="双币卡或多币种卡的其他入账币种">
            <Controller
              control={form.control}
              name="extra"
              render={({ field }) => <CurrencyChips value={field.value} onChange={field.onChange} exclude={v.primary} />}
            />
          </FormField>
        </FormSection>

        <FormSection title="卡面">
          <Controller
            control={form.control}
            name="theme"
            render={({ field }) => (
              <div className="grid grid-cols-6 gap-2 sm:grid-cols-11">
                {themes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    title={`使用「${t.name}」配色`}
                    aria-label={`使用「${t.name}」配色`}
                    aria-pressed={!v.image && field.value === t.id}
                    onClick={() => {
                      field.onChange(t.id)
                      form.setValue('image', '')
                    }}
                    className={cn(
                      'rounded-[7px] ring-offset-2 ring-offset-background transition',
                      !v.image && field.value === t.id ? 'ring-2 ring-primary' : 'hover:scale-105',
                    )}
                  >
                    <span className={cn('card-face block w-full shadow-none', 'face-' + t.id)} />
                  </button>
                ))}
              </div>
            )}
          />
          {picking && (
            <ArtPicker
              seed={`${v.bank} ${v.name}`.trim()}
              onPick={(image) => {
                form.setValue('image', image)
                setImageError('')
              }}
              onClose={() => setPicking(false)}
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!picking && (
              <Button type="button" variant="outline" size="sm" onClick={() => setPicking(true)}>
                <Images />
                {v.image ? '从卡面库换一张' : '从卡面库选'}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={pick}>
              <ImagePlus />
              {v.image ? '更换卡面图片' : '使用自己的卡面图片'}
            </Button>
            {v.image && (
              <Button type="button" variant="ghost" size="sm" onClick={() => form.setValue('image', '')}>
                <X />
                移除卡面图片
              </Button>
            )}
            {input}
          </div>
          {imageError ? (
            <p className="text-xs text-destructive">{imageError}</p>
          ) : (
            <p className="text-xs text-muted-foreground">图片保存在你自己的服务器上。换图或删卡后，图片文件仍会留在服务器里，所以请勿上传带完整卡号的实体卡照片。</p>
          )}
        </FormSection>

        <FormSection title="账单日与还款日">
          <FormRow>
            <FormField label="账单日" hint="银行每月出账的日子">
              <Controller
                control={form.control}
                name="statementDay"
                render={({ field }) => <DaySelect value={field.value} onChange={field.onChange} max={31} unit="每月" />}
              />
            </FormField>
            <FormField label="还款日" hint="每月固定日，或账单日后的第几天">
              <div className="flex gap-2">
                <Controller
                  control={form.control}
                  name="dueMode"
                  render={({ field }) => (
                    <ToggleGroup value={[field.value]} onValueChange={(x) => x[0] && field.onChange(x[0])} size="sm" spacing={0} className="shrink-0">
                      <ToggleGroupItem value="day">固定日</ToggleGroupItem>
                      <ToggleGroupItem value="after">账单日后</ToggleGroupItem>
                    </ToggleGroup>
                  )}
                />
                <Controller
                  control={form.control}
                  name="dueDay"
                  render={({ field }) => (
                    <DaySelect value={field.value} onChange={field.onChange} max={v.dueMode === 'after' ? 60 : 31} unit={v.dueMode === 'after' ? '天' : '每月'} />
                  )}
                />
              </div>
            </FormField>
          </FormRow>
        </FormSection>

        <FormSection title="年费">
          <FormRow>
            <FormField label="年费金额" htmlFor="fee" error={errors.fee?.message} hint={v.feeKnown ? '免年费卡填 0' : '年费暂不确定，稍后再补充'}>
              <FeeInput
                id="fee"
                known={v.feeKnown}
                onKnownChange={(known) => form.setValue('feeKnown', known)}
                value={v.fee}
                onChange={(fee) => form.setValue('fee', fee)}
                currency={v.primary}
                invalid={!!errors.fee}
              />
            </FormField>
            <FormField label="年费日（用卡年度起算日）" hint="通常是开卡日。每年此日提醒扣年费，按「用卡年度」计算的权益也从这天重置">
              <Controller control={form.control} name="anniversary" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable placeholder="选择年费日" />} />
            </FormField>
          </FormRow>
          <FormField label="减免政策" htmlFor="feeNote" error={errors.feeNote?.message}>
            <Input id="feeNote" placeholder="例如 每年刷满 6 笔免次年年费" {...form.register('feeNote')} />
          </FormField>
        </FormSection>

        <FormField label="备注" htmlFor="note" error={errors.note?.message}>
          <Textarea id="note" rows={2} placeholder="选填，例如办卡渠道、客户经理联系方式" {...form.register('note')} />
        </FormField>
      </FormBody>
      <FormFooter pending={pending} submitLabel={card ? '保存信用卡' : '添加信用卡'} onDelete={remove} deleteLabel="删除信用卡" deleteWarning={`将删除「${card?.bank} ${card?.name}」及其账单、消费和仅属于它的权益，无法恢复；手机卡上的绑定和自动扣费会解除，充值等记录保留`} />
    </form>
  )
}

function DaySelect({ value, onChange, max, unit }: { value: number; onChange: (n: number) => void; max: number; unit: '每月' | '天' }) {
  const label = (n: number) => (n === 0 ? '未设置' : unit === '天' ? `账单日后 ${n} 天` : `每月 ${n} 日`)
  return (
    <Select value={String(value)} onValueChange={(x) => onChange(Number(x))}>
      <SelectTrigger className="w-full min-w-0">
        <SelectValue>{(x: string) => label(Number(x))}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {Array.from({ length: max + 1 }, (_, n) => (
          <SelectItem key={n} value={String(n)}>
            {label(n)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
