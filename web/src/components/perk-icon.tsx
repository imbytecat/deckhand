import type { PerkIcon } from '@/domain/model'
import { cn } from '@/lib/utils'
import { perkIcons } from './perk-icons'

export function PerkGlyph({ icon, className }: { icon: PerkIcon; className?: string }) {
  const { icon: Icon, tone } = perkIcons[icon]
  return (
    <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', tone, className)}>
      <Icon className="size-[18px]" strokeWidth={1.8} />
    </span>
  )
}
