import { useMemo } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { Send, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField, FormRow } from '@/components/form'
import { PageHeader, Panel, QueryNote, ToneBadge } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { settingsBody, useAccount, useAdminActions, useSiteSettings, type MailProvider, type SiteSettingsView } from '@/lib/api'

const providers: { value: MailProvider; label: string }[] = [
  { value: '', label: '不发邮件' },
  { value: 'smtp', label: 'SMTP' },
  { value: 'cloudflare', label: 'Cloudflare' },
]
const securities = [
  { value: 'tls', label: 'SSL/TLS', port: '465' },
  { value: 'starttls', label: 'STARTTLS', port: '587' },
  { value: 'none', label: '不加密', port: '25' },
] as const
/** Saved when the port field holds no number: it is checked only while SMTP is the provider, so with another one it may be blank. */
const defaultPort = Number(securities[0].port)

const toForm = ({ mail }: SiteSettingsView) => ({
  provider: mail.provider,
  from: mail.from,
  fromName: mail.fromName,
  smtpHost: mail.smtpHost,
  smtpPort: String(mail.smtpPort),
  smtpSecurity: mail.smtpSecurity,
  smtpUser: mail.smtpUser,
  smtpPassword: '',
  cfAccount: mail.cfAccount,
  cfToken: '',
})

/** Mirrors the server's checks so most mistakes show up next to the field. */
function schemaFor(saved: SiteSettingsView) {
  return z
    .object({
      provider: z.enum(['', 'smtp', 'cloudflare']),
      from: z.string().trim(),
      fromName: z.string().trim().max(60, '「发件人名称」最多 60 个字'),
      smtpHost: z.string().trim(),
      smtpPort: z.string().trim(),
      smtpSecurity: z.enum(['tls', 'starttls', 'none']),
      smtpUser: z.string().trim(),
      smtpPassword: z.string(),
      cfAccount: z.string().trim(),
      cfToken: z.string().trim(),
    })
    .superRefine((v, ctx) => {
      const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
      if (!v.provider) return
      if (!saved.siteURL) issue('provider', '先在「站点」里设置站点地址，邮件里的链接会用到它')
      if (!z.email().safeParse(v.from).success) issue('from', '「发件地址」不是有效邮箱，请填写如 noreply@example.com 的地址')
      if (v.provider === 'smtp') {
        if (!v.smtpHost) issue('smtpHost', '请填写「SMTP 服务器」，例如 smtp.example.com')
        const port = Number(v.smtpPort)
        if (!Number.isInteger(port) || port < 1 || port > 65535) issue('smtpPort', '「端口」须是 1–65535 的整数，如 465')
        if (v.smtpSecurity === 'none' && v.smtpUser) issue('smtpUser', '「加密方式」为不加密时不能使用密码登录，请改选 SSL/TLS 或 STARTTLS，或清空「用户名」')
        if (v.smtpUser && !v.smtpPassword && !saved.smtpPasswordSet) issue('smtpPassword', '已填写「用户名」，请同时填写「密码」')
      } else {
        if (!/^[0-9a-f]{32}$/i.test(v.cfAccount)) issue('cfAccount', '「账户 ID」应为 32 位字母和数字，可在 Cloudflare 控制台复制')
        if (!v.cfToken && !saved.cfTokenSet) issue('cfToken', '请填写「API Token」')
      }
    })
}

