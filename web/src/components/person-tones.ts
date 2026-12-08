import type { PersonColor } from '@/domain/model'

export const personTone: Record<PersonColor, string> = {
  rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  amber: 'bg-amber-500/18 text-amber-800 dark:text-amber-300',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  slate: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
}

export const personDot: Record<PersonColor, string> = {
  rose: 'bg-rose-500', amber: 'bg-amber-500', emerald: 'bg-emerald-500', sky: 'bg-sky-500', violet: 'bg-violet-500', slate: 'bg-slate-500',
}
