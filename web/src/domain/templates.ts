import { z } from 'zod'
import { isISODate, today } from '@/lib/dates'
import { isCurrency, MAX_MINOR } from '@/lib/money'
import { anchors, blankCard, cadences, logics, modify, networks, perkFromSpec, perkIconIds, perkTypes, uid, type Card, type Perk, type PerkSpec, type Template, type Wallet } from './model'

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

/** Replaces the template with the same key, or appends it. */
export const upsertTemplate = (templates: Template[], t: Template) =>
  templates.some((x) => x.key === t.key) ? templates.map((x) => (x.key === t.key ? t : x)) : [...templates, t]

/** The template a card was added from or saved as, if the user still has it. */
export const linkedTemplate = (w: Pick<Wallet, 'templates'>, card: Card) => w.templates.find((t) => t.key === card.product)

/**
 * Saves a card as a template. A card linked to a template updates that one, so saving twice does not
 * make copies; the alias and sources stay, since a card has neither. Otherwise a new template is made
 * and the card linked to it.
 */
export function saveAsTemplate(w: Wallet, cardId: string): Wallet {
  const card = w.cards.find((c) => c.id === cardId)
  if (!card) return w
  const linked = linkedTemplate(w, card)
  const fresh = templateFromCard(card, w.perks)
  const t = linked ? { ...fresh, key: linked.key, alias: linked.alias, sources: linked.sources } : fresh
  return { ...w, templates: upsertTemplate(w.templates, t), cards: modify(w.cards, cardId, (c) => ({ ...c, product: t.key })) }
}

export function cardFromTemplate(t: Template): Card {
  return {
    ...blankCard(t.region, t.currencies[0]),
    bank: t.bank, name: t.name, network: t.network, currencies: t.currencies, fee: t.fee, feeNote: t.feeNote, product: t.key,
  }
}

/** Perks of a template attached to a new card. Card-year perks start on the card's anniversary. */
export function perksFromTemplate(t: Template, card: Card): Perk[] {
  return t.perks.map((spec) => perkFromSpec(spec, [card.id], (spec.anchor === 'card' && card.anniversary) || today()))
}

const minor = z.number().int().min(0).max(MAX_MINOR)
const date = z.string().refine((s) => s === '' || isISODate(s))
const code = z.string().refine(isCurrency, '不支持的币种代码，应为 CNY、USD 这类三位字母代码')
const cadence = z.enum(cadences)
const specSchema = z.object({
  type: z.enum(perkTypes),
  name: z.string().trim().min(1).max(240),
  icon: z.enum(perkIconIds),
  count: minor, unit: z.string().max(48), amount: minor, currency: code,
  logic: z.enum(logics), cadence, anchor: z.enum(anchors),
  cap: z.object({ count: minor, amount: minor, cadence }),
  auto: z.boolean(), waivesFee: z.boolean(), minSpend: minor, value: minor,
  notes: z.string().max(12000), source: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]),
  start: date, end: date,
}) satisfies z.ZodType<PerkSpec>
const templateSchema = z.object({
  key: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  bank: z.string().trim().min(1).max(180), name: z.string().trim().min(1).max(240), alias: z.string().max(360),
  region: z.string().length(2), network: z.enum(networks),
  currencies: z.array(code).min(1).max(12),
  fee: minor.nullable(), feeNote: z.string().max(600),
  sources: z.array(z.object({ label: z.string().min(1).max(400), url: z.url({ protocol: /^https?$/ }) })).max(100),
  perks: z.array(specSchema).max(100),
}) satisfies z.ZodType<Template>

/** Reads an exported template file. Keys are re-issued so imports never collide. */
export function parseTemplates(text: string): Template[] {
  const parsed = z.array(templateSchema).min(1).max(300).parse(JSON.parse(text))
  return parsed.map((t) => ({ ...t, key: 'user-' + uid() }))
}
