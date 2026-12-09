import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useAccount, useAccountActions } from '@/lib/api'
import { passwordOk } from '@/lib/password'

export function ChangePassword() {
  const { changePassword } = useAccountActions()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const mismatch = again !== '' && again !== next
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        修改密码
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(o) => {
          if (o) return
          setCurrent('')
          setNext('')
          setAgain('')
          changePassword.reset()
        }}
      >
        <DialogContent>
          <form
            className="space-y-6"
            onSubmit={(e) => {
              e.preventDefault()
              changePassword.mutate({ current, next }, { onSuccess: () => setOpen(false) })
            }}
          >
            <DialogHeader>
              <DialogTitle>修改密码</DialogTitle>
              <DialogDescription>修改后，其他设备上的登录会失效，需要用新密码重新登录。</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="pw-current">当前密码</FieldLabel>
                <Input id="pw-current" type="password" placeholder="现在使用的密码" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="pw-next">新密码</FieldLabel>
                <Input id="pw-next" type="password" autoComplete="new-password" placeholder="至少 8 个字符，可含汉字" value={next} onChange={(e) => setNext(e.target.value)} />
              </Field>
              <Field data-invalid={mismatch || undefined}>
                <FieldLabel htmlFor="pw-again">确认新密码</FieldLabel>
                <Input id="pw-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
                {mismatch && <FieldError>「确认新密码」和「新密码」不一致，请重新输入</FieldError>}
              </Field>
            </FieldGroup>
            {changePassword.error && <p className="text-sm text-destructive">{changePassword.error.message}</p>}
            <DialogFooter>
              <Button type="submit" disabled={!current || !passwordOk(next) || next !== again || changePassword.isPending}>
                {changePassword.isPending && <Spinner />}
                修改密码
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function DeleteAccount() {
  const { deleteAccount } = useAccountActions()
  const admin = useAccount().data?.admin
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  return (
    <>
      <Button size="sm" variant="destructive" onClick={() => setOpen(true)}>
        删除账户
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(o) => {
          if (o) return
          setPassword('')
          deleteAccount.reset()
        }}
      >
        <DialogContent>
          <form
            className="space-y-6"
            onSubmit={(e) => {
              e.preventDefault()
              deleteAccount.mutate(password)
            }}
          >
            <DialogHeader>
              <DialogTitle>删除账户</DialogTitle>
              <DialogDescription>
                会永久删除你的信用卡、手机卡、账单、消费、权益、模板、API 密钥和分账关联，无法恢复。
                {admin && ' 你是管理员：如果这是站点上唯一的账户，删除后站点会回到初始状态，下一个打开网站的人可以创建管理员账户。'}
              </DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="delete-password">当前密码（用于确认删除）</FieldLabel>
              <Input id="delete-password" type="password" placeholder="输入当前登录密码" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {deleteAccount.error && <p className="text-sm text-destructive">{deleteAccount.error.message}</p>}
            <DialogFooter>
              <Button type="submit" variant="destructive" disabled={!password || deleteAccount.isPending}>
                {deleteAccount.isPending && <Spinner />}
                永久删除账户
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
