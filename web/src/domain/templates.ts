import { z } from 'zod'
import { isISODate, today } from '@/lib/dates'
import { isCurrency, MAX_MINOR } from '@/lib/money'
import { blankCard, networks, perkFromSpec, uid, type Card, type Perk, type PerkSpec, type Template } from './model'

export function blankTemplate(): Template {
  return {
    key: 'user-' + uid(), bank: '', name: '', alias: '', region: 'CN', network: 'UnionPay', currencies: ['CNY'],
    fee: null, feeNote: '', sources: [], perks: [],
  }
}

const specOf = ({ id: _id, cardIds: _c, excluded: _e, logs: _l, ...spec }: Perk): PerkSpec => ({ ...spec, start: '', end: '' })

export function templateFromCard(card: Card, perks: Perk[]): Template {
  return {
    ...blankTemplate(),
    bank: card.bank, name: card.name, region: card.region, network: card.network, currencies: card.currencies,
    fee: card.fee, feeNote: card.feeNote,
    perks: perks.filter((p) => p.cardIds.includes(card.id)).map(specOf).filter((p) => card.currencies.includes(p.currency)),
  }
}

export function cardFromTemplate(t: Template): Card {
  return {
    ...blankCard(t.region, t.currencies[0]),
    bank: t.bank, name: t.name, network: t.network, currencies: t.currencies, fee: t.fee, feeNote: t.feeNote, product: t.key,
  }
}

/** Perks of a template attached to a new card. Card-year perks start on the card's anniversary. */
export function perksFromTemplate(t: Template, card: Card): Perk[] {
  return t.perks.map((spec) => perkFromSpec(spec, [card.id], spec.start || (spec.anchor === 'card' && card.anniversary) || today()))
}

const minor = z.number().int().min(0).max(MAX_MINOR)
const date = z.string().refine((s) => s === '' || isISODate(s))
const code = z.string().refine(isCurrency, '不支持的币种')
const cadence = z.enum(['none', 'month', 'quarter', 'half', 'year'])
const specSchema = z.object({
  type: z.enum(['quota', 'goal', 'info']),
  name: z.string().trim().min(1).max(240),
  icon: z.enum(['lounge', 'flight', 'hotel', 'dining', 'ride', 'travel', 'insurance', 'health', 'gift', 'cashback', 'points', 'fee', 'shopping', 'other']),
  count: minor, unit: z.string().max(48), amount: minor, currency: code,
  logic: z.enum(['any', 'all']), cadence, anchor: z.enum(['calendar', 'card']),
  cap: z.object({ count: minor, amount: minor, cadence }),
  auto: z.boolean(), waivesFee: z.boolean(), minSpend: minor, value: minor,
  notes: z.string().max(12000), source: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]),
  start: date, end: date,
})
const templateSchema = z.object({
  key: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  bank: z.string().trim().min(1).max(180), name: z.string().trim().min(1).max(240), alias: z.string().max(360),
  region: z.string().length(2), network: z.enum(networks),
  currencies: z.array(code).min(1).max(12),
  fee: minor.nullable(), feeNote: z.string().max(600),
  sources: z.array(z.object({ label: z.string().min(1).max(400), url: z.url({ protocol: /^https?$/ }) })).max(100),
  perks: z.array(specSchema).max(100),
})

/** Reads an exported template file. Keys are re-issued so imports never collide. */
export function parseTemplates(text: string): Template[] {
  const parsed = z.array(templateSchema).min(1).max(300).parse(JSON.parse(text))
  return parsed.map((t) => ({ ...t, key: 'user-' + uid() }))
}
