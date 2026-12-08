import { useState } from 'react'
import { Globe } from 'lucide-react'
import { Flag } from '@/components/flag'
import { lightThemes, type Sim } from '@/domain/model'
import { simLabel } from '@/domain/sims'
import { formatPhone } from '@/lib/phone'
import { regionName } from '@/lib/regions'
import { cn } from '@/lib/utils'

type Face = Pick<Sim, 'carrier' | 'name' | 'number' | 'region' | 'form' | 'theme' | 'icon'>

/** The operator's icon, or the region's flag filling the same shape when there is none or it cannot be loaded. Size it with `className`. */
export function SimAvatar({ sim, className }: { sim: Pick<Sim, 'icon' | 'region'>; className?: string }) {
  const [failed, setFailed] = useState('')
  const base = 'size-8 shrink-0 rounded-[24%] ring-1'
  if (sim.icon && failed !== sim.icon)
    return <img src={`/api/carriers/icons/${sim.icon}`} alt="" loading="lazy" onError={() => setFailed(sim.icon)} className={cn(base, 'bg-white object-cover ring-black/5', className)} />
  return (
    <span aria-hidden className={cn(base, 'grid place-items-center overflow-hidden bg-muted ring-border', className)}>
      <Flag code={sim.region} className="size-full rounded-none ring-0" fallback={<Globe className="size-1/2 text-muted-foreground" />} />
    </span>
  )
}

/** The plastic card a SIM comes in, at real ID-1 proportions; inner sizes scale with its width. */
export function SimFace({ sim, className }: { sim: Face; className?: string }) {
  const light = lightThemes.has(sim.theme)
  return (
    <div
      className={cn('card-face select-none', 'face-' + sim.theme, className)}
      data-light={light || undefined}
      role="img"
      aria-label={`${simLabel(sim) || '手机卡'}${sim.number ? ' ' + formatPhone(sim.number) : ''}`}
    >
      <div className="absolute top-[6.5cqw] right-[20cqw] left-[7cqw] flex items-center gap-[3cqw]">
        <SimAvatar sim={sim} className="size-[11cqw] ring-white/20" />
        <div className="min-w-0">
          <div className="truncate text-[length:4.8cqw] leading-tight font-semibold tracking-tight">{sim.carrier || '运营商'}</div>
          <div className="mt-[0.8cqw] truncate text-[length:3.4cqw] leading-tight opacity-75">{sim.name || (sim.form === 'esim' ? 'eSIM' : '实体 SIM')}</div>
        </div>
      </div>
      <div className="absolute top-[7.4cqw] right-[6cqw] text-[length:2.6cqw] font-semibold tracking-[0.14em] opacity-70">{sim.form === 'esim' ? 'eSIM' : 'SIM'}</div>
      {sim.form === 'physical' ? (
        <div className="absolute top-[23cqw] left-[6cqw] h-[17cqw] w-[23cqw]">
          {/* the punch-out outline with its clipped corner */}
          <svg viewBox="0 0 100 74" className="absolute inset-0 size-full opacity-40" fill="none" aria-hidden>
            <path d="M6 1H80L99 20V68Q99 73 94 73H6Q1 73 1 68V6Q1 1 6 1Z" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2.4" />
          </svg>
          <div className="card-chip absolute top-1/2 left-1/2 h-[8.6cqw] w-[11.6cqw] -translate-1/2 rounded-[1.6cqw]" />
        </div>
      ) : (
        <div className="card-chip absolute top-[25cqw] left-[7cqw] h-[8.6cqw] w-[11.6cqw] rounded-[1.6cqw]" />
      )}
      <div className="card-emboss tabular absolute bottom-[6.4cqw] left-[7cqw] text-[length:4.6cqw] font-medium tracking-[0.06em]">
        {sim.number ? formatPhone(sim.number) : '号码未填写'}
      </div>
      <Flag code={sim.region} title={regionName(sim.region)} className="absolute right-[6cqw] bottom-[6cqw] h-[4.6cqw] rounded-[0.6cqw] ring-white/25" />
    </div>
  )
}
