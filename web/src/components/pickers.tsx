import { useState } from 'react'
import { CalendarDays, Check, ChevronsUpDown, Globe, X } from 'lucide-react'
import { zhCN } from 'react-day-picker/locale'
import { CardChip, NetworkBadge } from '@/components/card-face'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import {
  Combobox, ComboboxCollection, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem,
  ComboboxLabel, ComboboxList, ComboboxTrigger, ComboboxValue,
} from '@/components/ui/combobox'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Card } from '@/domain/model'
import { formatFullDate, fromISO, toISO } from '@/lib/dates'
import { commonCurrencies, currencies, currencyName, symbol } from '@/lib/money'
import { allRegions, commonRegions, regionName } from '@/lib/regions'
import { cn } from '@/lib/utils'

type Group = { value: string; items: string[] }

const calendarStart = new Date(2000, 0)
const calendarEnd = new Date(new Date().getFullYear() + 5, 11)

function grouped(first: string, firstItems: string[], rest: string, all: string[]): Group[] {
  const seen = new Set(firstItems)
  return [
    { value: first, items: firstItems },
    { value: rest, items: all.filter((c) => !seen.has(c)) },
  ].filter((g) => g.items.length)
}

const currencyLabel = (code: string) => `${code} ${currencyName(code)}`

/** Searchable currency picker. With `options`, only those currencies can be chosen. */
export function CurrencySelect({
  value, onChange, options, className, id, compact = false,
}: { value: string; onChange: (code: string) => void; options?: string[]; className?: string; id?: string; compact?: boolean }) {
  const groups = options ? [{ value: '可选币种', items: options }] : grouped('常用', commonCurrencies, '全部币种', currencies)
  return (
    <Combobox items={groups} value={value} onValueChange={(v) => v && onChange(v as string)} itemToStringLabel={currencyLabel}>
      <ComboboxTrigger
        id={id}
        render={<Button variant="secondary" className={cn('w-full justify-between bg-input/50 px-3 font-normal', className)} />}
      >
        <ComboboxValue>
          {(code: string) => (
            <span className="flex min-w-0 items-center gap-2">
              <span className="font-medium">{code}</span>
              {!compact && <span className="truncate text-muted-foreground">{currencyName(code)}</span>}
            </span>
          )}
        </ComboboxValue>
      </ComboboxTrigger>
      <ComboboxContent className="min-w-64">
        <ComboboxInput showTrigger={false} placeholder="搜索代码或名称" />
        <ComboboxEmpty>没有匹配的币种</ComboboxEmpty>
        <CurrencyList />
      </ComboboxContent>
    </Combobox>
  )
}

function CurrencyList() {
  return (
    <ComboboxList>
      {(group: Group) => (
        <ComboboxGroup key={group.value} items={group.items}>
          <ComboboxLabel>{group.value}</ComboboxLabel>
          <ComboboxCollection>
            {(code: string) => (
              <ComboboxItem key={code} value={code}>
                <span className="w-10 font-medium">{code}</span>
                <span className="flex-1 truncate text-muted-foreground">{currencyName(code)}</span>
                <span className="text-xs text-muted-foreground">{symbol(code).trim()}</span>
              </ComboboxItem>
            )}
          </ComboboxCollection>
        </ComboboxGroup>
      )}
    </ComboboxList>
  )
}

