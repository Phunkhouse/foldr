import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'

type Props = {
  label: string
  anchor: RefObject<HTMLElement | null>
  align: 'left' | 'right'
  onClose: () => void
  children: ReactNode
}

/** A small panel below a button. Escape or a click outside closes it, and focus returns to the button. */
export function Popover({ label, anchor, align, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const box = panel.current
    const button = anchor.current
    if (!box || !button) return
    const at = button.getBoundingClientRect()
    const left = align === 'left' ? at.left : at.right - box.offsetWidth
    box.style.left = `${Math.max(8, Math.min(left, window.innerWidth - box.offsetWidth - 8))}px`
    box.style.top = `${at.bottom + 6}px`
    box.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)')?.focus()
    return () => {
      if (box.contains(document.activeElement) || document.activeElement === document.body) button.focus()
    }
  }, [anchor, align])

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const target = e.target as Node
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) close.current()
    }
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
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
