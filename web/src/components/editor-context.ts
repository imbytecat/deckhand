import { createContext, use } from 'react'
import type { Bill, Card, Expense, Perk, PerkType, Person, Settlement, Sim, SimLog, SimLogKind, Template } from '@/domain/model'

export type Editor =
  | { kind: 'card'; card?: Card; template?: Template; onSaved?: (card: Card) => void }
  | { kind: 'perk'; perk?: Perk; cardId?: string; type?: PerkType }
  | { kind: 'use'; perk: Perk }
  | { kind: 'expense'; expense?: Expense; cardId?: string }
  | { kind: 'bill'; bill?: Bill; cardId?: string; statement?: string }
  | { kind: 'fee'; card: Card; date: string }
  | { kind: 'template'; template?: Template }
  | { kind: 'person'; person?: Person }
  | { kind: 'settlement'; settlement?: Settlement; personId?: string }
  | { kind: 'link'; person: Person }
  | { kind: 'sim'; sim?: Sim; onSaved?: (sim: Sim) => void }
  | { kind: 'simlog'; sim: Sim; log?: SimLog; logKind?: SimLogKind }

type Open = (e: Editor) => void
export const EditorContext = createContext<{ open: Open; showPerk: (id: string) => void }>({ open: () => {}, showPerk: () => {} })
/** Opens a form dialog from anywhere inside the app shell. */
export const useEditor = () => use(EditorContext).open
/** Opens the perk detail sheet. */
export const usePerkSheet = () => use(EditorContext).showPerk
