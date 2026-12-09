import { useState } from 'react'
import { useNavigate, useParams } from '@tanstack/react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { usePasswordReset } from '@/lib/api'
import { passwordOk, passwordSchema } from '@/lib/password'
import { AuthFrame } from './frame'

/** Opened from the reset email; works whether or not this browser is signed in. */
export function ResetPage() {
  const { token } = useParams({ from: '/reset/$token' })
  const navigate = useNavigate()
  const { reset } = usePasswordReset()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const mismatch = again !== '' && again !== password
  const problem = password === '' ? undefined : passwordSchema.safeParse(password).error?.issues[0].message
  return (
    <AuthFrame>
      <form
        className="w-full max-w-sm space-y-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          reset.mutate(
            { token, password },
            {
              onSuccess: () => {
                toast.success('密码已更新，已为你登录')
                void navigate({ to: '/', replace: true })
              },
            },
          )
        }}
      >
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">设置新密码</h1>
          <p className="text-sm text-muted-foreground">设置后会直接登录，其他设备上的登录会失效。</p>
        </div>
        <FieldGroup>
          <Field data-invalid={!!problem || undefined}>
            <FieldLabel htmlFor="reset-password">新密码</FieldLabel>
            <Input id="reset-password" type="password" autoComplete="new-password" autoFocus placeholder="至少 8 个字符" value={password} onChange={(e) => setPassword(e.target.value)} />
            {problem && <FieldError>{problem}</FieldError>}
          </Field>
          <Field data-invalid={mismatch || undefined}>
            <FieldLabel htmlFor="reset-again">确认新密码</FieldLabel>
            <Input id="reset-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            {mismatch && <FieldError>「确认新密码」和「新密码」不一致，请重新输入</FieldError>}
          </Field>
        </FieldGroup>
        {reset.error && <p className="text-sm text-destructive">{reset.error.message}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={!passwordOk(password) || password !== again || reset.isPending}>
          {reset.isPending && <Spinner />}
          保存并登录
        </Button>
        <Button type="button" variant="ghost" className="-ml-3 text-muted-foreground" onClick={() => void navigate({ to: '/', replace: true })}>
          返回登录
        </Button>
      </form>
    </AuthFrame>
  )
}
