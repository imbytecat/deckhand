import { QueryClient, keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { SchemaError, asWallet, type Expense, type Network, type Settlement, type Wallet } from '@/domain/model'
import { today } from './dates'
import { convert, decimalRate } from './money'

export type Account = { email: string; admin: boolean; revision: string; data: Wallet }

class APIError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown; revision?: string } = {}): Promise<T> {
  const res = await fetch('/api/' + path, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.revision ? { 'If-Match': init.revision } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  }).catch(() => {
    throw new APIError(0, '无法连接服务器，请检查网络')
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new APIError(res.status, body.error || '请求失败，请稍后重试')
  }
  return res.json()
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, e) => !(e instanceof SchemaError) && !(e instanceof APIError && e.status < 500 && e.status > 0) && n < 2 } },
})

const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('deckhand')
if (tabs) tabs.onmessage = () => void queryClient.invalidateQueries({ queryKey: ['account'] })

const accountQuery = queryOptions({
  queryKey: ['account'],
  queryFn: async (): Promise<Account | null> => {
    try {
      const a = await request<Account>('me/wallet')
      return { ...a, data: asWallet(a.data) }
    } catch (e) {
      if (e instanceof APIError && e.status === 401) return null
      throw e
    }
  },
  // An open page picks up changes made on another device, and notices a session that has ended.
  refetchInterval: 30_000,
})

/** `null` when signed out; undefined while loading. */
export const useAccount = () => useQuery(accountQuery)

/** The signed-in wallet. Only call inside the authenticated shell. */
export function useWallet(): Wallet {
  const { data } = useQuery(accountQuery)
  if (!data) throw new Error('useWallet outside an authenticated view')
  return data.data
}

/**
 * Applies a change to the latest wallet and saves it with the current revision.
 * Mutations share one scope, so quick successive edits run in order instead of conflicting.
 */
export function useUpdate() {
  const client = useQueryClient()
  const mutation = useMutation({
    scope: { id: 'wallet' },
    mutationFn: async ({ change }: { change: (w: Wallet) => Wallet; message?: string }) => {
      for (let attempt = 0; ; attempt++) {
        const account = client.getQueryData(accountQuery.queryKey)
        if (!account) throw new APIError(401, '登录已失效，请重新登录')
        const data = change(account.data)
        try {
          const { revision } = await request<{ revision: string }>('me/wallet', { method: 'PUT', body: { data }, revision: account.revision })
          return { ...account, revision, data }
        } catch (e) {
          // Another tab or an API call saved first: reload and replay the same change on the latest wallet.
          if (!(e instanceof APIError && e.status === 409) || attempt >= 2) throw e
          await client.fetchQuery({ ...accountQuery, staleTime: 0 })
        }
      }
    },
    onSuccess: (account, { message }) => {
      client.setQueryData(accountQuery.queryKey, account)
      tabs?.postMessage('saved')
      if (message) toast.success(message)
    },
    onError: (e) => {
      // Signed out, saved elsewhere, or signed in as someone else: show what the server now holds.
      if (e instanceof APIError && [401, 409, 412].includes(e.status)) void client.invalidateQueries({ queryKey: ['account'] })
      toast.error(e.message)
    },
  })
  return {
    pending: mutation.isPending,
    /** Resolves `true` once saved, `false` after the error toast when the server refuses; it never rejects. */
    update: (change: (w: Wallet) => Wallet, message?: string) =>
      mutation.mutateAsync({ change, message }).then(
        () => true,
        () => false,
      ),
  }
}

/** `update` for a form: `onDone` runs only when the change was saved, so a refused save keeps the form open. */
export function useSave(onDone: () => void) {
  const { update, pending } = useUpdate()
  const save = async (change: (w: Wallet) => Wallet, message: string) => {
    const saved = await update(change, message)
    if (saved) onDone()
    return saved
  }
  return { save, pending }
}

/** Drops cached per-account data (keys, links, shared ledgers) when the signed-in account changes. */
function forgetAccountData(client: QueryClient) {
  client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'account' })
}

function signedIn(client: QueryClient, a: Account) {
  forgetAccountData(client)
  const account: Account = { ...a, data: asWallet(a.data) }
  client.setQueryData(accountQuery.queryKey, account)
  tabs?.postMessage('auth')
}

