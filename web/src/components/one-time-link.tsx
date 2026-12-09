import type { ReactNode } from 'react'
import { CopyButton } from '@/components/copy-button'

/** A single-use link to pass on by hand, with a note on how long it lasts. */
export function OneTimeLinkBox({ url, note }: { url: string; note: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2.5">
        <code className="min-w-0 flex-1 font-mono text-xs break-all select-all">{url}</code>
        <CopyButton text={url} label="复制链接" />
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  )
}
