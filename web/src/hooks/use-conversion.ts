import type { Expense } from '@/domain/model'
import { useRates } from '@/lib/api'
import { convert, decimalRate, parseAmount, rateFor } from '@/lib/money'

/** How an amount was booked on the card account: unconverted, at the bank's own figure, or at the reference rate. */
type Booking = Pick<Expense, 'settled' | 'rate' | 'rateDate' | 'source'>

/**
 * Converts `amount` (in `from`) into the card account currency `to` on `date`. `actual` is the billed amount
 * the user typed, if any. An existing market-rate expense with the same currencies and date keeps its rate.
 */
export function useConversion({ from, to, date, amount, actual, saved }: {
  from: string
  to: string
  date: string
  amount: string
  actual: string
  saved?: Expense
}) {
  const foreign = from !== to
  const kept = saved?.source === 'market' && saved.from === from && saved.to === to && saved.date === date ? saved : undefined
  const rates = useRates(from, date, foreign && !kept)
  const quote = rates.data?.[to]
  const original = parseAmount(amount, from)
  const manual = actual.trim() ? parseAmount(actual, to) : null
  const marketRate = kept?.rate ?? (quote ? decimalRate(quote.rate) : '')
  const estimate = original && marketRate ? convert(original, from, to, marketRate) : NaN

  /** The booked side of the expense, or what is missing. Call only with a valid `amount`. */
  function book(): Booking | string {
    if (!original) return '请输入金额'
    if (!foreign) return { settled: original, rate: '1', rateDate: date, source: 'same' }
    if (actual.trim()) {
      const rate = manual === null ? null : rateFor(original, manual, from, to)
      if (!rate || manual === null) return '入账金额无法对应有效汇率，请检查'
      return { settled: manual, rate, rateDate: date, source: 'manual' }
    }
    if (marketRate && Number.isFinite(estimate)) return { settled: estimate, rate: marketRate, rateDate: kept?.rateDate ?? quote?.date ?? date, source: 'market' }
    return '暂无参考汇率，请填写账单上的实际入账金额'
  }

  return { foreign, fetching: rates.isFetching, quoteDate: kept?.rateDate ?? quote?.date ?? date, marketRate, estimate, manual, book }
}

export type Conversion = ReturnType<typeof useConversion>