export function useAuth() {
  const client = useQueryClient()
  const signIn = useMutation({
    /** `invite` is a split invite token; it allows sign-up while registration is closed. */
    mutationFn: ({ mode, email, password, invite }: { mode: 'login' | 'register'; email: string; password: string; invite?: string }) =>
      request<Account>(mode, { method: 'POST', body: { email, password, ...(invite ? { invite } : {}) } }),
    onSuccess: (a, { mode }) => {
      signedIn(client, a)
      if (mode === 'register' && a.admin)
        toast.success('管理员账户已创建', { description: '头像菜单里可以进入管理后台：添加用户、配置邮件。', duration: 8000 })
    },
  })
  const signOut = useMutation({
    mutationFn: () => request('logout', { method: 'POST' }),
    onSuccess: () => {
      client.setQueryData(accountQuery.queryKey, null)
      forgetAccountData(client)
      tabs?.postMessage('auth')
    },
    onError: (e) => toast.error(e.message),
  })
  return { signIn, signOut }
}

/** What the sign-in page needs: first-run setup (no account yet), open sign-up, working email. */
export const usePublicConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => request<{ setup: boolean; registration: boolean; mail: boolean }>('config'), staleTime: 60_000 })

/**
 * A single-use link the server created. When it was not emailed, `path` comes back (and `url` once the
 * site address is set) for the sender to pass on.
 */
export type OneTimeLink = { emailed: boolean; path?: string; url?: string; mailError?: string }
/** The absolute link, falling back to this browser's address when the site address is not set. */
export const linkURL = (l: OneTimeLink) => l.url || (l.path ? location.origin + l.path : '')

export function usePasswordReset() {
  const client = useQueryClient()
  return {
    /** Emails a reset link; the server answers the same for unknown addresses. */
    forgot: useMutation({ mutationFn: (email: string) => request('password/forgot', { method: 'POST', body: { email } }) }),
    /** Sets a new password from an emailed link and signs this browser in. */
    reset: useMutation({
      mutationFn: (body: { token: string; password: string }) => request<Account>('password/reset', { method: 'POST', body }),
      onSuccess: (a) => signedIn(client, a),
    }),
  }
}

/** Sums amounts in several currencies into `home` with today's reference rates. */
export function useInHome(totals: Map<string, number>, home: string) {
  const foreign = [...totals.keys()].some((c) => c !== home)
  const rates = useRates(home, today(), foreign)
  let total = totals.get(home) ?? 0
  let missing = false
  for (const [code, amount] of totals) {
    if (code === home) continue
    const rate = rates.data?.[code]?.rate
    if (rate) total += convert(amount, code, home, decimalRate(1 / rate))
    else missing = true
  }
  return { total, foreign, missing, pending: foreign && rates.isPending }
}

type Quote = { date: string; rate: number }
/**
 * Reference rates, stored by the server so they keep working when the rate service is down. Past
 * dates never change; today's quote is refreshed by the server, so a session can keep it.
 */
export function useRates(base: string, date: string, enabled = true) {
  return useQuery({
    queryKey: ['fx', base, date],
    queryFn: () => request<Record<string, Quote>>('fx?' + new URLSearchParams({ base, date })),
    enabled: enabled && !!base && !!date,
    staleTime: Infinity,
    retry: false,
  })
}

export type ArtHit = { id: string; version: string; title: string; issuer: string }
/** Card art in the CardArt gallery, matching what was typed. An empty list is a normal answer. */
export function useArtSearch(query: string) {
  return useQuery({
    queryKey: ['art', query.trim().toLowerCase()],
    queryFn: () => request<ArtHit[]>('art?' + new URLSearchParams({ q: query.trim() })),
    enabled: query.trim().length > 1,
    staleTime: 10 * 60 * 1000,
    retry: false,
    placeholderData: keepPreviousData,
  })
}

/** Where the picker shows a gallery design before it is picked. */
export const artPreviewURL = (hit: Pick<ArtHit, 'id' | 'version'>) => `/api/art/${hit.id}/${hit.version}/preview`

/**
 * Chooses a gallery design for a card: the server downloads it once, crops and scales it, and saves
 * it as the card's own picture. The answer is the address the card keeps.
 */
export function usePickArt() {
  return useMutation({
    mutationFn: (hit: Pick<ArtHit, 'id' | 'version'>) => request<{ image: string }>(`art/${hit.id}/${hit.version}`, { method: 'POST' }),
  })
}

