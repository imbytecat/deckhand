import table from '@/data/currencies.json'

/** Minor-unit digits per active ISO 4217 code. Shared with the Go server. */
const currencyDigits: Record<string, number> = table
export const currencies = Object.keys(currencyDigits)
/** Shown first in pickers; most cards in this app settle in one of these. */
export const commonCurrencies = ['CNY', 'HKD', 'USD', 'MOP', 'TWD', 'JPY', 'EUR', 'GBP', 'SGD', 'KRW', 'AUD', 'CAD', 'CHF', 'NZD', 'THB', 'MYR']
export const MAX_MINOR = 99_999_999_999

const names = new Intl.DisplayNames('zh-CN', { type: 'currency' })
export const currencyName = (code: string) => names.of(code) ?? code
export const isCurrency = (code: string) => code in currencyDigits
const digits = (code: string) => currencyDigits[code] ?? 2
const scale = (code: string) => 10 ** digits(code)

const symbols: Record<string, string> = {
  CNY: '¥', JPY: 'JP¥', HKD: 'HK$', USD: '$', TWD: 'NT$', MOP: 'MOP$', EUR: '€', GBP: '£',
  SGD: 'S$', AUD: 'A$', CAD: 'C$', NZD: 'NZ$', KRW: '₩', THB: '฿', MYR: 'RM', INR: '₹',
  PHP: '₱', VND: '₫', ILS: '₪', TRY: '₺', RUB: '₽', CHF: 'CHF',
}
/** The currency's sign, or its code when it has none. */
export const symbol = (code: string) => symbols[code] ?? code

function formatNumber(minor: number, code: string, trim: boolean) {
  const d = digits(code)
  return (minor / scale(code)).toLocaleString('en-US', {
    minimumFractionDigits: trim && minor % scale(code) === 0 ? 0 : d,
    maximumFractionDigits: d,
  })
}
/** `¥1,234.50`; `trim` drops `.00` for whole amounts. A sign made of letters, such as `CHF`, is set apart. */
export function money(minor: number, code: string, { trim = false } = {}) {
  const sign = symbol(code)
  return (minor < 0 ? '-' : '') + sign + (/^[A-Z]{3}$/.test(sign) ? ' ' : '') + formatNumber(Math.abs(minor), code, trim)
}

/** Parses user input like `1,234.5` into minor units; `null` when invalid for the currency. */
export function parseAmount(input: string, code: string): number | null {
  const text = input.replace(/[,\s，]/g, '')
  const d = digits(code)
  const match = /^(\d{1,12})(?:\.(\d*))?$/.exec(text)
  if (!match || (match[2] ?? '').length > d) return null
  const minor = Number(match[1]) * scale(code) + Number((match[2] ?? '').padEnd(d, '0') || 0)
  return Number.isSafeInteger(minor) && minor <= MAX_MINOR ? minor : null
}
/** Minor units back to an editable string without grouping or trailing zeros. */
export function amountInput(minor: number, code: string) {
  if (!minor) return ''
  const d = digits(code)
  const text = (minor / scale(code)).toFixed(d)
  // Without decimals there is no fraction to trim, and the zeros belong to the number.
  return d ? text.replace(/\.?0+$/, '') : text
}

/** Adds up amounts per currency. */
export function sumByCurrency<T>(rows: T[], currency: (row: T) => string, amount: (row: T) => number) {
  const totals = new Map<string, number>()
  for (const r of rows) totals.set(currency(r), (totals.get(currency(r)) ?? 0) + amount(r))
  return totals
}
/** `¥10 + $5`: amounts per currency on one line. */
export const moneySum = (totals: Iterable<[string, number]>, opts?: { trim?: boolean }) =>
  [...totals].map(([code, amount]) => money(amount, code, opts)).join(' + ')

/**
 * The annual fee typed in a form: `null` when it is not known, `undefined` when what was typed is not an
 * amount. An empty field means no fee.
 */
export const parseFee = (known: boolean, text: string, code: string) => (known ? (parseAmount(text || '0', code) ?? undefined) : null)

/** Exact conversion with half-up rounding; mirrors the server's big.Rat check. */
export function convert(minor: number, from: string, to: string, rate: string) {
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,12})?$/.test(rate) || Number(rate) <= 0 || !Number.isSafeInteger(minor) || minor < 0)
    return NaN
  const [whole, dec = ''] = rate.split('.')
  const numerator = BigInt(minor) * BigInt(whole + dec) * BigInt(scale(to))
  const denominator = 10n ** BigInt(dec.length) * BigInt(scale(from))
  const result = Number((numerator * 2n + denominator) / (denominator * 2n))
  return Number.isSafeInteger(result) ? result : NaN
}
/** Float quote → the decimal string format the server accepts (≤ 12 places). */
export function decimalRate(n: number) {
  const fixed = n.toFixed(12).replace(/\.?0+$/, '')
  return fixed === '0' ? '' : fixed
}

/** The 12-decimal rate that reproduces `settled` exactly under the server's rounding. */
export function rateFor(original: number, settled: number, from: string, to: string): string | null {
  if (original <= 0 || settled < 0) return null
  const num = BigInt(settled) * BigInt(scale(from)) * 10n ** 12n
  const den = BigInt(original) * BigInt(scale(to))
  const base = (num * 2n + den) / (den * 2n)
  for (const delta of [0n, 1n, -1n, 2n, -2n]) {
    const units = base + delta
    if (units <= 0n) continue
    const text = units.toString().padStart(13, '0')
    const rate = (text.slice(0, -12).replace(/^0+(?=\d)/, '') + '.' + text.slice(-12)).replace(/\.?0+$/, '')
    if (convert(original, from, to, rate) === settled) return rate
  }
  return null
}

/** The currencies with `code` as the primary one; the old primary is replaced, the other accounts stay. */
export const withPrimary = (currencies: string[], code: string) => [code, ...currencies.slice(1).filter((c) => c !== code)]
