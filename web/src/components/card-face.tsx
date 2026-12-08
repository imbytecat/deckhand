import type { ComponentType, SVGProps } from 'react'
import { CreditCard, Nfc } from 'lucide-react'
// Per-network entry points keep the other ~30 payment brands out of the bundle.
import { AmericanExpressFlatRoundedIcon } from 'react-svg-credit-card-payment-icons/americanexpress'
import { DinersClubFlatRoundedIcon, DinersClubLogoIcon } from 'react-svg-credit-card-payment-icons/dinersclub'
import { DiscoverFlatRoundedIcon, DiscoverLogoIcon } from 'react-svg-credit-card-payment-icons/discover'
import { JCBFlatRoundedIcon, JCBLogoIcon } from 'react-svg-credit-card-payment-icons/jcb'
import { MastercardFlatRoundedIcon, MastercardLogoIcon } from 'react-svg-credit-card-payment-icons/mastercard'
import { UnionPayFlatRoundedIcon, UnionPayLogoIcon } from 'react-svg-credit-card-payment-icons/unionpay'
import { VisaFlatRoundedIcon, VisaLogoIcon } from 'react-svg-credit-card-payment-icons/visa'
import { lightThemes, networkName, type Card, type Network } from '@/domain/model'
import { cn } from '@/lib/utils'

type Icon = ComponentType<SVGProps<SVGSVGElement>>
const badges: Record<Exclude<Network, 'Other'>, Icon> = {
  Visa: VisaFlatRoundedIcon, Mastercard: MastercardFlatRoundedIcon, Amex: AmericanExpressFlatRoundedIcon,
  UnionPay: UnionPayFlatRoundedIcon, JCB: JCBFlatRoundedIcon, Discover: DiscoverFlatRoundedIcon, Diners: DinersClubFlatRoundedIcon,
}
/** Full-colour marks keep their colours on any face; the rest are printed in the face's ink. */
const marks: Record<Exclude<Network, 'Other'>, { icon: Icon; tint: boolean; height: string }> = {
  Mastercard: { icon: MastercardLogoIcon, tint: false, height: 'h-[13cqw]' },
  UnionPay: { icon: UnionPayLogoIcon, tint: false, height: 'h-[12cqw]' },
  JCB: { icon: JCBLogoIcon, tint: false, height: 'h-[11cqw]' },
  Amex: { icon: AmericanExpressFlatRoundedIcon, tint: false, height: 'h-[12cqw]' },
  Visa: { icon: VisaLogoIcon, tint: true, height: 'h-[11cqw]' },
  Discover: { icon: DiscoverLogoIcon, tint: true, height: 'h-[10cqw]' },
  Diners: { icon: DinersClubLogoIcon, tint: true, height: 'h-[11cqw]' },
}

/** Small payment-network badge for lists and pickers. */
export function NetworkBadge({ network, className }: { network: Network; className?: string }) {
  if (network === 'Other')
    return (
      <span className={cn('inline-grid h-5 w-8 shrink-0 place-items-center rounded-[4px] bg-muted text-muted-foreground ring-1 ring-border', className)}>
        <CreditCard className="size-3" />
      </span>
    )
  const Badge = badges[network]
  return <Badge aria-label={networkName[network]} className={cn('h-5 w-8 shrink-0 rounded-[4px] ring-1 ring-black/5', className)} />
}

function NetworkMark({ network, light }: { network: Network; light: boolean }) {
  if (network === 'Other') return null
  const { icon: Mark, tint, height } = marks[network]
  return (
    <Mark
      aria-label={networkName[network]}
      className={cn('absolute right-[5.5cqw] bottom-[5cqw] w-auto', height, tint && (light ? 'mark-dark' : 'mark-light'))}
    />
  )
}

/** A card rendered at real proportions; every inner size scales with its width. */
export function CardFace({ card, className }: { card: Pick<Card, 'bank' | 'name' | 'network' | 'last4' | 'theme' | 'image' | 'currencies'>; className?: string }) {
  const light = lightThemes.has(card.theme) && !card.image
  return (
    <div
      className={cn('card-face select-none', !card.image && 'face-' + card.theme, className)}
      data-light={light || undefined}
      style={card.image ? ({ '--face': `center / cover no-repeat url("${card.image}")` } as React.CSSProperties) : undefined}
      role="img"
      aria-label={`${card.bank} ${card.name}${card.last4 ? ' 尾号 ' + card.last4 : ''}`}
    >
      {card.image ? (
        card.last4 && (
          <span className="tabular absolute bottom-[5cqw] left-[5.5cqw] rounded-full bg-black/45 px-[2.6cqw] py-[1cqw] text-[length:3.2cqw] font-medium tracking-[0.12em] text-white backdrop-blur-sm">
            •••• {card.last4}
          </span>
        )
      ) : (
        <>
          <div className="absolute top-[6.5cqw] right-[22cqw] left-[7cqw]">
            <div className="truncate text-[length:4.8cqw] leading-tight font-semibold tracking-tight">{card.bank || '发卡银行'}</div>
            <div className="mt-[0.8cqw] truncate text-[length:3.4cqw] leading-tight opacity-75">{card.name || '卡片名称'}</div>
          </div>
          <div className="absolute top-[7.4cqw] right-[6cqw] text-[length:2.6cqw] font-semibold tracking-[0.14em] opacity-70">
            {card.currencies.slice(0, 3).join(' · ')}
          </div>
          <div className="card-chip absolute top-[25cqw] left-[7cqw] h-[8.6cqw] w-[11.6cqw] rounded-[1.6cqw]" />
          <Nfc className="absolute top-[26.4cqw] left-[21cqw] size-[5.8cqw] opacity-70" strokeWidth={1.6} />
          <div className="card-emboss tabular absolute bottom-[6.4cqw] left-[7cqw] text-[length:4.6cqw] font-medium tracking-[0.18em]">
            •••• {card.last4 || '····'}
          </div>
          <NetworkMark network={card.network} light={light} />
        </>
      )}
    </div>
  )
}

/** Inline card reference: badge, name and last four digits. */
export function CardChip({ card, className, showBank = true }: { card: Card; className?: string; showBank?: boolean }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      <NetworkBadge network={card.network} />
      <span className="truncate">
        {showBank && <span className="text-muted-foreground">{card.bank} </span>}
        {card.name}
      </span>
      {card.last4 && <span className="tabular shrink-0 text-muted-foreground">{card.last4}</span>}
    </span>
  )
}