function MailForm({ saved, email }: { saved: SiteSettingsView; email: string }) {
  const { save, testMail } = useAdminActions()
  const schema = useMemo(() => schemaFor(saved), [saved])
  const form = useForm({ resolver: zodResolver(schema), defaultValues: toForm(saved) })
  const provider = useWatch({ control: form.control, name: 'provider' })
  const errors = form.formState.errors
  const submit = form.handleSubmit((mail) =>
    save.mutate(
      { ...settingsBody(saved), mail: { ...mail, smtpPort: Number(mail.smtpPort) || defaultPort } },
      {
        onSuccess: (view) => {
          form.reset(toForm(view))
          toast.success(view.mailReady ? '邮件设置已保存，可以发一封测试邮件试试' : '邮件设置已保存')
        },
      },
    ),
  )
  const secretHint = (set: boolean) => (set ? '已保存，留空则不修改' : undefined)

  return (
    <Panel>
      <form onSubmit={submit} noValidate>
        <div className="space-y-5 p-5">
          <FormField label="发信方式" error={errors.provider?.message}>
            <Controller
              control={form.control}
              name="provider"
              render={({ field }) => (
                <ToggleGroup
                  value={[field.value || 'off']}
                  onValueChange={(x) => x[0] && field.onChange(x[0] === 'off' ? '' : x[0])}
                  size="sm"
                  spacing={0}
                >
                  {providers.map((p) => (
                    <ToggleGroupItem key={p.value || 'off'} value={p.value || 'off'} className="px-4">
                      {p.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
            />
          </FormField>
          {provider === '' && <p className="text-sm text-muted-foreground">不发邮件时，忘记密码的用户需要联系管理员，由管理员在「用户」里生成重置链接转给 TA。</p>}
          {provider !== '' && (
            <FormRow>
              <FormField label="发件地址" htmlFor="mail-from" error={errors.from?.message} hint="收件人看到的发信邮箱">
                <Input id="mail-from" type="email" placeholder="noreply@example.com" {...form.register('from')} />
              </FormField>
              <FormField label="发件人名称" htmlFor="mail-name" error={errors.fromName?.message} hint="收件人看到的发信人名字，可留空">
                <Input id="mail-name" placeholder="Deckhand 卡组" {...form.register('fromName')} />
              </FormField>
            </FormRow>
          )}
          {provider === 'smtp' && (
            <>
              <FormRow className="sm:grid-cols-[1fr_8rem]">
                <FormField label="SMTP 服务器" htmlFor="smtp-host" error={errors.smtpHost?.message}>
                  <Input id="smtp-host" placeholder="smtp.example.com" autoComplete="off" {...form.register('smtpHost')} />
                </FormField>
                <FormField label="端口" htmlFor="smtp-port" error={errors.smtpPort?.message} hint="选「加密方式」后会自动填入常用端口">
                  <Input id="smtp-port" placeholder="465" inputMode="numeric" {...form.register('smtpPort')} />
                </FormField>
              </FormRow>
              <FormField label="加密方式">
                <Controller
                  control={form.control}
                  name="smtpSecurity"
                  render={({ field }) => (
                    <ToggleGroup
                      value={[field.value]}
                      onValueChange={(x) => {
                        const next = securities.find((s) => s.value === x[0])
                        if (!next) return
                        field.onChange(next.value)
                        // Follow the usual port unless a custom one was typed.
                        if (securities.some((s) => s.port === form.getValues('smtpPort'))) form.setValue('smtpPort', next.port, { shouldDirty: true })
                      }}
                      size="sm"
                      spacing={0}
                    >
                      {securities.map((s) => (
                        <ToggleGroupItem key={s.value} value={s.value} className="px-3">
                          {s.label}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  )}
                />
              </FormField>
              <FormRow>
                <FormField label="用户名" htmlFor="smtp-user" error={errors.smtpUser?.message} hint="服务器不需要登录时留空">
                  <Input id="smtp-user" autoComplete="off" {...form.register('smtpUser')} />
                </FormField>
                <FormField label="密码" htmlFor="smtp-password" error={errors.smtpPassword?.message} hint={secretHint(saved.smtpPasswordSet)}>
                  <Input id="smtp-password" type="password" autoComplete="new-password" placeholder={saved.smtpPasswordSet ? '••••••••' : undefined} {...form.register('smtpPassword')} />
                </FormField>
              </FormRow>
            </>
          )}
          {provider === 'cloudflare' && (
            <>
              <FormRow>
                <FormField label="账户 ID" htmlFor="cf-account" error={errors.cfAccount?.message} hint="Cloudflare 的账户 ID">
                  <Input id="cf-account" placeholder="32 位字母和数字" autoComplete="off" className="font-mono" {...form.register('cfAccount')} />
                </FormField>
                <FormField label="API Token" htmlFor="cf-token" error={errors.cfToken?.message} hint={secretHint(saved.cfTokenSet)}>
                  <Input id="cf-token" type="password" autoComplete="new-password" placeholder={saved.cfTokenSet ? '••••••••' : undefined} {...form.register('cfToken')} />
                </FormField>
              </FormRow>
              <p className="text-xs leading-relaxed text-muted-foreground">
                通过 Cloudflare Email Service 的 HTTPS 接口发信，服务器不能连外网 SMTP 端口时也能用。先在 Cloudflare 控制台的 Email Service 里添加并验证发信域名，发件地址须属于这个域名；再创建带有「Email Sending: Edit」权限的 API Token。
              </p>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-5 py-3.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!saved.mailReady || form.formState.isDirty || testMail.isPending}
            onClick={() => testMail.mutate(undefined, { onSuccess: () => toast.success(`测试邮件已发到 ${email}，请到收件箱查收`) })}
          >
            {testMail.isPending ? <Spinner /> : <Send />}
            发送测试邮件
          </Button>
          {form.formState.isDirty && saved.mailReady && <span className="text-xs text-muted-foreground">有未保存的修改，请先保存再发送测试邮件</span>}
          <Button type="submit" size="sm" className="ml-auto" disabled={save.isPending}>
            {save.isPending && <Spinner />}
            保存
          </Button>
        </div>
      </form>
    </Panel>
  )
}

export function AdminMailPage() {
  const settings = useSiteSettings()
  const account = useAccount()
  const saved = settings.data
  return (
    <>
      <PageHeader
        title="邮件"
        description="找回密码、管理员重置、新建用户和分账邀请都通过邮件发送。"
        actions={saved && <ToneBadge tone={saved.mailReady ? 'ok' : 'muted'}>{saved.mailReady ? '已启用' : '未启用'}</ToneBadge>}
      />
      {saved ? (
        <div className="space-y-4">
          {!saved.siteURL && (
            <Panel className="flex flex-wrap items-center gap-3 px-5 py-4">
              <TriangleAlert className="size-4 shrink-0 text-warning" />
              <p className="min-w-0 flex-1 text-sm">邮件里的链接需要站点地址，先去设置它。</p>
              <Button size="sm" variant="outline" render={<Link to="/admin/site" />}>
                设置站点地址
              </Button>
            </Panel>
          )}
          <MailForm saved={saved} email={account.data?.email ?? ''} />
        </div>
      ) : (
        <QueryNote error={settings.error} />
      )}
    </>
  )
}