/** Extra settlement accounts as removable chips, plus a searchable add button. */
export function CurrencyChips({ value, onChange, exclude }: { value: string[]; onChange: (codes: string[]) => void; exclude: string }) {
  const [query, setQuery] = useState('')
  const groups = grouped('常用', commonCurrencies, '全部币种', currencies).map((g) => ({
    ...g, items: g.items.filter((c) => c !== exclude),
  }))
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((code) => (
        <span key={code} className="inline-flex h-7 items-center gap-1 rounded-full bg-secondary pr-1 pl-2.5 text-xs font-medium">
          {code}
          <span className="text-muted-foreground">{currencyName(code)}</span>
          <button type="button" aria-label={'移除 ' + code} onClick={() => onChange(value.filter((c) => c !== code))}
            className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Combobox
        items={groups}
        multiple
        value={value}
        onValueChange={(v) => onChange((v as string[]).filter((c) => c !== exclude))}
        itemToStringLabel={currencyLabel}
        inputValue={query}
        onInputValueChange={setQuery}
      >
        <ComboboxTrigger render={<Button type="button" variant="ghost" size="sm" className="text-muted-foreground" />}>
          {value.length ? '添加' : '添加外币账户'}
        </ComboboxTrigger>
        <ComboboxContent className="min-w-64">
          <ComboboxInput showTrigger={false} placeholder="搜索代码或名称" />
          <ComboboxEmpty>没有匹配的币种</ComboboxEmpty>
          <CurrencyList />
        </ComboboxContent>
      </Combobox>
    </div>
  )
}

/** Common regions as one-tap chips; everything else behind a searchable list. */
export function RegionPicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const extra = commonRegions.includes(value) ? [] : [value]
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <ToggleGroup
        value={[value]}
        onValueChange={(v) => v[0] && onChange(v[0] as string)}
        variant="outline"
        size="sm"
        spacing={1.5}
        className="flex-wrap"
      >
        {[...commonRegions, ...extra].map((code) => (
          <ToggleGroupItem key={code} value={code} className="rounded-full px-3">
            {regionName(code)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Combobox
        items={allRegions}
        value={value}
        onValueChange={(v) => v && onChange(v as string)}
        itemToStringLabel={(c: string) => `${regionName(c)} ${c}`}
      >
        <ComboboxTrigger render={<Button type="button" variant="ghost" size="sm" className="text-muted-foreground" />}>
          <Globe />
          更多
        </ComboboxTrigger>
        <ComboboxContent className="min-w-60">
          <ComboboxInput showTrigger={false} placeholder="搜索国家或地区" />
          <ComboboxEmpty>没有匹配的地区</ComboboxEmpty>
          <ComboboxList>
            {(code: string) => (
              <ComboboxItem key={code} value={code}>
                <span className="flex-1">{regionName(code)}</span>
                <span className="text-xs text-muted-foreground">{code}</span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  )
}

/** Several regions as removable chips, e.g. where a roaming plan works. */
export function RegionChips({ value, onChange }: { value: string[]; onChange: (codes: string[]) => void }) {
  const [query, setQuery] = useState('')
  const groups = grouped('常用', commonRegions, '全部地区', allRegions)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((code) => (
        <span key={code} className="inline-flex h-7 items-center gap-1 rounded-full bg-secondary pr-1 pl-2.5 text-xs font-medium">
          {regionName(code)}
          <button type="button" aria-label={'移除 ' + regionName(code)} onClick={() => onChange(value.filter((c) => c !== code))}
            className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Combobox
        items={groups}
        multiple
        value={value}
        onValueChange={(v) => onChange(v as string[])}
        itemToStringLabel={(c: string) => `${regionName(c)} ${c}`}
        inputValue={query}
        onInputValueChange={setQuery}
      >
        <ComboboxTrigger render={<Button type="button" variant="ghost" size="sm" className="text-muted-foreground" />}>
          <Globe />
          {value.length ? '添加' : '添加地区'}
        </ComboboxTrigger>
        <ComboboxContent className="min-w-60">
          <ComboboxInput showTrigger={false} placeholder="搜索国家或地区" />
          <ComboboxEmpty>没有匹配的地区</ComboboxEmpty>
          <ComboboxList>
            {(group: Group) => (
              <ComboboxGroup key={group.value} items={group.items}>
                <ComboboxLabel>{group.value}</ComboboxLabel>
                <ComboboxCollection>
                  {(code: string) => (
                    <ComboboxItem key={code} value={code}>
                      <span className="flex-1">{regionName(code)}</span>
                      <span className="text-xs text-muted-foreground">{code}</span>
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxGroup>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  )
}

/** Free-text tags: Enter or comma adds one, the chip's button removes it. */
export function TagsInput({
  value, onChange, placeholder, max = 30, maxLength = 80, suggestions = [],
}: { value: string[]; onChange: (tags: string[]) => void; placeholder?: string; max?: number; maxLength?: number; suggestions?: string[] }) {
  const [text, setText] = useState('')
  const add = (raw: string) => {
    const tag = raw.trim().slice(0, maxLength)
    if (tag && !value.includes(tag) && value.length < max) onChange([...value, tag])
    setText('')
  }
  const offered = suggestions.filter((t) => !value.includes(t)).slice(0, 6)
  return (
    <div className="space-y-2">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-xl bg-input/50 px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring/50">
        {value.map((tag) => (
          <span key={tag} className="inline-flex h-6 max-w-full items-center gap-1 rounded-full bg-background pr-1 pl-2.5 text-xs font-medium shadow-xs">
            <span className="truncate">{tag}</span>
            <button type="button" aria-label={'移除 ' + tag} onClick={() => onChange(value.filter((t) => t !== tag))}
              className="grid size-4 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => (/[,，]/.test(e.target.value) ? add(e.target.value.replace(/[,，]/g, '')) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add(text)
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
          }}
          onBlur={() => text.trim() && add(text)}
          placeholder={value.length ? '' : placeholder}
          className="h-6 min-w-24 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      {offered.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {offered.map((t) => (
            <button key={t} type="button" onClick={() => add(t)} className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
              + {t}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Picks one card, shown with its network badge and last four digits. */
export function CardSelect({ cards, value, onChange, id }: { cards: Card[]; value: string; onChange: (id: string) => void; id?: string }) {
  const selected = cards.find((c) => c.id === value)
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as string)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue>{() => (selected ? <CardChip card={selected} /> : '选择卡片')}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {cards.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            <CardChip card={c} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Toggle several cards, e.g. cards sharing one perk allowance. */
export function CardToggles({ cards, value, onChange }: { cards: Card[]; value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      {cards.map((c) => {
        const on = value.includes(c.id)
        return (
          <button
            type="button"
            key={c.id}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((id) => id !== c.id) : [...value, c.id])}
            className={cn(
              'flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-sm transition-colors',
              on ? 'border-primary bg-primary/[0.04]' : 'border-border hover:bg-muted',
            )}
          >
            <NetworkBadge network={c.network} />
            <span className="min-w-0 flex-1 truncate">
              {c.bank} {c.name}
            </span>
            {c.last4 && <span className="tabular text-xs text-muted-foreground">{c.last4}</span>}
            <span className={cn('grid size-4 place-items-center rounded-full', on ? 'bg-primary text-primary-foreground' : 'ring-1 ring-border')}>
              {on && <Check className="size-3" />}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Date field backed by a calendar popover; value is `YYYY-MM-DD` or ''. */
export function DatePicker({
  value, onChange, placeholder = '选择日期', clearable = false, min, max, id,
}: {
  value: string
  onChange: (date: string) => void
  placeholder?: string
  clearable?: boolean
  min?: string
  max?: string
  id?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        render={<Button type="button" variant="secondary" className="w-full justify-start bg-input/50 px-3 font-normal" />}
      >
        <CalendarDays className="text-muted-foreground" />
        <span className={cn('flex-1 text-left', !value && 'text-muted-foreground')}>{value ? formatFullDate(value) : placeholder}</span>
        {clearable && value && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="清除日期"
            onClick={(e) => {
              e.stopPropagation()
              onChange('')
            }}
            className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-background"
          >
            <X className="size-3" />
          </span>
        )}
        {!clearable && <ChevronsUpDown className="text-muted-foreground" />}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={zhCN}
          captionLayout="dropdown"
          startMonth={calendarStart}
          endMonth={calendarEnd}
          selected={value ? fromISO(value) : undefined}
          defaultMonth={value ? fromISO(value) : undefined}
          disabled={[...(min ? [{ before: fromISO(min) }] : []), ...(max ? [{ after: fromISO(max) }] : [])]}
          onSelect={(d) => {
            if (d) onChange(toISO(d))
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** Amount entry with the currency symbol as a prefix. Keeps the raw text; parse on submit. */
export function MoneyInput({
  value, onChange, currency, placeholder = '0.00', id, invalid,
}: { value: string; onChange: (v: string) => void; currency: string; placeholder?: string; id?: string; invalid?: boolean }) {
  return (
    <InputGroup>
      <InputGroupAddon>
        <InputGroupText className="tabular min-w-4 font-medium">{symbol(currency).trim()}</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput
        id={id}
        inputMode="decimal"
        autoComplete="off"
        className="tabular"
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))}
      />
    </InputGroup>
  )
}
