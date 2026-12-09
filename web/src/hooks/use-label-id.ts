import { createContext, useContext } from 'react'

/**
 * The id of the visible label a control sits under. `<label for>` names native inputs only, so the pickers'
 * popup triggers point `aria-labelledby` here instead; without it they would be announced by their value alone.
 */
export const LabelId = createContext<string | undefined>(undefined)
export const useLabelId = () => useContext(LabelId)
