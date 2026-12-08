import type { ReactNode } from 'react'
import { Link, Outlet } from '@tanstack/react-router'
import { ShieldOff } from 'lucide-react'
import { AdminShell } from '@/components/admin-shell'
import { AppShell } from '@/components/app-shell'
import { EmptyState } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { LoginPage } from '@/features/login'
import { useAccount, type Account } from '@/lib/api'

/** Signed-in areas: a spinner while loading, a retry on errors, the sign-in page when signed out. */
function SignedIn({ children }: { children: (account: Account) => ReactNode }) {
  const account = useAccount()
  if (account.isPending)
    return (
      <div className="grid min-h-svh place-items-center">
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    )
  if (account.isError)
    return (
      <div className="grid min-h-svh place-items-center p-6 text-center">
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{account.error.message}</p>
          <Button variant="outline" onClick={() => void account.refetch()}>
            重新连接
          </Button>
        </div>
      </div>
    )
  if (!account.data) return <LoginPage />
  return children(account.data)
}

/** Everyone's cards, bills and perks. */
export function AppLayout() {
  return (
    <SignedIn>
      {(a) => (
        <AppShell email={a.email} admin={a.admin}>
          <Outlet />
        </AppShell>
      )}
    </SignedIn>
  )
}

/** The administrators' console, with its own navigation. */
export function AdminLayout() {
  return (
    <SignedIn>
      {(a) =>
        a.admin ? (
          <AdminShell email={a.email}>
            <Outlet />
          </AdminShell>
        ) : (
          <div className="grid min-h-svh place-items-center p-6">
            <EmptyState icon={ShieldOff} title="需要管理员权限" description="只有管理员可以进入管理后台。" className="w-full max-w-md">
              <Button render={<Link to="/" />}>返回卡组</Button>
            </EmptyState>
          </div>
        )
      }
    </SignedIn>
  )
}
