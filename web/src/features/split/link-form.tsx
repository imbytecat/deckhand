import { useState } from 'react'
import { Clock, Link2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmButton } from '@/components/confirm-button'
import { FormBody, FormField } from '@/components/form'
import { OneTimeLinkBox } from '@/components/one-time-link'
import { PersonAvatar } from '@/components/person-avatar'
import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import type { Person } from '@/domain/model'
import { linkURL, useLinkActions, usePublicConfig, useSplitLinks, type LinkState, type OneTimeLink } from '@/lib/api'
import { formatShort, fromUnix } from '@/lib/dates'

function status(link?: LinkState) {
  if (!link) return '还没有关联账号'
  if (link.accepted) return `已关联账号 ${link.member}`
  if (link.expires) return `已发出邀请，等待对方接受（${formatShort(fromUnix(link.expires))}前有效）`
  return '邀请链接已过期，可以重新生成'
}

/**
 * Links a person in your split ledger to their own account through a one-time invite link.
 * The link is the proof, so it works the same whether or not email is set up.
 */
export function LinkForm({ person, onDone }: { person: Person; onDone: () => void }) {
  const links = useSplitLinks()
  const mail = usePublicConfig().data?.mail
  const { invite, unlink } = useLinkActions()
  const link = links.data?.find((l) => l.personId === person.id)
  const [email, setEmail] = useState('')
  const [issued, setIssued] = useState<(OneTimeLink & { email: string }) | null>(null)

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        invite.mutate({ personId: person.id, email: email.trim() }, { onSuccess: setIssued })
      }}
    >
      <FormBody>
        <div className="flex items-center gap-3 rounded-2xl bg-muted/50 p-4">
          <PersonAvatar person={person} className="size-10 text-base" />
          <div className="min-w-0 text-sm">
            <p className="font-medium">{person.name}</p>
            <p className="text-muted-foreground">{issued ? '邀请链接已生成' : status(link)}</p>
          </div>
        </div>
        {issued ? (
          <OneTimeLinkBox
            url={linkURL(issued)}
            note={
              issued.emailed
                ? `已发到 ${issued.email}。也可以复制链接直接发给 TA。链接 7 天内有效，只能使用一次。`
                : `${issued.mailError ? `邮件没有发出去（${issued.mailError}）。` : ''}复制链接，用微信等方式发给 TA。链接 7 天内有效，只能使用一次。`
            }
          />
        ) : (
          <>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex gap-2">
                <Link2 className="mt-0.5 size-4 shrink-0" />
                把邀请链接发给对方。TA 打开后登录或注册并接受，就能在自己的账户里看到你划给 TA 的消费、TA 的还款和待还金额。
              </li>
              <li className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                TA 只能查看划给 TA 的消费（说明、日期、金额、哪张卡）和还款金额；看不到你给 TA 起的名字、还款备注、你的其他消费和卡号。任何一方都可以随时解除关联。
              </li>
            </ul>
            {!link?.accepted && mail && (
              <FormField label="同时发到对方邮箱（可选）" htmlFor="link-email" error={invite.error?.message}>
                <Input id="link-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
              </FormField>
            )}
            {!link?.accepted && !mail && invite.error && <p className="text-sm text-destructive">{invite.error.message}</p>}
            {link && !link.accepted && link.expires > 0 && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Clock className="size-4 shrink-0" />
                链接只在生成时显示。找不到的话，重新生成一个，旧链接会失效。
              </p>
            )}
          </>
        )}
      </FormBody>
      <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-6 py-4">
        {/* An expired invite has nothing left to withdraw; generating a new one replaces it. */}
        {link && !issued && (link.accepted || link.expires > 0) && (
          <ConfirmButton
            confirmLabel={link.accepted ? '确认解除关联' : '确认撤回'}
            warning={
              link.accepted
                ? `${link.member} 将看不到你划给 TA 的消费和还款；你这边的分账记录不变，要恢复需重新邀请`
                : '已发出的邀请链接会立即失效，对方打开时会提示链接无效；需要时可以重新生成'
            }
            onConfirm={() =>
              unlink.mutate(person.id, {
                onSuccess: () => {
                  toast.success(link.accepted ? '已解除账号关联' : '已撤回邀请链接')
                  onDone()
                },
              })
            }
            pending={unlink.isPending}
            className="hover:text-destructive"
          >
            {link.accepted ? '解除账号关联' : '撤回邀请链接'}
          </ConfirmButton>
        )}
        <div className="ml-auto flex gap-2">
          <DialogClose render={<Button type="button" variant={issued || link?.accepted ? 'default' : 'outline'} />}>{issued || link ? '关闭' : '取消'}</DialogClose>
          {!issued && !link?.accepted && (
            <Button type="submit" disabled={invite.isPending}>
              {invite.isPending && <Spinner />}
              {link ? '重新生成邀请链接' : '生成邀请链接'}
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
