import { useId, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { CalendarDays, Check, ChevronsUpDown, Globe, X } from 'lucide-react'
import { zhCN } from 'react-day-picker/locale'
import { CardChip, NetworkBadge } from '@/components/card-face'
import { Flag } from '@/components/flag'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import {
  Combobox, ComboboxCollection, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem,
  ComboboxLabel, ComboboxList, ComboboxTrigger, ComboboxValue,
} from '@/components/ui/combobox'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { networkName, networks, type Card, type Network } from '@/domain/model'
import { useLabelId } from '@/hooks/use-label-id'
import { formatFullDate, fromISO, toISO } from '@/lib/dates'
import { commonCurrencies, currencies, currencyName, symbol } from '@/lib/money'
import { dialCode, phoneExample, phoneRegions, phoneText, readPhone, type PhoneEntry } from '@/lib/phone'
import { allRegions, commonRegions, regionKeywords, regionName } from '@/lib/regions'
import { cn } from 'cn'

type Group = { value: string; items: string[] }

const calendarStart = new Date(2000, 0)
const calendarEnd = new Date(new Date().getFullYear() + 5, 11)

/** The common choices first, then everything else. */
function grouped(first: string, firstItems: string[], rest: string, all: string[]): Group[] {
  const seen = new Set(firstItems)
  return [
    { value: first, items: firstItems },
    { value: rest, items: all.filter((c) => !seen.has(c)) },
  ].filter((g) => g.items.length)
}

/** A search box over a list in a popup; `trigger` is the button that opens it. */
function PickerCombobox({
  trigger, placeholder, empty, contentClassName, anchor, children, itemToStringLabel, ...root
}: Omit<ComponentProps<typeof Combobox>, 'itemToStringLabel'> & { itemToStringLabel: (value: string) => string; trigger: ReactNode; placeholder: string; empty: string; contentClassName?: string; anchor?: RefObject<HTMLElement | null>; children: ReactNode }) {
  return (
    <Combobox {...root} itemToStringLabel={(v) => itemToStringLabel(v as string)}>
      {trigger}
      <ComboboxContent className={contentClassName} anchor={anchor}>
        <ComboboxInput placeholder={placeholder} />
        <ComboboxEmpty>{empty}</ComboboxEmpty>
        {children}
      </ComboboxContent>
    </Combobox>
  )
}

/** Items in labelled groups, each drawn by `children`. */
function GroupedList({ children }: { children: (code: string) => ReactNode }) {
  return (
    <ComboboxList>
      {(group: Group) => (
        <ComboboxGroup key={group.value} items={group.items}>
          <ComboboxLabel>{group.value}</ComboboxLabel>
          <ComboboxCollection>{children}</ComboboxCollection>
        </ComboboxGroup>
      )}
    </ComboboxList>
  )
}

/** A chip with a button to remove it. */
function RemovableChip({ removeLabel, onRemove, className, children }: { removeLabel: string; onRemove: () => void; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex h-7 items-center gap-1.5 rounded-full bg-secondary pr-1 pl-2.5 text-xs font-medium', className)}>
      {children}
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  )
}

const currencyLabel = (code: string) => `${code} ${currencyName(code)}`
const currencyGroups = (exclude?: string) =>
  grouped('常用', commonCurrencies, '全部币种', currencies).map((g) => ({ ...g, items: g.items.filter((c) => c !== exclude) }))

function CurrencyList() {
  return (
    <GroupedList>
      {(code: string) => (
        <ComboboxItem key={code} value={code}>
          <span className="w-10 font-medium">{code}</span>
          <span className="flex-1 truncate text-muted-foreground">{currencyName(code)}</span>
          <span className="text-xs text-muted-foreground">{symbol(code)}</span>
        </ComboboxItem>
      )}
    </GroupedList>
  )
}

/** Searchable currency picker. With `options`, only those currencies can be chosen; `compact` shows the code alone. */
export function CurrencySelect({
  value, onChange, options, className, compact = false,
}: { value: string; onChange: (code: string) => void; options?: string[]; className?: string; compact?: boolean }) {
  const labelId = useLabelId()
  return (
    <PickerCombobox
      items={options ? [{ value: '可选币种', items: options }] : currencyGroups()}
      value={value}
      onValueChange={(v) => v && onChange(v as string)}
      itemToStringLabel={currencyLabel}
      placeholder="搜索代码或名称"
      empty="没有匹配的币种"
      contentClassName="min-w-64"
      trigger={
        <ComboboxTrigger aria-labelledby={labelId} render={<Button variant="field" className={cn('justify-between', className)} />}>
          <ComboboxValue>
            {(code: string) => (
              <span className="flex min-w-0 items-center gap-2">
                <span className="font-medium">{code}</span>
                {!compact && <span className="truncate text-muted-foreground">{currencyName(code)}</span>}
              </span>
            )}
          </ComboboxValue>
        </ComboboxTrigger>
      }
    >
      <CurrencyList />
    </PickerCombobox>
  )
}

/** Extra settlement accounts as removable chips, plus a searchable add button. */
export function CurrencyChips({ value, onChange, exclude }: { value: string[]; onChange: (codes: string[]) => void; exclude: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((code) => (
        <RemovableChip key={code} removeLabel={'移除币种 ' + code} onRemove={() => onChange(value.filter((c) => c !== code))} className="gap-1">
          {code}
          <span className="text-muted-foreground">{currencyName(code)}</span>
        </RemovableChip>
      ))}
      <PickerCombobox
        items={currencyGroups(exclude)}
        multiple
        value={value}
        onValueChange={(v) => onChange((v as string[]).filter((c) => c !== exclude))}
        itemToStringLabel={currencyLabel}
        placeholder="搜索代码或名称"
        empty="没有匹配的币种"
        contentClassName="min-w-64"
        trigger={
          <ComboboxTrigger aria-label="添加外币账户" render={<Button type="button" variant="ghost" size="sm" className="text-muted-foreground" />}>
            {value.length ? '添加' : '添加外币账户'}
          </ComboboxTrigger>
        }
      >
        <CurrencyList />
      </PickerCombobox>
    </div>
  )
}

