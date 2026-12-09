import { useRouterState, type LinkProps } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'

export type Path = NonNullable<LinkProps['to']>
export type NavItem<To extends Path = Path> = { to: To; title: string; icon: LucideIcon }

/** Whether the current page is `to` or below it; `home` only matches itself, or every page would. */
export function useActive(home: string) {
  const path = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, '') || '/' })
  return (to: string) => (to === home ? path === to : path === to || path.startsWith(to + '/'))
}
