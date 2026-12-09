import { ArrowRightLeft } from 'lucide-react'
import { FormField } from '@/components/form'
import { MoneyInput } from '@/components/pickers'
import { Spinner } from '@/components/ui/spinner'
import type { Conversion } from '@/hooks/use-conversion'
import { amountInput, money } from '@/lib/money'

/** The converted amount, the reference rate and an optional field for the billed amount. */
export function ConversionPanel({ conversion: c, from, to, actual, onActual }: {
  conversion: Conversion
  from: string
  to: string
  actual: string
  onActual: (v: string) => void
}) {
  const optional = c.marketRate || c.fetching
  return (
    <div className="space-y-3 rounded-2xl bg-muted/50 p-4">
      <div className="flex items-center gap-2 text-sm">
        <ArrowRightLeft className="size-4 text-muted-foreground" />
        <span className="text-muted-foreground">折合入账 {to}</span>
        <span className="tabular ml-auto font-medium">
          {c.manual !== null && actual.trim() ? money(c.manual, to) : Number.isFinite(c.estimate) ? '≈ ' + money(c.estimate, to) : c.fetching ? <Spinner /> : '—'}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {c.marketRate
          ? `参考汇率 1 ${from} = ${c.marketRate} ${to}（${c.quoteDate}，来自 Frankfurter）`
          : c.fetching ? '正在查询当天汇率…' : '该币种暂无参考汇率，请填写实际入账金额。'}
      </p>
      <FormField
        label={optional ? '实际入账金额（选填）' : '实际入账金额'}
        htmlFor="actual"
        hint={optional ? '填写账单上的金额后，按实际汇率记录' : '查不到参考汇率，请填写账单上的入账金额'}
      >
        <MoneyInput id="actual" value={actual} onChange={onActual} currency={to} placeholder={Number.isFinite(c.estimate) ? amountInput(c.estimate, to) : '0.00'} />
      </FormField>
    </div>
  )
}
