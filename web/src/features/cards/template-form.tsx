import { useState } from 'react'
import { Link2, Pencil, Plus, Trash2 } from 'lucide-react'
import { FormBody, FormField, FormFooter, FormRow, FormSection } from '@/components/form'
import { PerkGlyph } from '@/components/perk-icon'
import { CurrencyChips, CurrencySelect, FeeInput, NetworkPicker, RegionPicker } from '@/components/pickers'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { blankSpec, type PerkSpec, type Template } from '@/domain/model'
import { ruleText } from '@/domain/perks'
import { blankTemplate, upsertTemplate } from '@/domain/templates'
import { PerkForm } from '@/features/perks/perk-form'
import { useSave } from '@/lib/api'
import { amountInput, parseFee, withPrimary } from '@/lib/money'
import { currenciesForRegion } from '@/lib/regions'

export function TemplateForm({ template, onDone }: { template?: Template; onDone: () => void }) {
  const { save, pending } = useSave(onDone)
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
    if (!t.bank.trim() || !t.name.trim()) return setError('请填写「发卡银行」和「卡片名称」')
    const minor = parseFee(feeKnown, fee, t.currencies[0])
    if (minor === undefined) return setError('「标准年费」只能填数字，例如 600；免年费填 0')
    const sources = t.sources.filter((s) => s.url.trim())
    if (sources.some((s) => !/^https?:\/\/\S+$/.test(s.url) || !s.label.trim())) return setError('「资料来源」的每一条都要填来源名称，以及以 http:// 或 https:// 开头的链接，例如 https://example.com/card')
    const next = { ...t, bank: t.bank.trim(), name: t.name.trim(), fee: minor, sources }
    await save((w) => ({ ...w, templates: upsertTemplate(w.templates, next) }), template ? `已更新模板「${next.bank} ${next.name}」` : `已创建模板「${next.bank} ${next.name}」`)
  }
  const remove = template
    ? () =>
        save(
          (w) => ({
            ...w,
            templates: w.templates.filter((x) => x.key !== template.key),
            cards: w.cards.map((c) => (c.product === template.key ? { ...c, product: '' } : c)),
          }),
          `已删除模板「${template.bank} ${template.name}」`,
        )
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
              <Input id="t-bank" maxLength={180} placeholder="例如 招商银行" value={t.bank} onChange={(e) => set({ bank: e.target.value })} />
            </FormField>
            <FormField label="卡片名称" htmlFor="t-name">
              <Input id="t-name" maxLength={240} placeholder="例如 经典白金卡" value={t.name} onChange={(e) => set({ name: e.target.value })} />
            </FormField>
          </FormRow>
          <FormField label="俗称（选填）" htmlFor="t-alias">
            <Input id="t-alias" maxLength={360} value={t.alias} onChange={(e) => set({ alias: e.target.value })} placeholder="选填，例如 黑白菜" />
          </FormField>
          <FormField label="卡组织">
            <NetworkPicker value={t.network} onChange={(network) => set({ network })} />
          </FormField>
          <FormField label="发卡地区">
            <RegionPicker
              value={t.region}
              onChange={(region) => {
                set({ region })
                setCurrencies(currenciesForRegion(t.currencies, region))
              }}
            />
          </FormField>
          <FormRow>
            <FormField label="主结算币种">
              <CurrencySelect value={t.currencies[0]} onChange={(c) => setCurrencies(withPrimary(t.currencies, c))} />
            </FormField>
            <FormField label="外币账户">
              <CurrencyChips value={t.currencies.slice(1)} exclude={t.currencies[0]} onChange={(extra) => setCurrencies([t.currencies[0], ...extra])} />
            </FormField>
          </FormRow>
          <FormRow>
            <FormField label="标准年费" hint={feeKnown ? '免年费卡填 0' : '年费暂不确定，稍后再补充'}>
              <FeeInput known={feeKnown} onKnownChange={setFeeKnown} value={fee} onChange={setFee} currency={t.currencies[0]} />
            </FormField>
            <FormField label="减免政策" htmlFor="t-note">
              <Input id="t-note" maxLength={600} placeholder="例如 每年刷满 6 笔免次年年费" value={t.feeNote} onChange={(e) => set({ feeNote: e.target.value })} />
            </FormField>
          </FormRow>
        </FormSection>

        <FormSection
          title={`权益 · ${t.perks.length} 项`}
          aside={
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing({ index: null })}>
              <Plus />
              添加权益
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
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="编辑这项权益" onClick={() => setEditing({ index: i })}>
                    <Pencil />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="从模板移除这项权益" onClick={() => set({ perks: t.perks.filter((_, j) => j !== i) })}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">还没有权益。点「添加权益」后，用这个模板添加信用卡时会一并创建</p>
          )}
        </FormSection>

        <FormSection
          title="资料来源（选填，记录规则出处）"
          aside={
            <Button type="button" variant="ghost" size="sm" onClick={() => set({ sources: [...t.sources, { label: '', url: '' }] })}>
              <Link2 />
              添加资料来源
            </Button>
          }
        >
          {t.sources.map((s, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label={`第 ${i + 1} 条来源的名称`} maxLength={400} value={s.label} placeholder="例如 招行官网" className="w-32 shrink-0" onChange={(e) => set({ sources: t.sources.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <Input aria-label={`第 ${i + 1} 条来源的链接`} maxLength={1200} value={s.url} placeholder="https://example.com/card" onChange={(e) => set({ sources: t.sources.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
              <Button type="button" variant="ghost" size="icon" aria-label="删除这条来源" onClick={() => set({ sources: t.sources.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </FormSection>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </FormBody>
      <FormFooter pending={pending} submitLabel={template ? '保存模板' : '创建模板'} onDelete={remove} deleteLabel="删除模板" deleteWarning="用它添加过的卡片不受影响，只是不再关联这个模板；无法恢复" />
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
