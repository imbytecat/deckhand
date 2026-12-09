import type { ReactNode } from 'react'
import { regionName } from '@/lib/regions'
import { cn } from 'cn'

// country-flag-icons ships one SVG per region. Each one becomes its own asset, fetched the first time it is
// shown and cached with the rest of the build, so the bundle only carries this table of URLs.
const files = import.meta.glob<string>('./[A-Z][A-Z].svg', {
  base: '/node_modules/country-flag-icons/3x2',
  eager: true,
  import: 'default',
  query: '?no-inline',
  exhaustive: true,
})
// Keys are `./GB.svg`.
const urls = new Map(Object.entries(files).map(([file, url]) => [file.slice(2, 4), url]))

/**
 * A region's flag at 3:2, as tall as a line of small text unless sized with `className`. Without a `title`
 * it is decorative, for use next to the region's name. Codes without a flag render `fallback`.
 */
export function Flag({ code, title, className, fallback = null }: { code: string; title?: string; className?: string; fallback?: ReactNode }) {
  const src = urls.get(code)
  if (!src) return fallback
  return (
    <img
      src={src}
      alt={title ?? ''}
      title={title}
      draggable={false}
      className={cn('inline-block aspect-3/2 h-3 w-auto shrink-0 rounded-[2px] object-cover align-[-0.125em] ring-1 ring-foreground/10', className)}
    />
  )
}

/** A region's flag and name. */
export function RegionLabel({ code }: { code: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Flag code={code} />
      <span className="truncate">{regionName(code)}</span>
    </span>
  )
}

const maxFlags = 6

/** The flags of several regions, e.g. where a roaming plan works; past six, the rest are counted. */
export function RegionFlags({ codes, className }: { codes: string[]; className?: string }) {
  if (!codes.length) return null
  const shown = codes.length > maxFlags ? codes.slice(0, maxFlags - 1) : codes
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1', className)} role="img" aria-label={codes.map(regionName).join('、')}>
      {shown.map((code) => (
        <Flag key={code} code={code} title={regionName(code)} />
      ))}
      {shown.length < codes.length && <span className="tabular text-[0.9em]">+{codes.length - shown.length}</span>}
    </span>
  )
}
