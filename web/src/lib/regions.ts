import regionCurrencies from '@/data/regions.json'
import { withPrimary } from './money'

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

/** Local currency by region code; the region list the Go server validates against. */
const currencyByRegion: Record<string, string | undefined> = regionCurrencies
export const allRegions = Object.keys(currencyByRegion).sort((a, b) => regionName(a).localeCompare(regionName(b), 'zh-CN'))

/** The local currency of a region. */
export const currencyForRegion = (code: string) => currencyByRegion[code]

/** The currencies of a card or number after its region changed: the local one leads, when there is one. */
export function currenciesForRegion(currencies: string[], region: string) {
  const local = currencyForRegion(region)
  return local ? withPrimary(currencies, local) : currencies
}
