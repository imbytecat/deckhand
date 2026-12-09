import { toast } from 'sonner'
import { blankSpec, perkFromSpec, upsert, type Perk, type PerkType } from '@/domain/model'
import { logsOutside } from '@/domain/perks'
import { useSave, useWallet } from '@/lib/api'
import { PerkForm, type PerkDraft } from './perk-form'

/** Adds a perk or edits one, keeping its use records inside the validity period. */
export function PerkEditor({ perk, cardId, type, onDone }: { perk?: Perk; cardId?: string; type?: PerkType; onDone: () => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const card = wallet.cards.find((c) => c.id === cardId) ?? wallet.cards[0]
  const initial: PerkDraft = perk ?? { ...blankSpec(type ?? 'quota', card.currencies[0]), cardIds: [card.id] }
  async function submit(d: PerkDraft) {
    const outside = perk ? logsOutside(perk, d.start, d.end) : 0
    if (outside) return void toast.error(`有 ${outside} 条使用记录不在新的「生效日期」和「截止日期」之间，请调整这两个日期`)
    const next: Perk = perk ? { ...perk, ...d } : perkFromSpec(d, d.cardIds, d.start)
    await save((w) => ({ ...w, perks: upsert(w.perks, next) }), perk ? `已更新权益「${d.name}」` : `已添加权益「${d.name}」`)
  }
  const remove = perk ? () => save((w) => ({ ...w, perks: w.perks.filter((p) => p.id !== perk.id) }), `已删除权益「${perk.name}」`) : undefined
  return <PerkForm initial={initial} cards={wallet.cards} pending={pending} onSubmit={submit} onDelete={remove} />
}
