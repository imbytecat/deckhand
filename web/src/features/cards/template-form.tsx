import { useState } from 'react'
import { Link2, Pencil, Plus, Trash2 } from 'lucide-react'
import { NetworkBadge } from '@/components/card-face'
import { FormBody, FormField, FormFooter, FormRow, FormSection } from '@/components/form'
import { PerkGlyph } from '@/components/perk-icon'
import { CurrencyChips, CurrencySelect, MoneyInput, RegionPicker } from '@/components/pickers'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { blankSpec, networkName, networks, type PerkSpec, type Template } from '@/domain/model'
import { ruleText } from '@/domain/perks'
import { blankTemplate } from '@/domain/templates'
import { PerkForm } from '@/features/perks/perk-form'
import { useUpdate } from '@/lib/api'
import { amountInput, parseAmount } from '@/lib/money'
import { currencyForRegion } from '@/lib/regions'

export function TemplateForm({ template, onDone }: { template?: Template; onDone: () => void }) {
  const { update, pending } = useUpdate()
  const [t, setT] = useState<Template>(template ?? blankTemplate())
  const [feeKnown, setFeeKnown] = useState(t.fee !== null)
  const [fee, setFee] = useState(t.fee ? amountInput(t.fee, t.currencies[0]) : '')
  const [editing, setEditing] = useState<{ index: number | null } | null>(null)
  const [error, setError] = useState('')
  const set = (patch: Partial<Template>) => setT((x) => ({ ...x, ...patch }))
  // Perks must stay priced in one of the template's currencies.
  const setCurrencies = (currencies: string[]) =>
    set({ currencies, perks: t.perks.map((p) => (currencies.includes(p.currency) ? p : { ...p, currency: currencies[0] })) })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!t.bank.trim() || !t.name.trim()) return setError('请填写银行和卡片名称')
    const minor = feeKnown ? parseAmount(fee || '0', t.currencies[0]) : null
    if (feeKnown && minor === null) return setError('年费格式不正确')
    const sources = t.sources.filter((s) => s.url.trim())
    if (sources.some((s) => !/^https?:\/\/\S+$/.test(s.url) || !s.label.trim())) return setError('来源需要名称和 http(s) 链接')
    const next = { ...t, bank: t.bank.trim(), name: t.name.trim(), fee: minor, sources }
    await update((w) => ({ ...w, templates: w.templates.some((x) => x.key === next.key) ? w.templates.map((x) => (x.key === next.key ? next : x)) : [...w.templates, next] }), template ? '模板已更新' : '模板已创建')
    onDone()
  }
  const remove = template
    ? async () => {
        await update((w) => ({
          ...w,
          templates: w.templates.filter((x) => x.key !== template.key),
          cards: w.cards.map((c) => (c.product === template.key ? { ...c, product: '' } : c)),
        }), '模板已删除')
        onDone()
      }
    : undefined
  const savePerk = (spec: PerkSpec) => {
    if (!editing) return
    set({ perks: editing.index === null ? [...t.perks, spec] : t.perks.map((p, i) => (i === editing.index ? spec : p)) })
    setEditing(null)
  }

  return (
    <>
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <FormSection title="卡片资料">
          <FormRow>
            <FormField label="发卡银行" htmlFor="t-bank">
              <Input id="t-bank" value={t.bank} onChange={(e) => set({ bank: e.target.value })} />
            </FormField>
            <FormField label="卡片名称" htmlFor="t-name">
              <Input id="t-name" value={t.name} onChange={(e) => set({ name: e.target.value })} />
            </FormField>
          </FormRow>
          <FormField label="俗称（选填）" htmlFor="t-alias">
            <Input id="t-alias" value={t.alias} onChange={(e) => set({ alias: e.target.value })} placeholder="例如 黑白菜" />
          </FormField>
          <FormField label="卡组织">
            <ToggleGroup value={[t.network]} onValueChange={(x) => x[0] && set({ network: x[0] as Template['network'] })} variant="outline" spacing={1.5} className="grid w-full grid-cols-4">
              {networks.map((n) => (
                <ToggleGroupItem key={n} value={n} className="h-auto flex-col gap-1.5 rounded-xl py-2.5 text-[11px] aria-pressed:bg-primary/[0.04] aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-primary aria-pressed:hover:bg-primary/[0.06]">
                  <NetworkBadge network={n} className="h-6 w-9" />
                  <span className="max-w-full truncate">{n === 'Amex' ? 'Amex' : networkName[n]}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FormField>
          <FormField label="发卡地区">
            <RegionPicker
              value={t.region}
              onChange={(region) => {
                const local = currencyForRegion(region)
                setT((x) => ({ ...x, region }))
                if (local) setCurrencies([local, ...t.currencies.slice(1).filter((c) => c !== local)])
              }}
            />
          </FormField>
          <FormRow>
            <FormField label="主结算币种">
              <CurrencySelect value={t.currencies[0]} onChange={(c) => setCurrencies([c, ...t.currencies.slice(1).filter((x) => x !== c)])} />
            </FormField>
            <FormField label="外币账户">
              <CurrencyChips value={t.currencies.slice(1)} exclude={t.currencies[0]} onChange={(extra) => setCurrencies([t.currencies[0], ...extra])} />
            </FormField>
          </FormRow>
          <FormRow>
            <FormField label="标准年费" hint={feeKnown ? undefined : '未知'}>
              <div className="flex items-center gap-2">
                {feeKnown ? <MoneyInput value={fee} onChange={setFee} currency={t.currencies[0]} /> : <Input disabled value="待核实" />}
                <Switch checked={feeKnown} onCheckedChange={setFeeKnown} aria-label="年费已知" />
              </div>
            </FormField>
            <FormField label="减免政策" htmlFor="t-note">
              <Input id="t-note" value={t.feeNote} onChange={(e) => set({ feeNote: e.target.value })} />
            </FormField>
          </FormRow>
        </FormSection>

        <FormSection
          title={`权益 · ${t.perks.length}`}
          aside={
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing({ index: null })}>
              <Plus />
              添加
            </Button>
          }
        >
          {t.perks.length ? (
            <ul className="divide-y rounded-2xl border">
              {t.perks.map((p, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2.5">
                  <PerkGlyph icon={p.icon} className="size-8" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{p.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{ruleText(p) || '保障与服务'}</div>
                  </div>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="编辑" onClick={() => setEditing({ index: i })}>
                    <Pencil />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="移除" onClick={() => set({ perks: t.perks.filter((_, j) => j !== i) })}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">用这个模板添加卡片时，这里的权益会一并创建</p>
          )}
        </FormSection>

        <FormSection
          title="资料来源"
          aside={
            <Button type="button" variant="ghost" size="sm" onClick={() => set({ sources: [...t.sources, { label: '', url: '' }] })}>
              <Link2 />
              添加链接
            </Button>
          }
        >
          {t.sources.map((s, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label="来源名称" value={s.label} placeholder="名称" className="w-32 shrink-0" onChange={(e) => set({ sources: t.sources.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <Input aria-label="链接" value={s.url} placeholder="https://" onChange={(e) => set({ sources: t.sources.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
              <Button type="button" variant="ghost" size="icon" aria-label="移除链接" onClick={() => set({ sources: t.sources.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </FormSection>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={template ? '保存模板' : '创建模板'} onDelete={remove} deleteLabel="删除模板" />
    </form>
      {/* Outside the form: React events bubble through portals, so a nested submit would also submit the template. */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent className="flex max-h-[min(92svh,880px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
            <DialogHeader className="px-6 pt-6 pb-4">
              <DialogTitle className="text-lg">{editing.index === null ? '添加模板权益' : '编辑模板权益'}</DialogTitle>
            </DialogHeader>
            <PerkForm
              template
              cards={[]}
              currencies={t.currencies}
              initial={{ ...(editing.index === null ? blankSpec('quota', t.currencies[0]) : t.perks[editing.index]), cardIds: [] }}
              onSubmit={({ cardIds: _ids, ...spec }) => savePerk(spec)}
            />
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
