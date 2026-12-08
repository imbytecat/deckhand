import type { ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { ArrowLeft, Globe, LayoutDashboard, Mail, Users, type LucideIcon } from 'lucide-react'
import { UserMenu } from '@/components/app-shell'
import { LogoMark } from '@/components/logo'
import { Button } from '@/components/ui/button'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar'

type Page = { to: '/admin' | '/admin/users' | '/admin/site' | '/admin/mail'; title: string; icon: LucideIcon }
const pages: Page[] = [
  { to: '/admin', title: '概览', icon: LayoutDashboard },
  { to: '/admin/users', title: '用户', icon: Users },
  { to: '/admin/site', title: '站点', icon: Globe },
  { to: '/admin/mail', title: '邮件', icon: Mail },
]

function AdminSidebar({ email }: { email: string }) {
  const path = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, '') })
  const { setOpenMobile } = useSidebar()
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link to="/admin" onClick={() => setOpenMobile(false)} />} className="hover:bg-transparent">
              <span className="grid size-8 shrink-0 place-items-center group-data-[collapsible=icon]:size-4">
                <LogoMark className="size-7! text-foreground group-data-[collapsible=icon]:size-4!" />
              </span>
              <span className="grid leading-tight">
                <span className="font-semibold tracking-tight">Deckhand</span>
                <span className="text-xs text-muted-foreground">管理后台</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {pages.map(({ to, title, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton isActive={path === to} tooltip={title} render={<Link to={to} onClick={() => setOpenMobile(false)} />}>
                    <Icon />
                    <span>{title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <UserMenu email={email} admin />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

export function AdminShell({ email, children }: { email: string; children: ReactNode }) {
  return (
    <SidebarProvider>
      <AdminSidebar email={email} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 rounded-t-[inherit] border-b border-border/60 bg-background/80 px-4 backdrop-blur-xl md:px-6">
          <SidebarTrigger className="-ml-1" />
          <span className="text-sm font-medium md:hidden">管理后台</span>
          <Button size="sm" variant="ghost" className="ml-auto" render={<Link to="/" />}>
            <ArrowLeft />
            返回卡组
          </Button>
        </header>
        <div className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-12 md:px-8 md:pt-8">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}
