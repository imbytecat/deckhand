import { useId } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Download, FileUp, LayoutTemplate, LogOut, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { NetworkBadge } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { Flag } from '@/components/flag'
import { PageHeader, Panel, Section } from '@/components/page'
import { CurrencySelect } from '@/components/pickers'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { parseTemplates } from '@/domain/templates'
import { useFilePicker } from '@/hooks/use-file-picker'
import { LabelId } from '@/hooks/use-label-id'
import { useAccount, useAuth, useUpdate, useWallet } from '@/lib/api'
import { today } from '@/lib/dates'
import { regionName } from '@/lib/regions'
import { ChangePassword, DeleteAccount } from './account'
import { ApiAccess } from './api-access'

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  URL.revokeObjectURL(url)
}

function Row({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p id={id} className="text-sm font-medium">
          {title}
        </p>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="shrink-0">
        <LabelId value={id}>{children}</LabelId>
      </div>
    </div>
  )
}

export function SettingsPage() {
  const wallet = useWallet()
  const account = useAccount()
  const { signOut } = useAuth()
  const { update } = useUpdate()
  const open = useEditor()
  const navigate = useNavigate()

  async function importFile(f: File) {
    try {
      if (f.size > 4 * 1024 * 1024) throw new Error('模板文件超过 4 MB，请换一个更小的文件')
      const templates = parseTemplates(await f.text())
      await update((w) => ({ ...w, templates: [...w.templates, ...templates] }), `已导入 ${templates.length} 个模板`)
    } catch (e) {
      toast.error(e instanceof SyntaxError ? '文件内容无法识别，请选择 Deckhand 导出的 .json 文件' : e instanceof z.ZodError ? '这不是 Deckhand 导出的模板文件' : (e as Error).message)
    }
  }

  const { pick, input } = useFilePicker('.json,application/json', (f) => void importFile(f))

  return (
    <>
      <PageHeader title="设置" description="偏好、卡片模板、API 密钥和账户" />
      <div className="space-y-10">
        <Section title="偏好">
          <Panel className="divide-y">
            <Row title="汇总币种" description="待还总额、本月消费等合计会按参考汇率折算成这个币种">
              <CurrencySelect value={wallet.homeCurrency} onChange={(c) => void update((w) => ({ ...w, homeCurrency: c }), '汇总币种已更新')} className="w-52" />
            </Row>
            <Row title="分账" description="把副卡或代付的消费划给家人朋友，记下谁还欠你多少。关闭后数据会保留">
              <Switch
                aria-label="开启分账"
                checked={wallet.split.enabled}
                onCheckedChange={(on) => void update((w) => ({ ...w, split: { ...w.split, enabled: on } }), on ? '已开启分账，左侧导航里多了「分账」' : '已关闭分账')}
              />
            </Row>
          </Panel>
        </Section>

        <Section
          title="卡片模板"
          description="模板保存一款卡的资料和全部权益。添加同款卡时选用模板，权益会一并创建。"
          action={
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={pick}>
                <FileUp />
                导入模板
              </Button>
              {wallet.templates.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => download(`deckhand-templates-${today()}.json`, wallet.templates)}>
                  <Download />
                  导出模板
                </Button>
              )}
              <Button size="sm" onClick={() => open({ kind: 'template' })}>
                <Plus />
                新建模板
              </Button>
            </div>
          }
        >
          {input}
          {wallet.templates.length ? (
            <Panel className="divide-y overflow-hidden">
              {wallet.templates.map((t) => (
                <div key={t.key} className="flex items-center gap-3 px-4 py-3">
                  <NetworkBadge network={t.network} />
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => open({ kind: 'template', template: t })}>
                    <p className="truncate text-sm font-medium">
                      {t.bank} {t.name}
                      {t.alias && <span className="font-normal text-muted-foreground"> · {t.alias}</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      <Flag code={t.region} className="mr-1" />
                      {regionName(t.region)} · {t.currencies.join(' / ')} · {t.perks.length} 项权益
                    </p>
                  </button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => open({ kind: 'card', template: t, onSaved: (c) => void navigate({ to: '/cards/$cardId', params: { cardId: c.id } }) })}
                  >
                    用此模板添加卡片
                  </Button>
                </div>
              ))}
            </Panel>
          ) : (
            <Panel className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <LayoutTemplate className="size-6 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">还没有模板。可以在卡片详情里点「存为模板」，或点右上角「导入模板」选择别人分享的模板文件。</p>
            </Panel>
          )}
        </Section>

        <ApiAccess />

        <Section title="账户">
          <Panel className="divide-y">
            <Row title={account.data?.email ?? ''} description="数据保存在服务器上，在其他设备登录同一账户即可看到">
              <Button size="sm" variant="outline" onClick={() => signOut.mutate()}>
                <LogOut />
                退出登录
              </Button>
            </Row>
            <Row title="密码" description="修改后，其他设备需要重新登录">
              <ChangePassword />
            </Row>
            <Row title="删除账户" description="永久删除账户和其中的全部数据">
              <DeleteAccount />
            </Row>
          </Panel>
        </Section>
      </div>
    </>
  )
}
