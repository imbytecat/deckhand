import { useRef, type ReactNode } from 'react'

/** A file chooser opened from a button: render `input` once, call `pick` from the button. */
export function useFilePicker(accept: string, onFile: (file: File) => void): { pick: () => void; input: ReactNode } {
  const ref = useRef<HTMLInputElement>(null)
  const input = (
    <input
      ref={ref}
      type="file"
      accept={accept}
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) onFile(file)
      }}
    />
  )
  return { pick: () => ref.current?.click(), input }
}
