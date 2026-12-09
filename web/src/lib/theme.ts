import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark' | 'system'

// `public/theme.js` reads the same key to set the class before the first paint.
const key = 'theme'
const dark = matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function read(): Theme {
  const saved = localStorage.getItem(key)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

function apply() {
  const theme = read()
  const isDark = theme === 'dark' || (theme === 'system' && dark.matches)
  document.documentElement.classList.toggle('dark', isDark)
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light'
  listeners.forEach((notify) => notify())
}

dark.addEventListener('change', apply)
// Another tab changed the choice.
addEventListener('storage', (e) => e.key === key && apply())
apply()

function setTheme(theme: Theme) {
  if (theme === 'system') localStorage.removeItem(key)
  else localStorage.setItem(key, theme)
  apply()
}

/** The chosen theme (`system` follows the device) and a way to change it. */
export function useTheme() {
  const theme = useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    read,
  )
  return { theme, setTheme }
}
