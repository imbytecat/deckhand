import { useState } from 'react'
import type { Card } from '@/domain/model'

/**
 * Which card an expense is charged to, which of its accounts it lands in, and the billed amount typed for it.
 * `from` is the currency spent; with no better choice the expense lands in the account of the same currency.
 * Changing the card or the account clears the billed amount, which belongs to the old choice.
 * `cards` may be empty only if the caller never uses `card`.
 */
export function useChargeTarget(cards: Card[], initial: { cardId: string; to: string; actual: string }, from: string) {
  const [cardId, setCardId] = useState(initial.cardId)
  const [chosenTo, setChosenTo] = useState(initial.to)
  const [actual, setActual] = useState(initial.actual)
  const card: Card | undefined = cards.find((c) => c.id === cardId) ?? cards[0]
  const accounts = card?.currencies ?? []
  const to = accounts.includes(chosenTo) ? chosenTo : accounts.includes(from) ? from : (accounts[0] ?? from)
  return {
    card,
    to,
    actual,
    setActual,
    setCard: (id: string) => {
      setCardId(id)
      setChosenTo('')
      setActual('')
    },
    setTo: (code: string) => {
      setChosenTo(code)
      setActual('')
    },
  }
}
