import type { ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { CardSim, Ellipsis, Gift, HandCoins, LayoutDashboard, Plus, ReceiptText, Settings, ShoppingBag, WalletCards } from 'lucide-react'
import { useEditor } from '@/components/editor-context'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { agenda } from '@/domain/agenda'
import type { Wallet } from '@/domain/model'
import { keepState, urgent } from '@/domain/sims'
import { useShowSplit, useWallet } from '@/lib/api'
import { daysUntil } from '@/lib/dates'
import { cn } from 'cn'
import { EditorProvider } from './editors'
import { useActive, type NavItem } from './nav'
import { NavSidebar, Shell, type Badge } from './shell'

type Path = '/' | '/cards' | '/sims' | '/perks' | '/expenses' | '/bills' | '/split'
const pages: NavItem<Path>[] = [
  { to: '/', title: '总览', icon: LayoutDashboard },
  { to: '/cards', title: '信用卡', icon: WalletCards },
  { to: '/sims', title: '手机卡', icon: CardSim },
  { to: '/perks', title: '权益', icon: Gift },
  { to: '/expenses', title: '消费', icon: ShoppingBag },
  { to: '/bills', title: '账单', icon: ReceiptText },
]
const splitPage: NavItem<Path> = { to: '/split', title: '分账', icon: HandCoins }

/** Numbers that need something done this week. */
const urgentSims = (w: Wallet) => w.sims.filter((s) => urgent(keepState(s))).length
const count = (n: number, what: string): Badge => ({ count: n, label: `${n} ${what}` })

function AppSidebar() {
  const wallet = useWallet()
  const showSplit = useShowSplit()
  const active = useActive('/')
  const { setOpenMobile } = useSidebar()
  return (
    <NavSidebar
      home="/"
      brand={
        <span className="font-semibold tracking-tight">
          Deckhand <span className="font-normal text-muted-foreground">卡组</span>
        </span>
      }
      items={showSplit ? [...pages, splitPage] : pages}
      badges={{
        '/': count(agenda(wallet).filter((a) => a.tone === 'danger' || a.tone === 'warn').length, '件待办需要尽快处理'),
        '/sims': count(urgentSims(wallet), '张手机卡 7 天内要保号'),
        '/bills': count(wallet.bills.filter((b) => !b.paid).length, '笔账单未还清'),
      }}
      footer={
        <SidebarMenuItem>
          <SidebarMenuButton isActive={active('/settings')} tooltip="设置" render={<Link to="/settings" onClick={() => setOpenMobile(false)} />}>
            <Settings />
            <span>设置</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      }
    />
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
      {sim ? '添加手机卡记录' : wallet.cards.length ? '记一笔消费' : '添加信用卡'}
    </Button>
  )
}

/** Phones get the four everyday pages; “更多” opens the full sidebar (expenses, bills, split, settings, sign-out). */
const tabs: Path[] = ['/', '/cards', '/sims', '/perks']

function TabBar() {
  const active = useActive('/')
  const { setOpenMobile } = useSidebar()
  const wallet = useWallet()
  const nav = pages.filter((p) => tabs.includes(p.to))
  const elsewhere = !tabs.some((t) => active(t))
  const attention = wallet.bills.some((b) => !b.paid && daysUntil(b.due) <= 3)
  const dots: Partial<Record<Path, string>> = urgentSims(wallet) > 0 ? { '/sims': '有手机卡 7 天内要保号' } : {}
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
            {dots[to] && (
              <>
                <span aria-hidden className="absolute top-1.5 left-1/2 ml-2 size-2 rounded-full bg-destructive" />
                <span className="sr-only">（{dots[to]}）</span>
              </>
            )}
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setOpenMobile(true)}
          className={cn('relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground', elsewhere && 'text-foreground')}
        >
          <Ellipsis className={cn('size-5', elsewhere && 'stroke-[2.2]')} />
          更多
          {attention && (
            <>
              <span aria-hidden className="absolute top-1.5 left-1/2 ml-2 size-2 rounded-full bg-destructive" />
              <span className="sr-only">（有账单 3 天内到期）</span>
            </>
          )}
        </button>
      </div>
    </nav>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <EditorProvider>
      <Shell
        sidebar={<AppSidebar />}
        header={
          <>
            <SidebarTrigger className="-ml-1 hidden md:inline-flex" />
            <Logo className="md:hidden" />
            <div className="ml-auto flex items-center gap-2">
              <QuickAdd />
            </div>
          </>
        }
        contentClassName="max-w-6xl pb-28 md:pb-12"
        after={<TabBar />}
      >
        {children}
      </Shell>
    </EditorProvider>
  )
}