/** Uploads a picture of the user's own; the server crops and scales it and answers with its address. */
export function useUploadFace() {
  return useMutation({
    mutationFn: async (picture: Blob) => {
      const res = await fetch('/api/images', { method: 'POST', credentials: 'same-origin', body: picture }).catch(() => {
        throw new APIError(0, '无法连接服务器，请检查网络')
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new APIError(res.status, body.error || '图片保存失败，请稍后重试')
      }
      return (await res.json()) as { image: string }
    },
  })
}

export type CarrierIcon = { icon: string; name: string }

/** Operator icons for a region from the server's catalog proxy, best match for `name` first. */
export function useCarrierIcons(region: string, name: string, enabled = true) {
  return useQuery({
    queryKey: ['carriers', region, name.trim().toLowerCase()],
    queryFn: () => request<CarrierIcon[]>('carriers?' + new URLSearchParams({ region, name: name.trim() })),
    enabled: enabled && /^[A-Z]{2}$/.test(region),
    staleTime: 60 * 60 * 1000,
    retry: false,
    placeholderData: keepPreviousData,
  })
}

export type ApiKey = { id: number; name: string; prefix: string; created: number; lastUsed: number }

export const useApiKeys = () => useQuery({ queryKey: ['keys'], queryFn: () => request<ApiKey[]>('me/keys') })

export function useKeyActions() {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: ['keys'] })
  const create = useMutation({
    mutationFn: (name: string) => request<ApiKey & { token: string }>('me/keys', { method: 'POST', body: { name } }),
    onSuccess: refresh,
  })
  const revoke = useMutation({
    mutationFn: (id: number) => request(`me/keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void refresh()
      toast.success('密钥已撤销')
    },
    onError: (e) => toast.error(e.message),
  })
  return { create, revoke }
}

/** `email` is where the invite was sent, `member` the account that accepted; `expires` is 0 when no link is live. */
export type LinkState = { personId: string; email: string; accepted: boolean; member: string; expires: number }
type SharedCard = { id: string; bank: string; name: string; network: Network }
/**
 * Read-only view of someone else's split ledger: only what they charged to you, with you always
 * called `memberId` and none of the owner's own notes.
 */
export type SharedLedger = { id: number; owner: string; cards: SharedCard[]; expenses: Expense[]; settlements: Settlement[] }
export const memberId = 'you'
export type Invite = { owner: string }

export const useSplitLinks = (enabled = true) =>
  useQuery({ queryKey: ['links'], queryFn: () => request<LinkState[]>('me/split/links'), enabled })

export const useSharedWithMe = () =>
  useQuery({ queryKey: ['shared'], queryFn: () => request<SharedLedger[]>('me/split/shared'), refetchInterval: 30_000 })

/** Whether the split page is worth showing: the feature is on, or someone shares their ledger with you. */
export function useShowSplit() {
  const wallet = useWallet()
  const shared = useSharedWithMe()
  return wallet.split.enabled || !!shared.data?.length
}

/** Who sent an invite link; works signed out. */
export const useInvite = (token: string) =>
  useQuery({ queryKey: ['invite', token], queryFn: () => request<Invite>(`invites/${token}`), retry: false, staleTime: Infinity })

export function useLinkActions() {
  const client = useQueryClient()
  const onError = (e: Error) => toast.error(e.message)
  return {
    /** Creates a fresh invite link (replacing any earlier one), emailed too when an address is given. */
    invite: useMutation({
      mutationFn: ({ personId, email }: { personId: string; email: string }) =>
        request<LinkState & OneTimeLink>(`me/split/links/${personId}`, { method: 'PUT', body: { email } }),
      onSuccess: () => void client.invalidateQueries({ queryKey: ['links'] }),
    }),
    /** Drops a person's link: unlinks their account, or withdraws the invite they have not accepted yet. */
    unlink: useMutation({
      mutationFn: (personId: string) => request(`me/split/links/${personId}`, { method: 'DELETE' }),
      onSuccess: () => void client.invalidateQueries({ queryKey: ['links'] }),
      onError,
    }),
    accept: useMutation({
      mutationFn: (token: string) => request(`invites/${token}/accept`, { method: 'POST' }),
      onSuccess: () => void client.invalidateQueries({ queryKey: ['shared'] }),
    }),
    leave: useMutation({
      mutationFn: (id: number) => request(`me/split/shared/${id}`, { method: 'DELETE' }),
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: ['shared'] })
        toast.success('已不再查看这份分账')
      },
      onError,
    }),
  }
}

export function useAccountActions() {
  const client = useQueryClient()
  return {
    changePassword: useMutation({
      mutationFn: (body: { current: string; next: string }) => request('me/password', { method: 'POST', body }),
      onSuccess: () => toast.success('密码已修改，其他设备需要重新登录'),
    }),
    deleteAccount: useMutation({
      mutationFn: (password: string) => request('me/delete', { method: 'POST', body: { password } }),
      onSuccess: () => {
        client.setQueryData(accountQuery.queryKey, null)
        forgetAccountData(client)
        tabs?.postMessage('auth')
      },
    }),
  }
}

/** What administrators see of an account (nothing from its wallet); `lastSeen` is when it last signed in, 0 if it never has. */
export type AdminUser = { id: number; email: string; admin: boolean; lastSeen: number }
export type AdminSystem = { version: string; started: number; databaseBytes: number; secureCookie: boolean }
/** A new account and how its set-password link went out. */
export type CreatedUser = OneTimeLink & { user: AdminUser }
export type MailProvider = '' | 'smtp' | 'cloudflare'
type MailSettings = {
  provider: MailProvider
  from: string
  fromName: string
  smtpHost: string
  smtpPort: number
  smtpUser: string
  /** Write-only: blank keeps the saved password. */
  smtpPassword: string
  smtpSecurity: 'tls' | 'starttls' | 'none'
  cfAccount: string
  /** Write-only: blank keeps the saved token. */
  cfToken: string
}
export type SiteSettings = { siteURL: string; registration: boolean; mail: MailSettings }
export type SiteSettingsView = SiteSettings & { smtpPasswordSet: boolean; cfTokenSet: boolean; mailReady: boolean }

export const useAdminUsers = () => useQuery({ queryKey: ['admin', 'users'], queryFn: () => request<AdminUser[]>('admin/users') })
export const useAdminSystem = () => useQuery({ queryKey: ['admin', 'system'], queryFn: () => request<AdminSystem>('admin/system') })
export const useSiteSettings = () => useQuery({ queryKey: ['admin', 'settings'], queryFn: () => request<SiteSettingsView>('admin/settings') })

/** The saved settings as a request body; secrets stay blank so the server keeps them. */
export const settingsBody = ({ siteURL, registration, mail }: SiteSettings): SiteSettings => ({ siteURL, registration, mail })

export function useAdminActions() {
  const client = useQueryClient()
  const users = () => client.invalidateQueries({ queryKey: ['admin', 'users'] })
  const onError = (e: Error) => toast.error(e.message)
  return {
    setRole: useMutation({
      mutationFn: ({ id, admin }: { id: number; admin: boolean }) => request(`admin/users/${id}/role`, { method: 'POST', body: { admin } }),
      onSuccess: (_, { admin }) => {
        void users()
        // Demoting yourself takes the admin page away.
        void client.invalidateQueries({ queryKey: ['account'] })
        toast.success(admin ? '已设为管理员' : '已取消管理员')
      },
      onError,
    }),
    createUser: useMutation({
      mutationFn: (email: string) => request<CreatedUser>('admin/users', { method: 'POST', body: { email } }),
      onSuccess: () => void users(),
    }),
    resetPassword: useMutation({
      mutationFn: (id: number) => request<OneTimeLink>(`admin/users/${id}/reset`, { method: 'POST' }),
      onError,
    }),
    deleteUser: useMutation({
      mutationFn: (id: number) => request(`admin/users/${id}`, { method: 'DELETE' }),
      onSuccess: () => {
        void users()
        toast.success('用户已删除')
      },
      onError,
    }),
    save: useMutation({
      mutationFn: (body: SiteSettings) => request<SiteSettingsView>('admin/settings', { method: 'PUT', body }),
      onSuccess: (view) => {
        client.setQueryData(['admin', 'settings'], view)
        void client.invalidateQueries({ queryKey: ['config'] })
      },
      onError,
    }),
    testMail: useMutation({ mutationFn: () => request('admin/mail/test', { method: 'POST' }), onError }),
  }
}
