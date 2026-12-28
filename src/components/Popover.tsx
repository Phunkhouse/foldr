import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'

import type { Point } from '../api'

type Props = {
  label: string
  /** A button, or a point in the window. */
  anchor: RefObject<HTMLElement | null> | Point
  align: 'left' | 'right'
  /** Selects what gets the focus. Otherwise it's the first field or button. */
  first?: string
  onClose: () => void
  children: ReactNode
}

/** A small panel below a button or at a point. Escape or a click outside closes it, and focus returns to the button. */
export function Popover({ label, anchor, align, first, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const box = panel.current
    if (!box) return
    if ('x' in anchor) {
      box.style.left = `${Math.max(8, Math.min(anchor.x, window.innerWidth - box.offsetWidth - 8))}px`
      box.style.top = `${Math.max(8, Math.min(anchor.y, window.innerHeight - box.offsetHeight - 8))}px`
      box.querySelector<HTMLElement>(first ?? 'button')?.focus({ focusVisible: false } as FocusOptions)
      return
    }
    const button = anchor.current
    if (!button) return
    const at = button.getBoundingClientRect()
    const left = align === 'left' ? at.left : at.right - box.offsetWidth
    box.style.left = `${Math.max(8, Math.min(left, window.innerWidth - box.offsetWidth - 8))}px`
    box.style.top = `${Math.max(8, Math.min(at.bottom + 6, window.innerHeight - box.offsetHeight - 8))}px`
    box.querySelector<HTMLElement>(first ?? 'input:not(:disabled), button:not(:disabled)')?.focus()
    return () => {
      if (box.contains(document.activeElement) || document.activeElement === document.body) button.focus()
    }
  }, [anchor, align, first])

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const target = e.target as Node
      const button = 'x' in anchor ? null : anchor.current
      if (!panel.current?.contains(target) && !button?.contains(target)) close.current()
    }
    const onEscape = (e: KeyboardEvent) => {
      // Only the panel on top closes.
      if (e.key === 'Escape' && !panel.current?.querySelector('.popover')) {
        e.preventDefault()
        e.stopPropagation()
        close.current()
      }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', onEscape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', onEscape, true)
    }
  }, [anchor])

  return (
    <div ref={panel} className="popover" role="dialog" aria-label={label}>
      {children}
    </div>
  )
}