function RegionItem({ code, detail = code }: { code: string; detail?: string }) {
  return (
    <ComboboxItem value={code}>
      <Flag code={code} />
      <span className="flex-1 truncate">{regionName(code)}</span>
      <span className="tabular text-xs text-muted-foreground">{detail}</span>
    </ComboboxItem>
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
        size="sm"
        spacing={1.5}
        className="flex-wrap"
      >
        {[...commonRegions, ...extra].map((code) => (
          <ToggleGroupItem key={code} value={code} className="rounded-full px-3">
            <Flag code={code} />
            {regionName(code)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <PickerCombobox
        items={allRegions}
        value={value}
        onValueChange={(v) => v && onChange(v as string)}
        itemToStringLabel={regionKeywords}
        placeholder="搜索中英文名或代码"
        empty="没有匹配的地区"
        contentClassName="min-w-60"
        trigger={
          <ComboboxTrigger aria-label="更多地区" render={<Button type="button" variant="ghost" size="sm" className="text-muted-foreground" />}>
            <Globe />
            更多
          </ComboboxTrigger>
        }
      >
        <ComboboxList>{(code: string) => <RegionItem key={code} code={code} />}</ComboboxList>
      </PickerCombobox>
    </div>
  )
}

/** Several regions as removable chips, e.g. where a roaming plan works. */
export function RegionChips({ value, onChange }: { value: string[]; onChange: (codes: string[]) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((code) => (
        <RemovableChip key={code} removeLabel={'移除地区 ' + regionName(code)} onRemove={() => onChange(value.filter((c) => c !== code))}>
          <Flag code={code} />
          {regionName(code)}
        </RemovableChip>
      ))}
      <PickerCombobox
        items={grouped('常用', commonRegions, '全部地区', allRegions)}
        multiple
        value={value}
        onValueChange={(v) => onChange(v as string[])}
        itemToStringLabel={regionKeywords}
        placeholder="搜索中英文名或代码"
        empty="没有匹配的地区"
        contentClassName="min-w-60"
        trigger={
          <ComboboxTrigger aria-label="添加地区" render={<Button type="button" variant="ghost" size="sm" className="text-muted-foreground" />}>
            <Globe />
            {value.length ? '添加' : '添加地区'}
          </ComboboxTrigger>
        }
      >
        <GroupedList>{(code: string) => <RegionItem key={code} code={code} />}</GroupedList>
      </PickerCombobox>
    </div>
  )
}

/** The card networks as a row of badges. */
export function NetworkPicker({ value, onChange }: { value: Network; onChange: (network: Network) => void }) {
  return (
    <ToggleGroup value={[value]} onValueChange={(x) => x[0] && onChange(x[0] as Network)} spacing={1.5} className="grid w-full grid-cols-4">
      {networks.map((n) => (
        <ToggleGroupItem
          key={n}
          value={n}
          className="h-auto flex-col gap-1.5 rounded-xl py-2.5 text-[11px] aria-pressed:bg-primary/[0.04] aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-primary aria-pressed:hover:bg-primary/[0.06]"
        >
          <NetworkBadge network={n} className="h-6 w-9" />
          <span className="max-w-full truncate">{n === 'Amex' ? 'Amex' : networkName[n]}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

const maxTags = 30
const maxTagLength = 80

/** Free-text tags: Enter or comma adds one, the chip's button removes it. */
export function TagsInput({
  value, onChange, placeholder, suggestions = [],
}: { value: string[]; onChange: (tags: string[]) => void; placeholder?: string; suggestions?: string[] }) {
  const [text, setText] = useState('')
  const labelId = useLabelId()
  const add = (raw: string) => {
    const tag = raw.trim()
    if (tag && !value.includes(tag) && value.length < maxTags) onChange([...value, tag])
    setText('')
  }
  const offered = suggestions.filter((t) => !value.includes(t)).slice(0, 6)
  return (
    <div className="space-y-2">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-xl bg-input/50 px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring/50">
        {value.map((tag) => (
          <RemovableChip key={tag} removeLabel={'移除标签 ' + tag} onRemove={() => onChange(value.filter((t) => t !== tag))} className="h-6 max-w-full gap-1 bg-background shadow-xs">
            <span className="truncate">{tag}</span>
          </RemovableChip>
        ))}
        <input
          value={text}
          maxLength={maxTagLength}
          onChange={(e) => (/[,，]/.test(e.target.value) ? add(e.target.value.replace(/[,，]/g, '')) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add(text)
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
          }}
          onBlur={() => text.trim() && add(text)}
          aria-labelledby={labelId}
          aria-description="输入后按 Enter 或逗号添加"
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
export function CardSelect({ cards, value, onChange }: { cards: Card[]; value: string; onChange: (id: string) => void }) {
  const selected = cards.find((c) => c.id === value)
  const labelId = useLabelId()
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as string)}>
      <SelectTrigger aria-labelledby={labelId} className="w-full">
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

/** Date field backed by a calendar popover; value is `YYYY-MM-DD` or ''. Only a `clearable` one ever reports ''. */
export function DatePicker({
  value, onChange, placeholder = '选择日期', clearable = false, min, max,
}: {
  value: string
  onChange: (date: string) => void
  placeholder?: string
  clearable?: boolean
  min?: string
  max?: string
}) {
  const [open, setOpen] = useState(false)
  const clear = clearable && !!value
  // A plain button is named by its label alone, so the name lists the label and then the date shown on it.
  const id = useId()
  const labelId = useLabelId()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative">
        <PopoverTrigger id={id} aria-labelledby={labelId && `${labelId} ${id}`} render={<Button type="button" variant="field" className={cn('justify-start', clear && 'pr-9')} />}>
          <CalendarDays className="text-muted-foreground" />
          <span className={cn('flex-1 text-left', !value && 'text-muted-foreground')}>{value ? formatFullDate(value) : placeholder}</span>
          {!clearable && <ChevronsUpDown className="text-muted-foreground" />}
        </PopoverTrigger>
        {clear && (
          <button
            type="button"
            aria-label="清除日期"
            onClick={() => onChange('')}
            className="absolute top-1/2 right-2.5 grid size-5 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-background"
          >
            <X className="size-3" />
          </button>
        )}
      </div>
      <PopoverContent className="w-auto p-0">
        <Calendar
          mode="single"
          locale={zhCN}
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
        <InputGroupText className="tabular min-w-4 font-medium">{symbol(currency)}</InputGroupText>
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

/** An annual fee: the amount, or `待核实` while the switch says it is not known yet. */
export function FeeInput({
  known, onKnownChange, ...money
}: { known: boolean; onKnownChange: (known: boolean) => void } & Omit<ComponentProps<typeof MoneyInput>, 'placeholder'>) {
  return (
    <div className="flex items-center gap-2">
      {known ? <MoneyInput {...money} /> : <Input disabled value="待核实" />}
      <Switch checked={known} onCheckedChange={onKnownChange} aria-label="年费已知（关闭表示年费待核实）" />
    </div>
  )
}

const phoneGroups = grouped('常用', commonRegions, '全部地区', phoneRegions)

/** The button before a phone number: the region's flag and calling code, and a searchable list of regions. */
function DialCodeSelect({ value, onChange, anchor }: { value: string; onChange: (region: string) => void; anchor: RefObject<HTMLDivElement | null> }) {
  const dial = dialCode(value)
  return (
    <PickerCombobox
      items={phoneGroups}
      value={value || null}
      onValueChange={(c) => c && onChange(c as string)}
      itemToStringLabel={(c: string) => `${regionKeywords(c)} ${dialCode(c)}`}
      placeholder="搜索中英文名、代码或区号"
      empty="没有匹配的地区"
      anchor={anchor}
      trigger={
        <ComboboxTrigger
          aria-label={value ? `更换国家或地区，当前：${regionName(value)} ${dial}` : '选择国家或地区'}
          className="flex h-full shrink-0 items-center gap-1.5 rounded-l-2xl pr-1 pl-2.5 text-sm outline-none focus-visible:bg-muted"
        >
          <Flag code={value} className="h-3.5" fallback={<Globe className="size-4 text-muted-foreground" />} />
          {dial && <span className="tabular font-medium">{dial}</span>}
        </ComboboxTrigger>
      }
    >
      <GroupedList>{(code: string) => <RegionItem key={code} code={code} detail={dialCode(code)} />}</GroupedList>
    </PickerCombobox>
  )
}

/**
 * A phone number as messaging apps take it: the region's flag and calling code on a button, the rest of the
 * number in the field. Typing or pasting a number that starts with + switches the region and moves the code
 * to the button; picking a region without a number still reports it. `value` is E.164, possibly incomplete.
 */
export function PhoneInput({
  value, onChange, region, onRegionChange, id, invalid,
}: { value: string; onChange: (e164: string) => void; region: string; onRegionChange: (code: string) => void; id?: string; invalid?: boolean }) {
  const [text, setText] = useState(() => phoneText(value, region))
  const anchor = useRef<HTMLDivElement>(null)
  const dial = dialCode(region)
  const input = useRef<HTMLInputElement>(null)
  const apply = (entry: PhoneEntry, shown = entry.text) => {
    setText(shown)
    onChange(entry.value)
    if (entry.region !== region) onRegionChange(entry.region)
  }
  return (
    <InputGroup ref={anchor}>
      <DialCodeSelect
        value={region}
        anchor={anchor}
        onChange={(next) => {
          // Digits typed so far stay, read in the new region; a half-typed calling code goes.
          apply(readPhone(text.trimStart().startsWith('+') ? '' : text, next))
          input.current?.focus()
        }}
      />
      <InputGroupInput
        ref={input}
        id={id}
        type="tel"
        autoComplete="off"
        className="tabular pl-1.5"
        aria-invalid={invalid || undefined}
        placeholder={phoneExample(region) || '例如 +44 7700 900123'}
        value={text}
        onChange={(e) => {
          const entry = readPhone(e.target.value, region)
          // Reformatting moves the caret to the end, so an edit in the middle keeps its text until the field is left.
          const atEnd = e.target.selectionStart === e.target.value.length
          apply(entry, atEnd || entry.region !== region ? entry.text : e.target.value)
        }}
        onBlur={() => dial && value.startsWith(dial) && setText(phoneText(value, region))}
      />
    </InputGroup>
  )
}
