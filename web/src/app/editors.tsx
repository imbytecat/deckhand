import { useCallback, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { EditorContext, type Editor } from '@/components/editor-context'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { blankSpec, perkFromSpec, upsert, type Perk, type PerkType } from '@/domain/model'
import { logKindName, simLabel } from '@/domain/sims'
import { BillForm } from '@/features/cards/bill-form'
import { CardForm } from '@/features/cards/card-form'
import { FeeForm } from '@/features/cards/fee-form'
import { TemplateForm } from '@/features/cards/template-form'
import { ExpenseForm } from '@/features/expenses/expense-form'
import { PerkForm, type PerkDraft } from '@/features/perks/perk-form'
import { PerkSheet } from '@/features/perks/perk-sheet'
import { UseForm } from '@/features/perks/use-form'
import { LinkForm } from '@/features/split/link-form'
import { PersonForm } from '@/features/split/person-form'
import { SimLogForm } from '@/features/sims/log-form'
import { SimForm } from '@/features/sims/sim-form'
import { SettlementForm } from '@/features/split/settlement-form'
import { useUpdate, useWallet } from '@/lib/api'

function heading(e: Editor): [string, string?] {
  switch (e.kind) {
    case 'card':
      return e.card ? ['编辑信用卡'] : e.template ? [`从模板添加：${e.template.bank} ${e.template.name}`, `将同时添加 ${e.template.perks.length} 项权益`] : ['添加信用卡']
    case 'perk':
      return e.perk ? ['编辑权益'] : ['添加权益', '额度会按周期自动重置，任务会根据消费自动统计']
    case 'use':
      return [e.perk.name, e.perk.type === 'quota' ? '记录一次使用' : '补记进度或标记兑现']
    case 'expense':
      return [e.expense ? '编辑消费' : '记一笔消费']
    case 'bill':
      return [e.bill ? '编辑账单' : '添加账单']
    case 'fee':
      return [`${e.card.bank} ${e.card.name}`, '记录本次年费的处理结果']
    case 'template':
      return [e.template ? '编辑模板' : '新建模板', '模板保存一款卡的资料和权益，用来快速添加卡片']
    case 'person':
      return [e.person ? '编辑成员' : '添加分账成员', '划给成员的消费会计入 TA 的待还金额']
    case 'settlement':
      return [e.settlement ? '编辑还款' : '记录还款', '收到还款后，对方的待还金额会相应减少']
    case 'link':
      return [`关联 ${e.person.name} 的账号`, '让对方在自己的账号里看到 TA 的那部分账']
    case 'sim':
      return e.sim ? ['编辑手机卡'] : ['添加手机卡', '实体卡和 eSIM 都可以，选一个保号规则就会按时提醒']
    case 'simlog':
      return [simLabel(e.sim), e.log ? `编辑${logKindName[e.log.kind]}记录` : '充值、买套餐、使用一次，或记下当前余额']
  }
}

function PerkEditor({ perk, cardId, type, onDone }: { perk?: Perk; cardId?: string; type?: PerkType; onDone: () => void }) {
  const wallet = useWallet()
  const { update, pending } = useUpdate()
  const card = wallet.cards.find((c) => c.id === cardId) ?? wallet.cards[0]
  const initial: PerkDraft = perk ?? { ...blankSpec(type ?? 'quota', card.currencies[0]), cardIds: [card.id] }
  async function submit(d: PerkDraft) {
    if (perk) {
      const outside = perk.logs.filter((l) => l.date < d.start || (d.end && l.date > d.end)).length
      if (outside) {
        toast.error(`有 ${outside} 条使用记录不在新的有效期内，请调整日期`)
        return
      }
    }
    const next: Perk = perk ? { ...perk, ...d } : perkFromSpec(d, d.cardIds, d.start)
    await update((w) => ({ ...w, perks: upsert(w.perks, next) }), perk ? '权益已更新' : '已添加权益')
    onDone()
  }
  const remove = perk
    ? async () => {
        await update((w) => ({ ...w, perks: w.perks.filter((p) => p.id !== perk.id) }), '权益已删除')
        onDone()
      }
    : undefined
  return <PerkForm initial={initial} cards={wallet.cards} pending={pending} onSubmit={submit} onDelete={remove} />
}

function Body({ editor, close }: { editor: Editor; close: () => void }) {
  switch (editor.kind) {
    case 'card':
      return <CardForm card={editor.card} template={editor.template} onDone={(c) => { close(); if (c) editor.onSaved?.(c) }} />
    case 'perk':
      return <PerkEditor perk={editor.perk} cardId={editor.cardId} type={editor.type} onDone={close} />
    case 'use':
      return <UseForm perk={editor.perk} onDone={close} />
    case 'expense':
      return <ExpenseForm expense={editor.expense} cardId={editor.cardId} onDone={close} />
    case 'bill':
      return <BillForm bill={editor.bill} cardId={editor.cardId} statement={editor.statement} onDone={close} />
    case 'fee':
      return <FeeForm card={editor.card} date={editor.date} onDone={close} />
    case 'template':
      return <TemplateForm template={editor.template} onDone={close} />
    case 'person':
      return <PersonForm person={editor.person} onDone={close} />
    case 'settlement':
      return <SettlementForm settlement={editor.settlement} personId={editor.personId} onDone={close} />
    case 'link':
      return <LinkForm person={editor.person} onDone={close} />
    case 'sim':
      return <SimForm sim={editor.sim} onDone={(s) => { close(); if (s) editor.onSaved?.(s) }} />
    case 'simlog':
      return <SimLogForm sim={editor.sim} log={editor.log} kind={editor.logKind} onDone={close} />
  }
}

export function EditorProvider({ children }: { children: ReactNode }) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const [open, setOpen] = useState(false)
  const [perkId, setPerkId] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const show = useCallback((e: Editor) => {
    setEditor(e)
    setOpen(true)
  }, [])
  const showPerk = useCallback((id: string) => {
    setPerkId(id)
    setSheetOpen(true)
  }, [])
  const [title, description] = editor ? heading(editor) : ['']
  const wide = editor?.kind === 'card' || editor?.kind === 'perk' || editor?.kind === 'template' || editor?.kind === 'sim'
  return (
    <EditorContext value={{ open: show, showPerk }}>
      {children}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen} onOpenChangeComplete={(o) => !o && setPerkId(null)}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-md">{perkId && <PerkSheet perkId={perkId} onClose={() => setSheetOpen(false)} />}</SheetContent>
      </Sheet>
      <Dialog open={open} onOpenChange={setOpen} onOpenChangeComplete={(o) => !o && setEditor(null)}>
        {editor && (
          <DialogContent className={`flex max-h-[min(92svh,880px)] flex-col gap-0 overflow-hidden p-0 ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}`}>
            <DialogHeader className="px-6 pt-6 pb-4">
              <DialogTitle className="pr-8 text-lg">{title}</DialogTitle>
              {description && <DialogDescription>{description}</DialogDescription>}
            </DialogHeader>
            <Body editor={editor} close={() => setOpen(false)} />
          </DialogContent>
        )}
      </Dialog>
    </EditorContext>
  )
}
