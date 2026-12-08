import { describe, expect, test } from 'vitest'
import { dialCode, formatPhone, phoneExample, phoneText, possiblePhone, readPhone } from './phone'

describe('phone input', () => {
  test('a number with + picks its region, and the calling code moves out of the text', () => {
    expect(readPhone('+60 12-345 6789', 'JP')).toEqual({ text: '12 345 6789', value: '+60123456789', region: 'MY' })
    expect(readPhone('+44', '')).toEqual({ text: '', value: '', region: 'GB' })
    expect(readPhone('+4', 'JP')).toEqual({ text: '+4', value: '', region: 'JP' }) // still typing the code
    // Before any region is picked, digits are read as an international number.
    expect(readPhone('447700900123', '')).toEqual({ text: '7700 900123', value: '+447700900123', region: 'GB' })
    // A reserved range names no region, so a region sharing the code stays.
    expect(readPhone('+44 7700 900123', 'JE')).toMatchObject({ value: '+447700900123', region: 'JE' })
  })
  test('anything else is read in the region, keeping a trunk prefix as typed', () => {
    expect(readPhone('090-1234-5678', 'JP')).toEqual({ text: '090-1234-5678', value: '+819012345678', region: 'JP' })
    expect(readPhone('9012345678', 'JP')).toEqual({ text: '90 1234 5678', value: '+819012345678', region: 'JP' })
    expect(readPhone('0', 'GB')).toEqual({ text: '0', value: '', region: 'GB' })
    expect(readPhone('', 'GB')).toEqual({ text: '', value: '', region: 'GB' })
    // Canada shares +1 with the US.
    expect(readPhone('416 555 0123', 'US')).toMatchObject({ value: '+14165550123', region: 'CA' })
  })
  test('stored numbers show the part after the calling code', () => {
    expect(phoneText('+447700900123', 'GB')).toBe('7700 900123')
    expect(phoneText('+447700900123', 'JP')).toBe('+44 7700 900123')
    expect(phoneText('', 'GB')).toBe('')
    expect(phoneExample('HK')).toBe('5123 4567')
    expect(dialCode('MY')).toBe('+60')
    expect(dialCode('AQ')).toBe('') // no calling code of its own
  })
  test('check and format', () => {
    expect(possiblePhone('+447700900123')).toBe('+447700900123')
    expect(possiblePhone('+4477')).toBeNull()
    expect(formatPhone('+85261234567')).toBe('+852 6123 4567')
  })
})
