import { useState } from 'react'
import { Check } from 'lucide-react'
import { FormBody, FormField, FormFooter } from '@/components/form'
import { personTone } from '@/components/person-tones'
import { Input } from '@/components/ui/input'
import { personColors, uid, type Person } from '@/domain/model'
import { removePerson } from '@/domain/split'
import { useUpdate, useWallet } from '@/lib/api'
import { cn } from '@/lib/utils'

export function PersonForm({ person, onDone }: { person?: Person; onDone: () => void }) {
  const wallet = useWallet()
  const { update, pending } = useUpdate()
  const used = new Set(wallet.split.people.map((p) => p.color))
  const [name, setName] = useState(person?.name ?? '')
  const [color, setColor] = useState(person?.color ?? personColors.find((c) => !used.has(c)) ?? 'slate')
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError('请填写名字')
    if (wallet.split.people.some((p) => p.name === trimmed && p.id !== person?.id)) return setError('已经有同名成员')
    const next: Person = { id: person?.id ?? uid(), name: trimmed, color }
    await update(
      (w) => ({
        ...w,
        split: { ...w.split, people: person ? w.split.people.map((p) => (p.id === person.id ? next : p)) : [...w.split.people, next] },
      }),
      person ? '已更新成员' : `已添加成员：${trimmed}`,
    )
    onDone()
  }
  const remove = person
    ? async () => {
        await update((w) => removePerson(w, person.id), '成员已删除')
        onDone()
      }
    : undefined

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <FormBody>
        <FormField label="名字" htmlFor="person-name" error={error} hint="比如“家人”或对方的名字。用 API 推送消费时也可以按名字指定">
          <Input id="person-name" autoFocus maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="颜色">
          <div className="flex gap-2">
            {personColors.map((c) => (
              <button
                type="button"
                key={c}
                aria-label={c}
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
      <FormFooter pending={pending} submitLabel={person ? '保存' : '添加'} onDelete={remove} deleteLabel="删除成员" deleteWarning="划给 TA 的消费和还款记录会一并取消" />
    </form>
  )
}
