import type { Person } from '@/domain/model'
import { cn } from '@/lib/utils'
import { personDot, personTone } from './person-tones'

/** A person's initial on their colour, for places that also show the name. */
export function PersonAvatar({ person, className }: { person: Person; className?: string }) {
  return (
    <span title={person.name} className={cn('inline-grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold', personTone[person.color], className)}>
      {Array.from(person.name)[0]}
    </span>
  )
}

/** A person as a Notion-style tag: their name on their colour, with an optional note such as a partial amount. */
export function PersonTag({ person, note, className }: { person: Person; note?: string; className?: string }) {
  return (
    <span className={cn('inline-flex max-w-40 shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs leading-4 font-medium whitespace-nowrap', personTone[person.color], className)}>
      <span className="truncate">{person.name}</span>
      {note && <span className="tabular font-normal opacity-75">{note}</span>}
    </span>
  )
}

/** A person's colour as a dot, for choices that already show the name. */
export function PersonDot({ person, className }: { person: Person; className?: string }) {
  return <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', personDot[person.color], className)} />
}
