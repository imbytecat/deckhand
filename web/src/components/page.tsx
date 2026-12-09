import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import type { Status, Tone } from '@/domain/perks'
import { formatDate, type ISODate } from '@/lib/dates'
import { cn } from 'cn'

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-8">
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Section({
  title, description, action, children, className,
}: { title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('space-y-3', className)}>
      {/* Actions too wide to sit beside a readable title (12rem) move to their own line instead of squeezing it. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** A rounded surface; the base for most panels. */
export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('rounded-3xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/[0.06] dark:ring-foreground/10', className)}>{children}</div>
}

const meterTone: Record<Tone, string> = {
  ok: 'bg-success', warn: 'bg-warning', danger: 'bg-destructive', info: 'bg-info', muted: 'bg-muted-foreground/40',
}
/** Thin progress bar. `value` and `max` share the same unit. */
export function Meter({ value, max, tone }: { value: number; max: number; tone: Tone }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div className={cn('h-full rounded-full transition-[width] duration-500', meterTone[tone])} style={{ width: pct + '%' }} />
    </div>
  )
}

const badgeTone: Record<Tone, string> = {
  ok: 'bg-success/12 text-success',
  warn: 'bg-warning/15 text-[color-mix(in_oklch,var(--warning),black_25%)] dark:text-warning',
  danger: 'bg-destructive/10 text-destructive',
  info: 'bg-info/10 text-info',
  muted: 'bg-muted text-muted-foreground',
}
export function ToneBadge({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return <Badge className={cn('border-0 font-medium', badgeTone[tone], className)}>{children}</Badge>
}
export const StatusBadge = ({ status, className }: { status: Status; className?: string }) => (
  <ToneBadge tone={status.tone} className={className}>{status.label}</ToneBadge>
)

export function EmptyState({
  icon: Icon, title, description, children, className,
}: { icon: LucideIcon; title: string; description?: string; children?: ReactNode; className?: string }) {
  return (
    <Empty className={cn('rounded-3xl border border-dashed', className)}>
      <EmptyHeader>
        <EmptyMedia>
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  )
}

/** A date as a small calendar leaf: the day, over the month or the weekday. */
export function DateStamp({ date, weekday = false, className }: { date: ISODate; weekday?: boolean; className?: string }) {
  return (
    <div className={cn('tabular w-10 shrink-0 text-center leading-tight', className)}>
      <div className="text-sm font-semibold">{formatDate(date, 'd')}</div>
      <div className="text-[10px] text-muted-foreground">{formatDate(date, weekday ? 'EEE' : 'M月')}</div>
    </div>
  )
}

/** Labelled facts in a grid, e.g. on a card or number's page. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="tabular mt-0.5 truncate text-sm font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** What stands in for data that is loading, or that failed to load. */
export function QueryNote({ error, className }: { error: Error | null; className?: string }) {
  return <p className={cn('text-sm text-muted-foreground', className)}>{error ? error.message : '加载中…'}</p>
}
