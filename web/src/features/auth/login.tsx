import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, MailCheck } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, usePasswordReset, usePublicConfig } from '@/lib/api'
import { passwordSchema } from '@/lib/password'
import { AuthFrame } from './frame'

const schema = z.object({
  email: z.email('邮箱格式不对，请输入类似 you@example.com 的地址'),
  password: passwordSchema,
})

function ForgotForm({ email: initial, onBack }: { email: string; onBack: () => void }) {
  const config = usePublicConfig()
  const mail = config.data?.mail
  const { forgot } = usePasswordReset()
  const [email, setEmail] = useState(initial)
  const valid = z.email().safeParse(email.trim()).success
  return (
    <div className="w-full max-w-sm space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">找回密码</h1>
        <p className="text-sm text-muted-foreground">{mail ? '我们会把重置链接发到你的邮箱。' : '这个站点还没有配置发邮件。'}</p>
      </div>
      {config.isPending ? (
        <Spinner className="text-muted-foreground" />
      ) : !mail ? (
        <div className="space-y-3 rounded-2xl bg-muted/60 p-4 text-sm leading-relaxed text-muted-foreground">
          <p>请联系管理员，在管理后台为你生成重置链接，打开链接设置新密码。</p>
          <p>
            管理员自己忘了密码，可以在服务器上运行 <code className="font-mono text-xs text-foreground">deckhand reset-password 邮箱</code>，打开它给出的链接。
          </p>
        </div>
      ) : forgot.isSuccess ? (
        <div className="flex gap-3 rounded-2xl bg-muted/60 p-4 text-sm leading-relaxed">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-success" />
          <p className="text-muted-foreground">
            如果 <span className="font-medium text-foreground">{email.trim()}</span> 注册过，重置链接已经发出，1 小时内有效。没收到的话，看看垃圾邮件。
          </p>
        </div>
      ) : (
        <form
          className="space-y-6"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) forgot.mutate(email.trim())
          }}
        >
          <Field>
            <FieldLabel htmlFor="forgot-email">邮箱</FieldLabel>
            <Input id="forgot-email" type="email" autoComplete="email" autoFocus placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {forgot.error && <p className="text-sm text-destructive">{forgot.error.message}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={!valid || forgot.isPending}>
            {forgot.isPending && <Spinner />}
            发送重置链接
          </Button>
        </form>
      )}
      <Button type="button" variant="ghost" className="-ml-3 text-muted-foreground" onClick={onBack}>
        <ArrowLeft />
        返回登录
      </Button>
    </div>
  )
}

/**
 * Sign in or sign up. `setup` creates the very first account (the administrator); `invite` carries a
 * split invite token, which allows signing up while public registration is closed.
 */
export function SignInForm({ onForgot, setup, invite }: { onForgot?: (email: string) => void; setup?: boolean; invite?: string }) {
  const config = usePublicConfig()
  const canRegister = !!invite || !!config.data?.registration
  const [chosen, setMode] = useState<'login' | 'register'>('login')
  const mode = setup ? 'register' : canRegister ? chosen : 'login'
  const { signIn } = useAuth()
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })
  const submit = form.handleSubmit((v) => signIn.mutate({ mode, ...v, invite }))
  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-6" noValidate>
      {!invite && (
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">{setup ? '创建管理员账户' : mode === 'login' ? '欢迎回来' : '创建账户'}</h1>
          <p className="text-sm text-muted-foreground">
            {setup ? '这是这个站点的第一个账户，会成为管理员。之后可以在管理后台添加其他人。' : '集中管理信用卡和手机卡：账单、年费、权益和手机卡保号。'}
          </p>
        </div>
      )}
      {!setup && canRegister && (
        <Tabs
          value={mode}
          onValueChange={(v) => {
            setMode(v as typeof mode)
            signIn.reset()
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="login">登录</TabsTrigger>
            <TabsTrigger value="register">注册</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      <FieldGroup>
        <Field data-invalid={!!form.formState.errors.email}>
          <FieldLabel htmlFor="email">邮箱</FieldLabel>
          <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" {...form.register('email')} />
          <FieldError errors={[form.formState.errors.email]} />
        </Field>
        <Field data-invalid={!!form.formState.errors.password}>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="password">密码</FieldLabel>
            {mode === 'login' && onForgot && (
              <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => onForgot(form.getValues('email'))}>
                忘记密码？
              </button>
            )}
          </div>
          <Input
            id="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            placeholder="至少 8 个字符"
            {...form.register('password')}
          />
          <FieldError errors={[form.formState.errors.password]} />
        </Field>
      </FieldGroup>
      {signIn.error && <p className="text-sm text-destructive">{signIn.error.message}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={signIn.isPending}>
        {signIn.isPending && <Spinner />}
        {setup ? '创建并登录' : mode === 'login' ? '登录' : '注册并登录'}
      </Button>
      {!setup && !canRegister && config.data && (
        <p className="text-center text-xs text-muted-foreground">没有账户？请向管理员申请，或打开别人发给你的分账邀请链接。</p>
      )}
    </form>
  )
}

export function LoginPage() {
  const config = usePublicConfig()
  const [forgot, setForgot] = useState<string | null>(null)
  return (
    <AuthFrame>
      {config.isPending ? (
        <Spinner className="size-6 text-muted-foreground" />
      ) : config.data?.setup ? (
        <SignInForm setup />
      ) : forgot === null ? (
        <SignInForm onForgot={setForgot} />
      ) : (
        <ForgotForm email={forgot} onBack={() => setForgot(null)} />
      )}
    </AuthFrame>
  )
}
