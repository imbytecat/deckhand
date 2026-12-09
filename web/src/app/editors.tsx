import { useCallback, useState, type ReactNode } from 'react'
import { EditorContext, type Editor } from '@/components/editor-context'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { logKindName, simLabel } from '@/domain/sims'
import { BillForm } from '@/features/cards/bill-form'
import { CardForm } from '@/features/cards/card-form'
import { FeeForm } from '@/features/cards/fee-form'
import { TemplateForm } from '@/features/cards/template-form'
import { ExpenseForm } from '@/features/expenses/expense-form'
import { PerkEditor } from '@/features/perks/perk-editor'
import { PerkSheet } from '@/features/perks/perk-sheet'
import { UseForm } from '@/features/perks/use-form'
import { LinkForm } from '@/features/split/link-form'
import { PersonForm } from '@/features/split/person-form'
import { SimLogForm } from '@/features/sims/log-form'
import { SimForm } from '@/features/sims/sim-form'
import { SettlementForm } from '@/features/split/settlement-form'

function heading(e: Editor): [string, string?] {
  switch (e.kind) {
    case 'card':
      return e.card ? ['编辑信用卡'] : e.template ? [`从模板添加：${e.template.bank} ${e.template.name}`, `将同时添加模板里的 ${e.template.perks.length} 项权益`] : ['添加信用卡']
    case 'perk':
      return e.perk ? ['编辑权益'] : ['添加权益', '可用额度按周期自动重置，达标任务根据已记录的消费自动统计']
    case 'use':
      return [e.perk.name, e.perk.type === 'quota' ? '记录一次使用' : '补记完成进度，或标记已兑现']
    case 'expense':
      return [e.expense ? '编辑消费' : '记一笔消费']
    case 'bill':
      return [e.bill ? '编辑账单' : '添加账单']
    case 'fee':
      return [`${e.card.bank} ${e.card.name}`, '记录这次年费是减免、缴纳还是积分抵扣']
    case 'template':
      return [e.template ? '编辑模板' : '新建模板', '模板保存一款卡的资料和权益，用来快速添加卡片']
    case 'person':
      return [e.person ? '编辑成员' : '添加分账成员', '划给成员的消费会计入 TA 的待还金额，用来记下 TA 还欠你多少']
    case 'settlement':
      return [e.settlement ? '编辑还款' : '记录还款', '记录收到的还款，对方的待还金额会相应减少']
    case 'link':
      return [`关联 ${e.person.name} 的账号`, '关联后，对方登录自己的账户就能看到划给 TA 的消费和还款']
    case 'sim':
      return e.sim ? ['编辑手机卡'] : ['添加手机卡', '实体卡和 eSIM 都可以；设置保号规则后，会在该充值或使用时提醒你']
    case 'simlog':
      return [simLabel(e.sim), e.log ? `编辑${logKindName[e.log.kind]}记录` : '记录充值、买套餐、使用一次，或当前余额']
  }
}

function Body({ editor, close }: { editor: Editor; close: () => void }) {
  switch (editor.kind) {
    case 'card':
      return <CardForm card={editor.card} template={editor.template} onDone={close} onSaved={editor.onSaved} />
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
      return <SimForm sim={editor.sim} onDone={close} onSaved={editor.onSaved} />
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
