import { AsYouType, getCountries, getCountryCallingCode, getExampleNumber, isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js'
import examples from 'libphonenumber-js/mobile/examples'
import metadata from 'libphonenumber-js/min/metadata'
import { regionName } from './regions'

/** Regions with a calling code of their own, by Chinese name. */
export const phoneRegions: string[] = getCountries().sort((a, b) => regionName(a).localeCompare(regionName(b), 'zh-CN'))

/** `+44` for GB; '' for a region without a calling code of its own, or none. */
export const dialCode = (region: string) => (isSupportedCountry(region) ? '+' + getCountryCallingCode(region) : '')

/** The rest of a number after its calling code, grouped as in international format: `7700 900123`. */
const group = (national: string, dial: string) => new AsYouType().input(dial + national).slice(dial.length).trim()

/** What the phone input shows for a number: the part after the region's calling code, else the whole number. */
export function phoneText(e164: string, region: string) {
  const dial = dialCode(region)
  if (dial && e164.startsWith(dial)) return group(e164.slice(dial.length), dial)
  return e164 && (parsePhoneNumberFromString(e164)?.formatInternational() ?? e164)
}

/** A typical mobile number of the region, as the phone input shows it. */
export function phoneExample(region: string) {
  const example = isSupportedCountry(region) ? getExampleNumber(region, examples) : undefined
  return example ? phoneText(example.number, region) : ''
}

export type PhoneEntry = {
  /** What the input should show. */
  text: string
  /** E.164, possibly incomplete while typing; '' when there is no number yet. */
  value: string
  /** The region the number is read in. */
  region: string
}

/**
 * Reads what was typed into the phone input. A number starting with + brings its own region and its calling
 * code moves out of the text; so does any number typed before a region is picked. Anything else is a number
 * in `region`, shown as typed when it starts with a trunk prefix such as 0, else grouped.
 */
export function readPhone(typed: string, region: string): PhoneEntry {
  const country = isSupportedCountry(region) ? region : undefined
  let raw = typed.replace(/[^\d\s()+.-]/g, '')
  if (!country && /^\s*\d/.test(raw)) raw = '+' + raw.trimStart()
  const reader = new AsYouType(country)
  const formatted = reader.input(raw)
  const national = reader.getNationalNumber()
  if (reader.isInternational()) {
    const code = reader.getCallingCode()
    if (!code) return { text: raw, value: '', region } // the calling code is still being typed
    const regions: string[] = metadata.country_calling_codes[code] ?? []
    // A number may not tell which region of a shared code it is in yet; keep the current one if it fits.
    const next = reader.getCountry() ?? (regions.includes(region) ? region : regions[0])
    const value = national && '+' + code + national
    // Codes without a region, such as +800, stay in the text.
    if (!next) return { text: formatted, value, region }
    return { text: group(national, '+' + code), value, region: next }
  }
  const dial = dialCode(region)
  // A complete number may belong to another region with the same calling code, e.g. Canada for +1.
  const exact = national && country ? parsePhoneNumberFromString(raw, country)?.country : undefined
  return {
    text: raw.replace(/\D/g, '') === national ? group(national, dial) : formatted,
    value: national && dial + national,
    region: exact ?? region,
  }
}

/** Reads a number from the phone input: null until it has a possible length, else its E.164 form. */
export function possiblePhone(e164: string) {
  const p = parsePhoneNumberFromString(e164)
  return p?.isPossible() ? p.number : null
}

/** `+44 7700 900123`; falls back to the stored E.164 text. */
export function formatPhone(e164: string) {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164
}
