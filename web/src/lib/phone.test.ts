import { describe, expect, test } from 'vitest'
import { flag, formatPhone, parsePhone } from './phone'

describe('phone numbers', () => {
  test('parse international and local formats into E.164 with their region', () => {
    expect(parsePhone('+1 (202) 555-0123')).toEqual({ number: '+12025550123', region: 'US' })
    // Reserved for drama, so no country is assigned; +44 still reads as Britain.
    expect(parsePhone('+44 7700 900123', 'US')).toEqual({ number: '+447700900123', region: 'GB' })
    expect(parsePhone('012-345 6789', 'MY')).toEqual({ number: '+60123456789', region: 'MY' })
    expect(parsePhone('6123 4567')).toBeNull() // no country code and no region to read it in
    expect(parsePhone('hello')).toBeNull()
  })
  test('format for display', () => {
    expect(formatPhone('+85261234567')).toBe('+852 6123 4567')
    expect(flag('gb')).toBe('🇬🇧')
  })
})
