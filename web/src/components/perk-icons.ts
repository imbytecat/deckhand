import type { LucideIcon } from 'lucide-react'
import {
  Award, BadgePercent, BedDouble, CarTaxiFront, Gift, Luggage, Plane, ReceiptText, ShieldCheck,
  ShoppingBag, Sofa, Sparkles, Stethoscope, Utensils,
} from 'lucide-react'
import type { PerkIcon } from '@/domain/model'

export const perkIcons: Record<PerkIcon, { icon: LucideIcon; name: string; tone: string }> = {
  lounge: { icon: Sofa, name: '贵宾厅', tone: 'bg-violet-500/12 text-violet-600 dark:text-violet-300' },
  flight: { icon: Plane, name: '航空', tone: 'bg-sky-500/12 text-sky-600 dark:text-sky-300' },
  hotel: { icon: BedDouble, name: '酒店', tone: 'bg-amber-500/14 text-amber-700 dark:text-amber-300' },
  dining: { icon: Utensils, name: '餐饮', tone: 'bg-orange-500/12 text-orange-600 dark:text-orange-300' },
  ride: { icon: CarTaxiFront, name: '用车', tone: 'bg-yellow-500/16 text-yellow-700 dark:text-yellow-300' },
  travel: { icon: Luggage, name: '旅行', tone: 'bg-teal-500/12 text-teal-600 dark:text-teal-300' },
  insurance: { icon: ShieldCheck, name: '保障', tone: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300' },
  health: { icon: Stethoscope, name: '健康', tone: 'bg-rose-500/12 text-rose-600 dark:text-rose-300' },
  gift: { icon: Gift, name: '礼遇', tone: 'bg-pink-500/12 text-pink-600 dark:text-pink-300' },
  cashback: { icon: BadgePercent, name: '返现', tone: 'bg-green-500/12 text-green-600 dark:text-green-300' },
  points: { icon: Award, name: '积分会籍', tone: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300' },
  fee: { icon: ReceiptText, name: '年费', tone: 'bg-zinc-500/12 text-zinc-700 dark:text-zinc-300' },
  shopping: { icon: ShoppingBag, name: '购物', tone: 'bg-fuchsia-500/12 text-fuchsia-600 dark:text-fuchsia-300' },
  other: { icon: Sparkles, name: '其他', tone: 'bg-slate-500/12 text-slate-600 dark:text-slate-300' },
}
