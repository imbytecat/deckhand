import type { ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeft, CardSim, ChevronsUpDown, Ellipsis, Gift, HandCoins, LayoutDashboard, LogOut, Monitor, Moon, Plus, ReceiptText, Settings,
  ShieldCheck, ShoppingBag, Sun, WalletCards, type LucideIcon,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { useEditor } from '@/components/editor-context'
import { Logo, LogoMark } from '@/components/logo'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar'
import { agenda } from '@/domain/agenda'
import { keepState, urgent } from '@/domain/sims'
import { useAuth, useSharedWithMe, useWallet } from '@/lib/api'
import { daysUntil } from '@/lib/dates'
import { cn } from '@/lib/utils'
import { EditorProvider } from './editors'

type NavItem = { to: '/' | '/cards' | '/sims' | '/perks' | '/expenses' | '/bills' | '/split'; title: string; icon: LucideIcon }
const pages: NavItem[] = [
  { to: '/', title: '总览', icon: LayoutDashboard },
  { to: '/cards', title: '信用卡', icon: WalletCards },
  { to: '/sims', title: '手机卡', icon: CardSim },
  { to: '/perks', title: '权益', icon: Gift },
  { to: '/expenses', title: '消费', icon: ShoppingBag },
  { to: '/bills', title: '账单', icon: ReceiptText },
]
const splitPage: NavItem = { to: '/split', title: '分账', icon: HandCoins }
/** The split page shows up when you turn the feature on, or when someone shares their ledger with you. */
function useNav() {
  const wallet = useWallet()
  const incoming = useSharedWithMe()
  const others = incoming.data?.length ?? 0
  return [...pages, ...(wallet.split.enabled || others ? [splitPage] : [])]
}

/** Open numbers to act on this week. */
function useUrgentSims() {
  const wallet = useWallet()
  return wallet.sims.filter((s) => urgent(keepState(s))).length
}

function useActive() {
  const path = useRouterState({ select: (s) => s.location.pathname })
  return (to: string) => (to === '/' ? path === '/' : path === to || path.startsWith(to + '/'))
}

/** Account menu shared by the app and the admin console; administrators switch between the two here. */
export function UserMenu({ email, admin }: { email: string; admin: boolean }) {
  const { signOut } = useAuth()
  const { theme = 'system', setTheme } = useTheme()
  const { isMobile, setOpenMobile } = useSidebar()
  const inAdmin = useRouterState({ select: (s) => s.location.pathname.startsWith('/admin') })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent" />}
      >
        <Avatar className="size-8 rounded-lg">
          <AvatarFallback className="rounded-lg bg-primary text-primary-foreground">{email[0]?.toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="grid flex-1 text-left text-sm leading-tight">
          <span className="truncate font-medium">我的卡组</span>
          <span className="truncate text-xs text-muted-foreground">{email}</span>
        </span>
        <ChevronsUpDown className="ml-auto size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side={isMobile ? 'bottom' : 'right'} align="end" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{email}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {admin && (
          <DropdownMenuItem render={<Link to={inAdmin ? '/' : '/admin'} onClick={() => setOpenMobile(false)} />}>
            {inAdmin ? <ArrowLeft /> : <ShieldCheck />}
            {inAdmin ? '返回卡组' : '管理后台'}
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            {theme === 'dark' ? <Moon /> : theme === 'light' ? <Sun /> : <Monitor />}
            外观
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as string)}>
              <DropdownMenuRadioItem value="light">浅色</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">深色</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">跟随系统</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => signOut.mutate()}>
          <LogOut />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function AppSidebar({ email, admin }: { email: string; admin: boolean }) {
  const wallet = useWallet()
  const nav = useNav()
  const active = useActive()
  const { setOpenMobile } = useSidebar()
  const badges: Partial<Record<NavItem['to'], number>> = {
    '/': agenda(wallet).filter((a) => a.tone === 'danger' || a.tone === 'warn').length,
    '/sims': useUrgentSims(),
    '/bills': wallet.bills.filter((b) => !b.paid).length,
  }
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link to="/" onClick={() => setOpenMobile(false)} />} className="hover:bg-transparent">
              <span className="grid size-8 shrink-0 place-items-center group-data-[collapsible=icon]:size-4">
                <LogoMark className="size-7! text-foreground group-data-[collapsible=icon]:size-4!" />
              </span>
              <span className="font-semibold tracking-tight">
                Deckhand <span className="font-normal text-muted-foreground">卡组</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map(({ to, title, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton
                    isActive={active(to)}
                    tooltip={title}
                    render={<Link to={to} onClick={() => setOpenMobile(false)} />}
                  >
                    <Icon />
                    <span>{title}</span>
                  </SidebarMenuButton>
                  {!!badges[to] && <SidebarMenuBadge>{badges[to]}</SidebarMenuBadge>}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={active('/settings')} tooltip="设置" render={<Link to="/settings" onClick={() => setOpenMobile(false)} />}>
              <Settings />
              <span>设置</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <UserMenu email={email} admin={admin} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

function QuickAdd() {
  const open = useEditor()
  const wallet = useWallet()
  const path = useRouterState({ select: (s) => s.location.pathname })
  if (path === '/expenses' || path === '/sims') return null // the page has its own button
  // On a number's page, an entry belongs to that number.
  const sim = path.startsWith('/sims/') ? wallet.sims.find((s) => path === '/sims/' + s.id) : undefined
  return (
    <Button size="sm" onClick={() => open(sim ? { kind: 'simlog', sim } : wallet.cards.length ? { kind: 'expense' } : { kind: 'card' })}>
      <Plus />
      {sim || wallet.cards.length ? '记一笔' : '添加信用卡'}
    </Button>
  )
}

/** Phones get the four everyday pages; “更多” opens the full sidebar (expenses, bills, split, settings, sign-out). */
const tabs: NavItem['to'][] = ['/', '/cards', '/sims', '/perks']

function TabBar() {
  const active = useActive()
  const { setOpenMobile } = useSidebar()
  const wallet = useWallet()
  const nav = pages.filter((p) => tabs.includes(p.to))
  const elsewhere = !tabs.some((t) => active(t))
  const attention = wallet.bills.some((b) => !b.paid && daysUntil(b.due) <= 3)
  const dots: Partial<Record<NavItem['to'], boolean>> = { '/sims': useUrgentSims() > 0 }
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      <div className="grid grid-cols-5">
        {nav.map(({ to, title, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className={cn(
              'relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground transition-colors',
              active(to) && 'text-foreground',
            )}
          >
            <Icon className={cn('size-5', active(to) && 'stroke-[2.2]')} />
            {title}
            {dots[to] && <span className="absolute top-1.5 left-1/2 ml-2 size-2 rounded-full bg-destructive" />}
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setOpenMobile(true)}
          className={cn('relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground', elsewhere && 'text-foreground')}
        >
          <Ellipsis className={cn('size-5', elsewhere && 'stroke-[2.2]')} />
          更多
          {attention && <span className="absolute top-1.5 left-1/2 ml-2 size-2 rounded-full bg-destructive" />}
        </button>
      </div>
    </nav>
  )
}

export function AppShell({ email, admin, children }: { email: string; admin: boolean; children: ReactNode }) {
  return (
    <EditorProvider>
      <SidebarProvider>
        <AppSidebar email={email} admin={admin} />
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 rounded-t-[inherit] border-b border-border/60 bg-background/80 px-4 backdrop-blur-xl md:px-6">
            <SidebarTrigger className="-ml-1 hidden md:inline-flex" />
            <Logo className="md:hidden" />
            <div className="ml-auto flex items-center gap-2">
              <QuickAdd />
            </div>
          </header>
          <div className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 md:px-8 md:pt-8 md:pb-12">{children}</div>
        </SidebarInset>
        <TabBar />
      </SidebarProvider>
    </EditorProvider>
  )
}
