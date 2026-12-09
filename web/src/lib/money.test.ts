import { describe, expect, test } from 'vitest'
import { amountInput, convert, decimalRate, money, moneySum, parseAmount, rateFor, sumByCurrency } from './money'

describe('money', () => {
  test('parses and formats by minor units', () => {
    expect(parseAmount('1,234.5', 'CNY')).toBe(123450)
    expect(parseAmount('1.234', 'KWD')).toBe(1234)
    expect(parseAmount('1.5', 'JPY')).toBeNull()
    expect(parseAmount('12.345', 'USD')).toBeNull()
    expect(parseAmount('-3', 'USD')).toBeNull()
    expect(money(123450, 'CNY')).toBe('¥1,234.50')
    expect(money(200000, 'CNY', { trim: true })).toBe('¥2,000')
    expect(money(1234, 'KWD')).toBe('KWD 1.234')
    expect(amountInput(123450, 'CNY')).toBe('1234.5')
  })
  test('editable text parses back to the same amount, whatever the currency', () => {
    for (const [minor, code] of [[1000, 'JPY'], [50000, 'KRW'], [123450, 'CNY'], [100, 'CNY'], [1234, 'KWD']] as const) {
      expect(parseAmount(amountInput(minor, code), code)).toBe(minor)
    }
    expect(amountInput(1000, 'JPY')).toBe('1000')
    expect(amountInput(50000, 'KRW')).toBe('50000')
    expect(amountInput(100, 'CNY')).toBe('1')
  })
  test('amounts add up per currency', () => {
    const totals = sumByCurrency([['CNY', 100], ['USD', 5], ['CNY', 250]] as const, (r) => r[0], (r) => r[1])
    expect(moneySum(totals)).toBe('¥3.50 + $0.05')
    expect(money(1000, 'CHF')).toBe('CHF 10.00')
  })
  test('converts exactly with half-up rounding', () => {
    expect(convert(1000, 'JPY', 'KWD', '0.00215')).toBe(2150)
    expect(convert(101, 'USD', 'EUR', '0.5')).toBe(51)
    expect(convert(12800, 'JPY', 'USD', '0.006666')).toBe(8532)
    expect(Number.isNaN(convert(100, 'CNY', 'USD', '0'))).toBe(true)
    expect(decimalRate(150)).toBe('150')
    expect(decimalRate(0.0066660000001)).toBe('0.006666')
  })
  test('derives a rate that reproduces the billed amount', () => {
    for (const [original, settled, from, to] of [[12800, 8532, 'JPY', 'USD'], [999, 1, 'USD', 'KWD'], [1, 15000, 'USD', 'JPY'], [33333, 4321, 'HKD', 'USD']] as const) {
      const rate = rateFor(original, settled, from, to)
      expect(rate).not.toBeNull()
      expect(convert(original, from, to, rate!)).toBe(settled)
    }
  })
})
