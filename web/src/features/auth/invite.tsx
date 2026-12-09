import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { HandCoins, Link2Off } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAccount, useAuth, useInvite, useLinkActions } from '@/lib/api'
import { AuthFrame } from './frame'
import { SignInForm } from './login'

/** Opened from a split invite link; works signed out, and lets the holder sign up even when registration is closed. */
export function InvitePage() {
  const { token } = useParams({ from: '/invite/$token' })
  const info = useInvite(token)
  const account = useAccount()
  const { accept } = useLinkActions()
  const { signOut } = useAuth()
  const navigate = useNavigate()

  if (info.isPending || account.isPending)
    return (
      <AuthFrame>
        <Spinner className="size-6 text-muted-foreground" />
      </AuthFrame>
    )
  if (info.isError)
    return (
      <AuthFrame>
        <div className="w-full max-w-sm space-y-6">
          <span className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <Link2Off className="size-6" />
          </span>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">邀请链接不可用</h1>
            <p className="text-sm text-muted-foreground">{info.error.message}</p>
          </div>
          <Button variant="outline" render={<Link to="/" />}>
            打开 Deckhand 首页
          </Button>
        </div>
      </AuthFrame>
    )
  const { owner } = info.data
  return (
    <AuthFrame>
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-info/10 text-info">
            <HandCoins className="size-5" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight break-all">{owner} 邀请你查看分账</h1>
          <p className="text-sm text-muted-foreground">接受后，你可以在自己的账户里查看 TA 划给你的消费、你的还款和待还金额；TA 看不到你的其他数据。</p>
        </div>
        {account.data ? (
          <div className="space-y-3">
            {accept.error && <p className="text-sm text-destructive">{accept.error.message}</p>}
            <Button
              size="lg"
              className="w-full"
              disabled={accept.isPending}
              onClick={() =>
                accept.mutate(token, {
                  onSuccess: () => {
                    toast.success('已接受邀请，可以在「分账」里查看')
                    void navigate({ to: '/split', replace: true })
                  },
                })
              }
            >
              {accept.isPending && <Spinner />}
              用 {account.data.email} 接受邀请
            </Button>
            <Button variant="ghost" className="w-full text-muted-foreground" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
              退出并换个账户
            </Button>
          </div>
        ) : (
          <SignInForm invite={token} />
        )}
      </div>
    </AuthFrame>
  )
}
