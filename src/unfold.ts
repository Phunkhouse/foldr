import { type RefObject, useEffect, useState } from 'react'

/** Moving past the sidebar doesn't open it, and a short slip outside doesn't close it. */
export const OPEN_AFTER = 120
export const CLOSE_AFTER = 180

/**
 * Whether a sidebar folded to icons shows its names over the panes. The pointer or the keyboard opens it.
 * It stays open while it's `held`, for example by its menu.
 */
export function useUnfold(bar: RefObject<HTMLElement | null>, folded: boolean, held: boolean) {
  const [open, setOpen] = useState(false)
  const [pointer, setPointer] = useState(false)
  const [keyboard, setKeyboard] = useState(false)

  // Listens to the whole window. The sidebar itself hears nothing when a panel under the pointer closes.
  useEffect(() => {
    if (!folded) return
    let over = false
    const point = (now: boolean) => {
      // A button can keep the keyboard focus after a click. It mustn't keep the sidebar open.
      if (over && !now) setKeyboard(false)
      over = now
      setPointer(now)
    }
    const isInside = (target: EventTarget | null) => target instanceof Node && !!bar.current?.contains(target)
    const onOver = (e: Event) => point(isInside(e.target))
    const onLeave = () => point(false)
    const onFocus = (e: FocusEvent) =>
      setKeyboard(isInside(e.target) && (e.target as Element).matches(':focus-visible'))
    const onBlur = (e: FocusEvent) => e.relatedTarget || setKeyboard(false)
    const root = document.documentElement
    document.addEventListener('pointerover', onOver)
    root.addEventListener('pointerleave', onLeave)
    // macOS doesn't report the pointer to a window without focus.
    window.addEventListener('blur', onLeave)
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', onBlur)
    return () => {
      document.removeEventListener('pointerover', onOver)
      root.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('blur', onLeave)
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', onBlur)
      setPointer(false)
      setKeyboard(false)
      setOpen(false)
    }
  }, [bar, folded])

  // WebKit doesn't report that focus left when the focused field is removed, for example after a new name.
  useEffect(() => {
    if (!held && !bar.current?.contains(document.activeElement)) setKeyboard(false)
  }, [bar, held])

  const wanted = folded && (pointer || keyboard || held)
  useEffect(() => {
    if (wanted === open) return
    const timer = setTimeout(() => setOpen(wanted), wanted ? OPEN_AFTER : CLOSE_AFTER)
    return () => clearTimeout(timer)
  }, [wanted, open])
  return folded && open
}
