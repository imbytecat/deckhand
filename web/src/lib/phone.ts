import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js'

/**
 * Reads a phone number typed in any common format. A number without a country code is read as
 * one from `region`. Returns the E.164 form and the region the number belongs to, if known.
 */
export function parsePhone(text: string, region?: string): { number: string; region?: string } | null {
  const p = parsePhoneNumberFromString(text, region as CountryCode | undefined)
  if (!p?.isPossible()) return null
  // A number outside the assigned ranges has no country; the calling code's main country is the best guess.
  return { number: p.number, region: p.country ?? p.getPossibleCountries()[0] }
}

/** `+44 7700 900123`; falls back to the stored E.164 text. */
export function formatPhone(e164: string) {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164
}

/** The emoji flag of a region code, e.g. 🇬🇧 for GB. */
export const flag = (region: string) =>
  String.fromCodePoint(...Array.from(region.toUpperCase(), (c) => 0x1f1e6 + c.charCodeAt(0) - 65))
