import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { LogoMark } from '@/components/logo'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useSidebar,
} from '@/components/ui/sidebar'
import { cn } from 'cn'
import { useActive, type NavItem, type Path } from './nav'
import { UserMenu } from './user-menu'

/** A count shown beside a page, with what it counts for screen readers and the collapsed sidebar's tooltip. */
export type Badge = { count: number; label: string }

/** The sidebar of both shells: the brand, the pages with optional badges, then the account menu. */
export function NavSidebar<To extends Path>({
  home, brand, items, badges = {}, footer,
}: { home: To; brand: ReactNode; items: NavItem<To>[]; badges?: Partial<Record<To, Badge>>; footer?: ReactNode }) {
  const active = useActive(home)
  const { setOpenMobile } = useSidebar()
  const close = () => setOpenMobile(false)
  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link to={home} onClick={close} />} className="hover:bg-transparent">
              {/* Collapsed to icons, the mark lines up with the page icons below and the name is left to screen readers. */}
              <span className="grid size-8 shrink-0 place-items-center">
                <LogoMark className="size-7! text-foreground group-data-[collapsible=icon]:size-4!" />
              </span>
              <span className="group-data-[collapsible=icon]:sr-only">{brand}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map(({ to, title, icon: Icon }) => {
                const badge = badges[to]?.count ? badges[to] : undefined
                return (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton isActive={active(to)} tooltip={badge ? `${title}：${badge.label}` : title} render={<Link to={to} onClick={close} />}>
                      <Icon />
                      <span>{title}</span>
                    </SidebarMenuButton>
                    {badge && (
                      <SidebarMenuBadge>
                        <span aria-hidden>{badge.count}</span>
                        <span className="sr-only">{badge.label}</span>
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          {footer}
          <SidebarMenuItem>
            <UserMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

/** The page frame of both shells: the sidebar, a sticky top bar holding `header`, and the page. */
export function Shell({
  sidebar, header, contentClassName, children, after,
}: { sidebar: ReactNode; header: ReactNode; contentClassName?: string; children: ReactNode; after?: ReactNode }) {
  return (
    <SidebarProvider>
      {sidebar}
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 rounded-t-[inherit] border-b border-border/60 bg-background/80 px-4 backdrop-blur-xl md:px-6">
          {header}
        </header>
        <div className={cn('mx-auto w-full flex-1 px-4 pt-6 md:px-8 md:pt-8', contentClassName)}>{children}</div>
      </SidebarInset>
      {after}
    </SidebarProvider>
  )
}
