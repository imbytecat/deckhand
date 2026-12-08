import { useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Download, FileUp, LayoutTemplate, LogOut, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { NetworkBadge } from '@/components/card-face'
import { useEditor } from '@/components/editor-context'
import { Flag } from '@/components/flag'
import { PageHeader, Panel, Section } from '@/components/page'
import { CurrencySelect } from '@/components/pickers'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { asWallet, walletSchema, type Wallet } from '@/domain/model'
import { parseTemplates } from '@/domain/templates'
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
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

/** Export the wallet as JSON, or replace it with an exported file after a confirmation. */
function WalletBackup({ wallet }: { wallet: Wallet }) {
  const { update, pending } = useUpdate()
  const file = useRef<HTMLInputElement>(null)
  const [restore, setRestore] = useState<{ name: string; wallet: Wallet } | null>(null)

  async function read(f: File) {
    try {
      if (f.size > 20 * 1024 * 1024) throw new Error('文件超过 20 MB')
      const raw: unknown = JSON.parse(await f.text())
      const schema = (raw as { schema?: unknown } | null)?.schema
      if (typeof schema !== 'number') throw new Error('这不是 Deckhand 导出的卡包文件')
      if (schema < walletSchema) throw new Error('这是旧版本导出的卡包，只能恢复当前版本导出的文件')
      if (schema > walletSchema) throw new Error('这是新版本导出的卡包，请先更新 Deckhand')
      setRestore({ name: f.name, wallet: asWallet(raw) })
    } catch (e) {
      toast.error(e instanceof SyntaxError ? '不是有效的 JSON 文件' : (e as Error).message)
    }
  }

  const w = restore?.wallet
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="ghost" onClick={() => file.current?.click()}>
        <FileUp />
        导入
      </Button>
      <Button size="sm" variant="outline" onClick={() => download(`deckhand-${today()}.json`, wallet)}>
        <Download />
        导出
      </Button>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void read(f)
        }}
      />
      <AlertDialog open={!!restore} onOpenChange={(o) => !o && setRestore(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>用备份替换当前卡包？</AlertDialogTitle>
            <AlertDialogDescription className="break-all">
              {restore?.name} 里有 {w?.cards.length} 张信用卡、{w?.sims.length} 张手机卡、{w?.bills.length} 张账单、{w?.expenses.length} 笔消费、{w?.perks.length} 项权益和{' '}
              {w?.templates.length} 个模板。当前卡包会被整个替换，无法撤销；需要的话先导出一份。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={() => {
                if (!w) return
                void update(() => w, '已从备份恢复卡包').then(() => setRestore(null), () => undefined)
              }}
            >
              替换
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
  const file = useRef<HTMLInputElement>(null)

  async function importFile(f: File) {
    try {
      if (f.size > 4 * 1024 * 1024) throw new Error('文件超过 4 MB')
      const templates = parseTemplates(await f.text())
      await update((w) => ({ ...w, templates: [...w.templates, ...templates] }), `已导入 ${templates.length} 个模板`)
    } catch (e) {
      toast.error(e instanceof SyntaxError ? '不是有效的 JSON 文件' : e instanceof Error && e.name === 'ZodError' ? '模板格式不正确' : (e as Error).message)
    }
  }

  return (
    <>
      <PageHeader title="设置" description="偏好、模板、API 和数据" />
      <div className="space-y-10">
        <Section title="偏好">
          <Panel className="divide-y">
            <Row title="汇总币种" description="待还总额、本月消费等合计会折算成这个币种">
              <CurrencySelect value={wallet.homeCurrency} onChange={(c) => void update((w) => ({ ...w, homeCurrency: c }), '已更新汇总币种')} className="w-52" />
            </Row>
            <Row title="分账" description="把副卡或代付的消费划给家人朋友，记下谁还欠你多少。关闭后数据会保留">
              <Switch
                checked={wallet.split.enabled}
                onCheckedChange={(on) => void update((w) => ({ ...w, split: { ...w.split, enabled: on } }), on ? '已开启分账，导航里多了“分账”' : '已关闭分账')}
              />
            </Row>
          </Panel>
        </Section>

        <Section
          title="卡片模板"
          description="模板保存一款卡的资料和全部权益。添加同款卡时选用模板，权益会一并创建。"
          action={
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => file.current?.click()}>
                <FileUp />
                导入
              </Button>
              {wallet.templates.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => download(`deckhand-templates-${today()}.json`, wallet.templates)}>
                  <Download />
                  导出
                </Button>
              )}
              <Button size="sm" onClick={() => open({ kind: 'template' })}>
                <Plus />
                新建
              </Button>
            </div>
          }
        >
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void importFile(f)
            }}
          />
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
                    用它添加卡片
                  </Button>
                </div>
              ))}
            </Panel>
          ) : (
            <Panel className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <LayoutTemplate className="size-6 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">还没有模板。可以在卡片详情里“存为模板”，或导入别人分享的模板文件。</p>
            </Panel>
          )}
        </Section>

        <ApiAccess />

        <Section title="数据与账户">
          <Panel className="divide-y">
            <Row title="卡包备份" description="导出全部信用卡、手机卡、账单、消费和权益的 JSON 文件；换服务器或出错时，可以用它恢复">
              <WalletBackup wallet={wallet} />
            </Row>
            <Row title={account.data?.email ?? ''} description="卡包保存在服务器上，在其他设备登录即可同步">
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
