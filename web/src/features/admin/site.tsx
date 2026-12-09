import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader, Panel, QueryNote, Section } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { settingsBody, useAdminActions, useSiteSettings, type SiteSettingsView } from '@/lib/api'

const siteURLPattern = /^https?:\/\/[^/?#\s@]+(\/[^?#\s]*)?$/

function SiteAddress({ saved }: { saved: SiteSettingsView }) {
  const { save } = useAdminActions()
  const [url, setURL] = useState(saved.siteURL)
  const value = url.trim().replace(/\/+$/, '')
  const valid = value === '' || siteURLPattern.test(value)
  return (
    <Section title="站点地址" description="别人访问这个站点用的网址。邮件里的链接会指向这里；为了安全，服务器不会根据请求自动推断。">
      <Panel>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid) return
            save.mutate(
              { ...settingsBody(saved), siteURL: value },
              {
                onSuccess: (v) => {
                  setURL(v.siteURL)
                  toast.success('站点地址已保存')
                },
              },
            )
          }}
        >
          <div className="space-y-2 p-5">
            <div className="flex gap-2">
              <Input aria-label="站点地址" placeholder="https://cards.example.com" value={url} onChange={(e) => setURL(e.target.value)} aria-invalid={!valid || undefined} />
              <Button type="button" variant="outline" className="shrink-0" onClick={() => setURL(location.origin)}>
                使用当前地址
              </Button>
            </div>
            {!valid ? (
              <p className="text-xs text-destructive">须为 http(s) 网址，例如 https://cards.example.com</p>
            ) : (
              !saved.siteURL && <p className="text-xs text-muted-foreground">还没有设置。不设置的话，邮件里的链接无法生成，邮件功能也无法启用。</p>
            )}
          </div>
          <div className="flex justify-end border-t bg-muted/30 px-5 py-3.5">
            <Button type="submit" size="sm" disabled={!valid || value === saved.siteURL || save.isPending}>
              {save.isPending && <Spinner />}
              保存
            </Button>
          </div>
        </form>
      </Panel>
    </Section>
  )
}

function Registration({ saved }: { saved: SiteSettingsView }) {
  const { save } = useAdminActions()
  return (
    <Section title="注册">
      <Panel className="flex items-center justify-between gap-4 px-5 py-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">开放注册</p>
          <p className="text-xs text-muted-foreground">默认关闭。关闭时，新账户只能由管理员在「用户」里创建，或通过分账邀请链接注册；已有账户不受影响。</p>
        </div>
        <Switch
          aria-label="开放注册"
          checked={saved.registration}
          disabled={save.isPending}
          onCheckedChange={(on) => save.mutate({ ...settingsBody(saved), registration: on }, { onSuccess: () => toast.success(on ? '已开放注册' : '已关闭注册') })}
        />
      </Panel>
    </Section>
  )
}

export function AdminSitePage() {
  const settings = useSiteSettings()
  return (
    <>
      <PageHeader title="站点" description="站点地址和注册方式" />
      {settings.data ? (
        <div className="space-y-10">
          <SiteAddress saved={settings.data} />
          <Registration saved={settings.data} />
        </div>
      ) : (
        <QueryNote error={settings.error} />
      )}
    </>
  )
}
