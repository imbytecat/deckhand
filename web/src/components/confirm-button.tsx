import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from 'cn'

/**
 * A destructive action behind a second click: the first asks, the second (a red button) does it. While
 * asking it takes a whole line of a wrapping row, so the warning of what goes with it reads in full.
 */
export function ConfirmButton({
  children, confirmLabel, onConfirm, pending, warning, className,
}: { children: ReactNode; confirmLabel: string; onConfirm: () => void; pending?: boolean; warning?: string; className?: string }) {
  const [asking, setAsking] = useState(false)
  if (asking)
    return (
      <div className="flex min-w-0 basis-full items-center gap-2">
        <Button type="button" variant="destructive" size="sm" className="shrink-0" disabled={pending} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        {warning && <span className="text-xs text-pretty text-muted-foreground">{warning}</span>}
      </div>
    )
  return (
    <Button type="button" variant="ghost" size="sm" className={cn('text-muted-foreground', className)} onClick={() => setAsking(true)}>
      {children}
    </Button>
  )
}
