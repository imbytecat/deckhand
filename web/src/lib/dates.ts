import { addDays, addMonths, differenceInCalendarDays, differenceInCalendarMonths, format, isValid, parse } from 'date-fns'
import { zhCN } from 'date-fns/locale'

/** All dates are plain `YYYY-MM-DD` strings in the user's local calendar. */
export type ISODate = string

const ISO = 'yyyy-MM-dd'
export const toISO = (d: Date): ISODate => format(d, ISO)
export const fromISO = (s: ISODate) => parse(s, ISO, new Date(2000, 0, 1))
export const today = (): ISODate => toISO(new Date())
export const isISODate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && isValid(fromISO(s)) && toISO(fromISO(s)) === s

export const shiftDays = (s: ISODate, n: number) => toISO(addDays(fromISO(s), n))
/** Month arithmetic clamps to the last day (Jan 31 + 1 month = Feb 28/29). */
const shiftMonths = (s: ISODate, n: number) => toISO(addMonths(fromISO(s), n))
export const daysUntil = (s: ISODate, from: ISODate = today()) => differenceInCalendarDays(fromISO(s), fromISO(from))

/** A unix timestamp in seconds, as the server reports times, as a local date. */
export const fromUnix = (seconds: number): ISODate => toISO(new Date(seconds * 1000))

/** A schedule's rhythm: every `every` days or months. */
export type Step = { every: number; unit: 'day' | 'month' }
/** The k-th date of a schedule repeating from `anchor`; k may be negative. Month ends stay on month ends. */
export const nthDate = (anchor: ISODate, k: number, { every, unit }: Step) => (unit === 'month' ? shiftMonths(anchor, k * every) : shiftDays(anchor, k * every))
/** The index of the first schedule date on or after `date` (`strict`: after it). */
export function indexFrom(anchor: ISODate, step: Step, date: ISODate, strict = false) {
  const span = step.unit === 'month' ? differenceInCalendarMonths(fromISO(date), fromISO(anchor)) : daysUntil(date, anchor)
  const early = (d: ISODate) => (strict ? d <= date : d < date)
  let k = Math.floor(span / step.every)
  while (early(nthDate(anchor, k, step))) k++
  while (!early(nthDate(anchor, k - 1, step))) k--
  return k
}

/** The given day in a month, clamped to the month's length. */
export function dayInMonth(year: number, monthIndex: number, day: number): ISODate {
  const last = new Date(year, monthIndex + 1, 0)
  return toISO(new Date(last.getFullYear(), last.getMonth(), Math.min(day, last.getDate())))
}

export const formatDate = (s: ISODate, pattern = 'M月d日') => format(fromISO(s), pattern, { locale: zhCN })
export const formatFullDate = (s: ISODate) => formatDate(s, 'yyyy年M月d日')
export function formatShort(s: ISODate, from: ISODate = today()) {
  return s.slice(0, 4) === from.slice(0, 4) ? formatDate(s) : formatDate(s, 'yyyy年M月d日')
}
/** “今天 / 明天 / 3 天后 / 2 天前” */
export function relativeDays(s: ISODate) {
  const d = daysUntil(s)
  if (d === 0) return '今天'
  if (d === 1) return '明天'
  if (d === -1) return '昨天'
  return d > 0 ? `${d} 天后` : `${-d} 天前`
}
