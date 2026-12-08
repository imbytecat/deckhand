import { useId } from 'react'
import { cn } from '@/lib/utils'

/** Two stacked cards; the brand mark used in the sidebar, login page and favicon. */
export function LogoMark({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6d5dfc" />
          <stop offset="1" stopColor="#e2557b" />
        </linearGradient>
      </defs>
      <rect x="3" y="5" width="22" height="15" rx="3.5" fill={`url(#${id})`} transform="rotate(-10 14 12.5)" />
      <rect x="7" y="11" width="22" height="15" rx="3.5" fill="currentColor" />
      <rect x="10.5" y="15" width="5" height="3.6" rx="1" fill="#f1d78f" />
      <rect x="10.5" y="21.2" width="9" height="1.6" rx=".8" className="fill-background" opacity=".55" />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5 font-semibold tracking-tight', className)}>
      <LogoMark />
      <span className="text-[15px]">
        Deckhand <span className="font-normal text-muted-foreground">卡组</span>
      </span>
    </span>
  )
}
