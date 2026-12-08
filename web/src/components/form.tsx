import { useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

/** Scrollable form body; the footer stays pinned below it. */
export function FormBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-6', className)}>
      <FieldGroup className="gap-5">{children}</FieldGroup>
    </div>
  )
}

export function FormRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid gap-5 sm:grid-cols-2', className)}>{children}</div>
}

export function FormField({
  label, htmlFor, error, hint, children, className,
}: { label: ReactNode; htmlFor?: string; error?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Field data-invalid={!!error || undefined} className={cn('gap-2', className)}>
      <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
      {children}
      {hint && !error && <FieldDescription className="text-xs">{hint}</FieldDescription>}
      {error && <FieldError>{error}</FieldError>}
    </Field>
  )
}

/** Section divider inside long forms. */
export function FormSection({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="space-y-4 border-t pt-5 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </div>
  )
}

export function FormFooter({
  pending, submitLabel = '保存', onDelete, deleteLabel = '删除', deleteWarning,
}: { pending?: boolean; submitLabel?: string; onDelete?: () => void; deleteLabel?: string; deleteWarning?: string }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="flex items-center gap-2 border-t bg-muted/30 px-6 py-4">
      {onDelete &&
        (confirming ? (
          <div className="flex min-w-0 items-center gap-2">
            <Button type="button" variant="destructive" size="sm" disabled={pending} onClick={onDelete}>
              确认{deleteLabel}
            </Button>
            {deleteWarning && <span className="truncate text-xs text-muted-foreground">{deleteWarning}</span>}
          </div>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={() => setConfirming(true)}>
            <Trash2 />
            {deleteLabel}
          </Button>
        ))}
      <div className="ml-auto flex gap-2">
        <DialogClose render={<Button type="button" variant="outline" />}>取消</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          {submitLabel}
        </Button>
      </div>
    </div>
  )
}
