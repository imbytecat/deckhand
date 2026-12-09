import { useState } from 'react'
import { KeyRound, Plus, TriangleAlert } from 'lucide-react'
import { ConfirmButton } from '@/components/confirm-button'
import { CopyButton } from '@/components/copy-button'
import { Panel, QueryNote, Section } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useApiKeys, useKeyActions } from '@/lib/api'
import { formatShort, fromUnix, relativeDays } from '@/lib/dates'

function Snippet({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{title}</span>
        <CopyButton text={text} label={`复制${/^[A-Za-z]/.test(title) ? ' ' : ''}${title}`} />
      </div>
      <pre className="overflow-x-auto rounded-xl bg-muted px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all select-all">{text}</pre>
    </div>
  )
}

const example = (origin: string, token: string) =>
  `curl -X POST ${origin}/api/v1/expenses \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"card":"8821","amount":"128.50","name":"星巴克"}'`

const fields: [string, string][] = [
  ['card', '必填。卡片 ID（可从 GET /api/v1/cards 查到），或卡号后四位'],
  ['amount', '必填。消费金额，数字或字符串，如 "128.50"'],
  ['name', '必填。消费说明'],
  ['currency', '消费币种，默认是卡片的主结算币种'],
  ['account', '入账账户，默认与消费币种相同；卡上没有该币种时用主结算币种'],
  ['settled', '账单上的入账金额。外币消费不填时按当日参考汇率折算'],
  ['date', 'YYYY-MM-DD 或带时区的时间（如 2026-11-28T21:00:00+08:00），默认今天'],
  ['ref', '外部唯一编号。同一个 ref 重复推送只记一次，调用方重试时不会重复记账'],
  ['person', '分账成员的名字或 ID（需先在设置里开启分账），把这笔消费整笔划给 TA'],
]

function Docs({ origin }: { origin: string }) {
  return (
    <details className="group rounded-3xl border px-5 py-4 text-sm [&_code]:font-mono [&_code]:text-xs">
      <summary className="cursor-pointer font-medium select-none marker:text-muted-foreground">接口说明</summary>
      <div className="mt-4 space-y-5">
        <div className="space-y-2">
          <p className="text-muted-foreground">
            地址 <code>{origin}</code>，请求头带上 <code>Authorization: Bearer 密钥</code>，正文为 JSON。
          </p>
          <ul className="space-y-1.5">
            {[
              ['POST', '/api/v1/expenses', '记一笔消费；重复的 ref 返回已有记录'],
              ['GET', '/api/v1/cards', '列出卡片，拿到卡片 ID'],
              ['GET', '/api/v1/expenses?from=&to=&card=', '按日期和卡片查询消费'],
              ['DELETE', '/api/v1/expenses/{id}', '删除一笔消费'],
            ].map(([m, path, text]) => (
              <li key={m + path} className="flex flex-wrap items-baseline gap-x-2">
                <code className="w-14 font-semibold">{m}</code>
                <code>{path}</code>
                <span className="text-xs text-muted-foreground">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <p className="font-medium">消费字段</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {fields.map(([k, v]) => (
              <div key={k} className="contents">
                <dt>
                  <code>{k}</code>
                </dt>
                <dd className="text-xs text-muted-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <Snippet title="示例" text={example(origin, 'dh_…')} />
      </div>
    </details>
  )
}

function KeyRow({ id, name, prefix, created, lastUsed }: { id: number; name: string; prefix: string; created: number; lastUsed: number }) {
  const { revoke } = useKeyActions()
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
        <KeyRound className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">
          <code className="font-mono">{prefix}…</code> · {formatShort(fromUnix(created))} 创建 · {lastUsed ? `最近一次使用：${relativeDays(fromUnix(lastUsed))}` : '从未使用'}
        </p>
      </div>
      <ConfirmButton confirmLabel="确认撤销" warning={`撤销「${name}」后，用它的快捷指令或脚本将无法再推送消费，不能恢复`} onConfirm={() => revoke.mutate(id)} pending={revoke.isPending}>
        撤销密钥
      </ConfirmButton>
    </div>
  )
}

/** API keys for pushing expenses from shortcuts, scripts or other bookkeeping tools. */
export function ApiAccess() {
  const keys = useApiKeys()
  const { create } = useKeyActions()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [issued, setIssued] = useState<string | null>(null)
  const origin = location.origin

  return (
    <Section
      title="API"
      description="用密钥从快捷指令、脚本或其他记账工具推送消费。每个密钥可以单独撤销。"
      action={
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus />
          创建密钥
        </Button>
      }
    >
      <Panel className="divide-y overflow-hidden">
        {keys.data?.length ? (
          keys.data.map((k) => <KeyRow key={k.id} {...k} />)
        ) : keys.data ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">还没有密钥。创建后，快捷指令或脚本就能用它推送消费。</p>
        ) : (
          <QueryNote error={keys.error} className="px-4 py-6 text-center" />
        )}
      </Panel>
      <Docs origin={origin} />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(o) => {
          if (!o) {
            setIssued(null)
            setName('')
          }
        }}
      >
        <DialogContent className="sm:max-w-xl">
          {issued ? (
            <>
              <DialogHeader>
                <DialogTitle>密钥已创建</DialogTitle>
                <DialogDescription className="flex items-center gap-1.5 text-warning">
                  <TriangleAlert className="size-4" />
                  密钥只显示这一次，关闭后无法再查看，请先复制保存。
                </DialogDescription>
              </DialogHeader>
              <div className="min-w-0 space-y-4">
                <Snippet title="API 密钥" text={issued} />
                <Snippet title="curl 示例" text={example(origin, issued)} />
              </div>
            </>
          ) : (
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault()
                create.mutate(name.trim(), { onSuccess: (k) => setIssued(k.token) })
              }}
            >
              <DialogHeader>
                <DialogTitle>创建 API 密钥</DialogTitle>
                <DialogDescription>起个名字，方便以后知道是哪里在用。</DialogDescription>
              </DialogHeader>
              <Input autoFocus aria-label="密钥名称" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="例如：iPhone 快捷指令" />
              {create.error && <p className="text-sm text-destructive">{create.error.message}</p>}
              <div className="flex justify-end">
                <Button type="submit" disabled={!name.trim() || create.isPending}>
                  {create.isPending && <Spinner />}
                  创建密钥
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </Section>
  )
}
