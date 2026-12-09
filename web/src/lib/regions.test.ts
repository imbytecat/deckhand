import { expect, test } from 'vitest'
import { allRegions, currenciesForRegion, currencyForRegion, regionKeywords, regionName } from './regions'

test('regions read in Chinese and bring their currency', () => {
  expect(regionName('GB')).toBe('英国')
  expect(regionName('HK')).toBe('中国香港')
  expect(regionName('')).toBe('') // a form before a region is chosen
  expect(regionKeywords('JP')).toBe('日本 Japan JP')
  expect(currencyForRegion('MY')).toBe('MYR')
  expect(currencyForRegion('JP')).toBe('JPY')
  expect(currenciesForRegion(['CNY', 'USD', 'JPY'], 'JP')).toEqual(['JPY', 'USD'])
  // Each region once, under its current code.
  expect(allRegions.filter((c) => regionName(c) === '英国')).toEqual(['GB'])
  expect(allRegions.filter((c) => regionName(c) === '越南')).toEqual(['VN'])
  expect(new Set(allRegions.map(regionName)).size).toBe(allRegions.length)
})
