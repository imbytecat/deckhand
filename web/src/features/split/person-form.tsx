import { useState } from 'react'
import { Check } from 'lucide-react'
import { FormBody, FormField, FormFooter } from '@/components/form'
import { personTone } from '@/components/person-tones'
import { Input } from '@/components/ui/input'
import { personColors, uid, upsert, type Person } from '@/domain/model'
import { removePerson } from '@/domain/split'
import { useSave, useWallet } from '@/lib/api'
import { cn } from 'cn'

const colorNames: Record<(typeof personColors)[number], string> = { rose: '玫红', amber: '琥珀', emerald: '翠绿', sky: '天蓝', violet: '紫色', slate: '灰色' }

export function PersonForm({ person, onDone }: { person?: Person; onDone: () => void }) {
  const wallet = useWallet()
  const { save, pending } = useSave(onDone)
  const used = new Set(wallet.split.people.map((p) => p.color))
  const [name, setName] = useState(person?.name ?? '')
  const [color, setColor] = useState(person?.color ?? personColors.find((c) => !used.has(c)) ?? 'slate')
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError('请填写「名字」，例如 家人')
    if (wallet.split.people.some((p) => p.name === trimmed && p.id !== person?.id)) return setError(`已有名为「${trimmed}」的成员，请换一个「名字」`)
    const next: Person = { id: person?.id ?? uid(), name: trimmed, color }
    await save((w) => ({ ...w, split: { ...w.split, people: upsert(w.split.people, next) } }), person ? `已更新成员「${trimmed}」` : `已添加成员「${trimmed}」`)
  }
  const remove = person ? () => save((w) => removePerson(w, person.id), `已删除成员「${person.name}」`) : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <FormField label="名字" htmlFor="person-name" error={error} hint="最多 20 个字，用来区分消费划给了谁">
          <Input id="person-name" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="例如 家人、小王" />
        </FormField>
        <FormField label="颜色" hint="在明细和消费列表里标识 TA">
          <div className="flex gap-2">
            {personColors.map((c) => (
              <button
                type="button"
                key={c}
                aria-label={colorNames[c]}
                title={colorNames[c]}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={cn('grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-background transition', personTone[c], color === c && 'ring-2 ring-primary')}
              >
                {color === c ? <Check className="size-4" /> : Array.from(name.trim() || '?')[0]}
              </button>
            ))}
          </div>
        </FormField>
      </FormBody>
      <FormFooter pending={pending} submitLabel={person ? '保存成员' : '添加成员'} onDelete={remove} deleteLabel="删除成员" deleteWarning={person ? `将删除「${person.name}」：划给 TA 的消费会取消分账（消费本身保留），还款记录一并删除，无法恢复` : undefined} />
    </form>
  )
}
