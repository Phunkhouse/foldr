import { type CSSProperties, useEffect, useRef } from 'react'
import type { Entry } from '../api'
import { useTexts } from '../i18n'

type Props = {
  entry: Entry
  /** Where the name is. */
  style: CSSProperties
  /** The name is under a thumbnail. */
  centered: boolean
  /** Returns false if the name couldn't be changed. */
  onRename: (entry: Entry, name: string) => Promise<boolean>
  /** `back` is true if keyboard focus should return to the list. */
  onClose: (back: boolean) => void
}

/** Edits an item's name in its row. Each refresh gives rows new IDs, so this isn't part of the row. */
export function NameEditor({ entry, style, centered, onRename, onClose }: Props) {
  const t = useTexts()
  const input = useRef<HTMLInputElement>(null)
  const busy = useRef(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: select the name only once, not after each refresh
  useEffect(() => {
    const dot = entry.kind === 'folder' ? -1 : entry.name.lastIndexOf('.')
    input.current?.focus({ preventScroll: true })
    input.current?.setSelectionRange(0, dot > 0 ? dot : entry.name.length)
  }, [])

  const finish = async (how: 'enter' | 'blur') => {
    const name = input.current?.value ?? ''
    // Closing the field also removes its focus, which must not rename again.
    if (busy.current) return
    busy.current = true
    const done = name === entry.name || (await onRename(entry, name))
    // After a problem, Return keeps the typed name so it can be corrected.
    if (done || how === 'blur') onClose(how === 'enter')
    else busy.current = false
  }

  return (
    <input
      ref={input}
      className={centered ? 'name-editor centered' : 'name-editor'}
      style={style}
      defaultValue={entry.name}
      aria-label={t.newNameFor(entry.name)}
      autoComplete="off"
      spellCheck={false}
      // The window loses focus when the user switches apps. Keep what they typed.
      onBlur={() => document.hasFocus() && void finish('blur')}
      onKeyDown={(e) => {
        // The list must not handle these keys.
        e.stopPropagation()
        // Return can also confirm an accented letter that's still being typed.
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') void finish('enter')
        else if (e.key === 'Escape') {
          busy.current = true
          onClose(true)
        } else return
        e.preventDefault()
      }}
    />
  )
}
