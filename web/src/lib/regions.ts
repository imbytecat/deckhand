import countryToCurrency from 'country-to-currency'
import { isCurrency } from './money'

/** Regions most people here hold cards in; everything else lives behind search. */
export const commonRegions = ['CN', 'HK', 'MO', 'TW', 'US', 'JP', 'SG', 'GB']

const names = new Intl.DisplayNames('zh-CN', { type: 'region', fallback: 'none' })
const english = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
const local: Record<string, string> = { CN: '中国大陆', HK: '中国香港', MO: '中国澳门', TW: '中国台湾' }
const isCode = (code: string) => /^[A-Z]{2}$/.test(code)
/** The Chinese name of a region code; the code itself when there is none, e.g. for '' in a form not yet filled. */
export const regionName = (code: string) => local[code] ?? ((isCode(code) && names.of(code)) || code)
/** What finds a region in a search: its Chinese and English names and its code, e.g. `日本 Japan JP`. */
export const regionKeywords = (code: string) => [regionName(code), isCode(code) && english.of(code), code].filter(Boolean).join(' ')

const notCountries = new Set(['ZZ', 'XA', 'XB', 'EU', 'EZ', 'UN', 'QO', 'AA', 'XK'])
// Retired codes such as UK and VD still have names, so each would show up twice.
const current = (code: string) => Intl.getCanonicalLocales('und-' + code)[0] === 'und-' + code
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const allRegions = Array.from(letters)
  .flatMap((a) => Array.from(letters, (b) => a + b))
  .filter((code) => !notCountries.has(code) && current(code) && names.of(code) && names.of(code) !== code)
  .sort((a, b) => regionName(a).localeCompare(regionName(b), 'zh-CN'))

/** The local currency of a region, when it is one the app knows. */
export function currencyForRegion(code: string): string | undefined {
  const currency = (countryToCurrency as Record<string, string | undefined>)[code]
  return currency && isCurrency(currency) ? currency : undefined
}
