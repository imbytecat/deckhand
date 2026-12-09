import { useState } from 'react'
import { Check, ImageOff, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { artPreviewURL, useArtSearch, usePickArt, type ArtHit } from '@/lib/api'

/**
 * Picks a design from the CardArt gallery without leaving the form: the gallery is searched through
 * this server, and the design the user picks is downloaded once and saved, so the card keeps its own
 * copy. Nothing here links out; the picture simply becomes the card's.
 */
export function ArtPicker({ seed, onPick, onClose }: { seed: string; onPick: (image: string) => void; onClose: () => void }) {
  // Start from the bank's name alone: the gallery searches on a few words, not a whole card title.
  const [query, setQuery] = useState(seed.split(/\s+/)[0] ?? '')
  const [chosen, setChosen] = useState('')
  const results = useArtSearch(query)
  const pickArt = usePickArt()
  // Terms to try when nothing matches: the words of the card's own name, longest first.
  const terms = [...new Set(seed.split(/\s+/).filter((t) => t.length > 1 && t !== query))].slice(0, 3)

  async function pick(hit: ArtHit) {
    setChosen(hit.id + hit.version)
    try {
      const { image } = await pickArt.mutateAsync(hit)
      onPick(image)
      toast.success('已选用这张卡面')
      onClose()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setChosen('')
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border bg-muted/20 p-3">
      <div className="flex items-center gap-2">
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="例如 招商银行 经典白" autoFocus aria-label="搜索卡面" />
          {query && (
            <InputGroupAddon align="inline-end">
              <button type="button" aria-label="清空搜索词" onClick={() => setQuery('')} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted">
                <X className="size-3.5" />
              </button>
            </InputGroupAddon>
          )}
        </InputGroup>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="收起卡面库" onClick={onClose}>
          <X />
        </Button>
      </div>

      {results.isFetching && !results.data ? (
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[85.6/53.98] rounded-lg" />
          ))}
        </div>
      ) : results.isError ? (
        <p className="py-6 text-center text-xs text-muted-foreground">卡面库现在连不上，稍后再试，或用自己的图片。</p>
      ) : !results.data?.length ? (
        <div className="flex flex-col items-center gap-2 py-6 text-muted-foreground">
          <ImageOff className="size-5" />
          {query.trim().length > 1 ? (
            <>
              <p className="text-xs">没有找到匹配的卡面，换个关键词试试</p>
              {terms.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {terms.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setQuery(term)}
                      className="rounded-full border px-2.5 py-0.5 text-xs text-foreground transition-colors hover:bg-muted"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs">输入银行或卡片名称来搜索卡面</p>
          )}
        </div>
      ) : (
        <>
          <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto overscroll-contain">
            {results.data.map((hit) => {
              const busy = chosen === hit.id + hit.version
              return (
                <button
                  key={hit.id}
                  type="button"
                  disabled={!!chosen}
                  title={[hit.issuer, hit.title].filter(Boolean).join(' · ')}
                  onClick={() => void pick(hit)}
                  className="group relative aspect-[85.6/53.98] overflow-hidden rounded-lg bg-muted ring-offset-2 ring-offset-background transition focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <img src={artPreviewURL(hit)} alt={hit.title} loading="lazy" className="size-full object-cover transition group-hover:scale-[1.03]" />
                  <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-1.5 pt-3 pb-1 text-left text-[10px] leading-tight text-white opacity-0 transition group-hover:opacity-100">
                    {hit.title}
                  </span>
                  {busy && (
                    <span className="absolute inset-0 grid place-items-center bg-background/70">
                      <Spinner className="size-4" />
                    </span>
                  )}
                  {!busy && chosen && <span className="absolute inset-0 bg-background/60" />}
                </button>
              )
            })}
          </div>
          <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <Check className="size-3" />
            点选一张即可用作这张卡的卡面；图片会保存到你的服务器，之后不再依赖卡面库
          </p>
        </>
      )}
    </div>
  )
}
