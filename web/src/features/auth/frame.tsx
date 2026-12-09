import type { ReactNode } from 'react'
import { CardFace } from '@/components/card-face'
import { Logo } from '@/components/logo'

const showcase = [
  { bank: '招商银行', name: '经典白金卡', network: 'Visa', last4: '6021', theme: 'midnight', image: '', currencies: ['CNY', 'USD'] },
  { bank: 'HSBC', name: 'Pulse 银联双币', network: 'UnionPay', last4: '3388', theme: 'burgundy', image: '', currencies: ['HKD', 'CNY'] },
  { bank: 'Chase', name: 'Sapphire Reserve', network: 'Visa', last4: '4410', theme: 'titanium', image: '', currencies: ['USD'] },
] as const

/** The frame around every signed-out page: the form on one side, a showcase of cards on the other. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-svh lg:grid-cols-[1fr_1.1fr]">
      <section className="flex flex-col p-6 md:p-10">
        <Logo />
        <div className="flex flex-1 items-center justify-center py-10">{children}</div>
        <p className="text-xs text-muted-foreground">数据保存在你自己部署的服务器上。</p>
      </section>
      <section className="relative hidden overflow-hidden bg-zinc-950 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_30%,oklch(0.45_0.12_270/0.45),transparent),radial-gradient(50%_40%_at_20%_80%,oklch(0.5_0.1_20/0.35),transparent)]" />
        <div className="relative flex h-full flex-col justify-center gap-10 px-16">
          <div className="relative h-[400px]">
            {showcase.map((c, i) => (
              <div key={c.last4} className="absolute w-[360px]" style={{ left: 40 + i * 70, top: 20 + i * 64, rotate: `${-8 + i * 6}deg` }}>
                <CardFace card={{ ...c, currencies: [...c.currencies] }} className="shadow-2xl" />
              </div>
            ))}
          </div>
          <div className="max-w-md space-y-3 text-zinc-100">
            <h2 className="text-3xl font-semibold tracking-tight">一张卡的价值，不止于额度。</h2>
            <p className="text-zinc-400">记录每笔消费，自动算出离免年费还差多少；贵宾厅、延误险、返现额度用了多少、何时重置，一眼看清。</p>
          </div>
        </div>
      </section>
    </main>
  )
}
