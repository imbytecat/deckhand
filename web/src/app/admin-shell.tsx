import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, Globe, LayoutDashboard, Mail, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarTrigger } from '@/components/ui/sidebar'
import type { NavItem } from './nav'
import { NavSidebar, Shell } from './shell'

const pages: NavItem<'/admin' | '/admin/users' | '/admin/site' | '/admin/mail'>[] = [
  { to: '/admin', title: '概览', icon: LayoutDashboard },
  { to: '/admin/users', title: '用户', icon: Users },
  { to: '/admin/site', title: '站点', icon: Globe },
  { to: '/admin/mail', title: '邮件', icon: Mail },
]

const brand = (
  <span className="grid leading-tight">
    <span className="font-semibold tracking-tight">Deckhand</span>
    <span className="text-xs text-muted-foreground">管理后台</span>
  </span>
)

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <Shell
      sidebar={<NavSidebar home="/admin" brand={brand} items={pages} />}
      header={
        <>
          <SidebarTrigger className="-ml-1" />
          <span className="text-sm font-medium md:hidden">管理后台</span>
          <Button size="sm" variant="ghost" className="ml-auto" render={<Link to="/" />}>
            <ArrowLeft />
            返回总览
          </Button>
        </>
      }
      contentClassName="max-w-5xl pb-12"
    >
      {children}
    </Shell>
  )
}
