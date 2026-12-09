import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { formatDistanceToNowStrict } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { CircleCheck, Database, Download, Info, Mail, TriangleAlert, UserCheck, Users, type LucideIcon } from 'lucide-react'
import { PageHeader, Panel, Section } from '@/components/page'
import { Button } from '@/components/ui/button'
import { daysUntil, fromUnix } from '@/lib/dates'
import { useAdminSystem, useAdminUsers, useSiteSettings, type AdminSystem, type SiteSettingsView } from '@/lib/api'
import { cn } from 'cn'

function Stat({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: ReactNode; hint?: string }) {
  return (
    <Panel className="flex items-center gap-4 p-3 sm:p-4">
      <span className="hidden size-10 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground md:grid">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        <p className="tabular text-lg font-semibold tracking-tight sm:text-xl">{value}</p>
        {hint && <p className="truncate text-xs text-muted-foreground">{hint}</p>}
      </div>
    </Panel>
  )
}

type Tone = 'ok' | 'warn' | 'info'
type Check = { tone: Tone; title: string; text: string; to?: '/admin/site' | '/admin/mail' | '/admin/users'; action?: string }
const toneIcon: Record<Tone, { icon: LucideIcon; className: string }> = {
  ok: { icon: CircleCheck, className: 'text-success' },
  warn: { icon: TriangleAlert, className: 'text-warning' },
  info: { icon: Info, className: 'text-muted-foreground' },
}

const local = (host: string) => host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host.startsWith('127.')

/** What an administrator should look at before handing the site to others. */
function checks(settings: SiteSettingsView, system: AdminSystem): Check[] {
  const list: Check[] = []
  if (!settings.siteURL) {
    list.push({ tone: 'warn', title: '站点地址未设置', text: '邮件里的链接需要它。', to: '/admin/site', action: '去设置' })
  } else {
    list.push({ tone: 'ok', title: '站点地址', text: settings.siteURL })
    const url = new URL(settings.siteURL)
    if (url.protocol === 'http:' && !local(url.hostname))
      list.push({ tone: 'warn', title: '没有使用 HTTPS', text: '密码和登录 Cookie 会明文传输。建议放在 HTTPS 反向代理之后，并把站点地址改成 https。', to: '/admin/site', action: '去修改' })
    if (url.protocol === 'https:' && !system.secureCookie)
      list.push({ tone: 'warn', title: '登录 Cookie 未限定 HTTPS', text: '在 HTTPS 反向代理之后运行时，请设置环境变量 DECKHAND_SECURE_COOKIE=1 并重启。' })
  }
  list.push(
    settings.mailReady
      ? { tone: 'ok', title: '邮件已启用', text: `通过 ${settings.mail.provider === 'smtp' ? 'SMTP' : 'Cloudflare'} 发送，用户可以自助找回密码。`, to: '/admin/mail', action: '查看' }
      : { tone: 'warn', title: '邮件未配置', text: '用户忘记密码时，只能由管理员在「用户」里重置。', to: '/admin/mail', action: '去配置' },
  )
  list.push(
    settings.registration
      ? { tone: 'warn', title: '开放注册中', text: '知道网址的人都能注册。只给自己和家人用的话，建议关闭，在「用户」里新建账户。', to: '/admin/site', action: '去设置' }
      : { tone: 'ok', title: '公开注册已关闭', text: '新账户由管理员创建，或通过分账邀请链接注册。', to: '/admin/users', action: '新建用户' },
  )
  return list
}

function CheckRow({ tone, title, text, to, action }: Check) {
  const { icon: Icon, className } = toneIcon[tone]
  return (
    <div className="flex items-center gap-3 px-5 py-4">
      <Icon className={cn('size-5 shrink-0', className)} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs break-words text-muted-foreground">{text}</p>
      </div>
      {to && (
        <Button size="sm" variant="outline" className="shrink-0" render={<Link to={to} />}>
          {action}
        </Button>
      )}
    </div>
  )
}

function bytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${(n / 1024 / 1024).toFixed(n < 100 * 1024 * 1024 ? 1 : 0)} MB`
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-5 py-3.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  )
}

export function AdminOverviewPage() {
  const users = useAdminUsers()
  const settings = useSiteSettings()
  const system = useAdminSystem()
  const list = users.data ?? []
  const admins = list.filter((u) => u.admin).length
  const active = list.filter((u) => u.lastSeen > 0 && daysUntil(fromUnix(u.lastSeen)) >= -30).length
  const error = users.error ?? settings.error ?? system.error
  return (
    <>
      <PageHeader title="概览" description="站点的用户、设置和运行状态" />
      <div className="space-y-10">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat icon={Users} label="用户总数" value={users.data ? list.length : '—'} hint={users.data ? `${admins} 位管理员` : undefined} />
          <Stat icon={UserCheck} label="近 30 天登录过的用户" value={users.data ? active : '—'} />
          <Stat icon={Database} label="数据库" value={system.data ? bytes(system.data.databaseBytes) : '—'} hint="记得定期下载备份" />
          <Stat icon={Mail} label="邮件" value={settings.data ? (settings.data.mailReady ? '已启用' : '未配置') : '—'} />
        </div>
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        {settings.data && system.data && (
          <Section title="上线检查" description="把站点给别人用之前，看看这几项。">
            <Panel className="divide-y overflow-hidden">
              {checks(settings.data, system.data).map((c) => (
                <CheckRow key={c.title} {...c} />
              ))}
            </Panel>
          </Section>
        )}
        {system.data && (
          <Section
            title="系统"
            description="备份是一个 .tar.gz：数据库快照（所有用户的数据和邮件设置）加上全部卡面和图标图片，服务运行时也能下载，请妥善保管。恢复时停止服务，解压到一个空目录，再把 DECKHAND_DB 指向其中的 deckhand.db。"
            action={
              <Button size="sm" variant="outline" render={<a href="/api/admin/backup" download />}>
                <Download />
                下载备份
              </Button>
            }
          >
            <Panel className="divide-y overflow-hidden">
              <Row label="版本">{system.data.version}</Row>
              <Row label="已运行">{formatDistanceToNowStrict(new Date(system.data.started * 1000), { locale: zhCN })}</Row>
            </Panel>
          </Section>
        )}
      </div>
    </>
  )
}
