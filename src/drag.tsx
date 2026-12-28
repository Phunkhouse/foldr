import { type PointerEvent as Press, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Entry, Place, Shortcut } from './api'
import { useTexts } from './i18n'
import type { Pane } from './pane'
import { placeName } from './places'

/** A click can move the pointer a little. Dragging starts only after this distance. */
const START = 5
/** Near the top or bottom of a list, it scrolls by itself. */
const EDGE = 28
const SCROLL = 9

/** A place in the sidebar, a folder in the other pane's list, or without both, the folder that pane shows. */
export type Into = { entry: Entry | null; place: Place | null }
export const OTHER_PANE: Into = { entry: null, place: null }
/** Where the items would go. Places aren't in a pane. */
export type Target = Into & { slot: number | null }
type Problem = 'same' | 'itself' | 'unavailable'
type Over = { target: Target } | { problem: Problem } | null

type Props = {
  slot: number
  pane: Pane
  /** The pane on the other side. Items can be dropped there or on a place in the sidebar. */
  other: Pane
  shortcuts: Shortcut[]
  /** The selected items the user can see. */
  chosen: Entry[]
  /** A drag starts on this item. It must be selected, and stay selected. */
  onStart: (entry: Entry) => void
  onTarget: (target: Target | null) => void
  onDrop: (into: Into, moving: boolean) => void
}

const same = (a: Over, b: Over) => {
  if (!a || !b) return a === b
  if ('problem' in a || 'problem' in b) return 'problem' in a && 'problem' in b && a.problem === b.problem
  return a.target.entry?.id === b.target.entry?.id && a.target.place?.id === b.target.place?.id
}

/**
 * Drags the selected items to the other pane or a place in the sidebar. It always uses the current selection, because the list can
 * be read again during a drag, which gives the items new IDs.
 */
export function useDrag(props: Props) {
  const { slot, other, chosen } = props
  const t = useTexts()
  const [drag, setDrag] = useState<{ x: number; y: number; moving: boolean } | null>(null)
  const [over, setOver] = useState<Over>(null)
  const press = useRef<{ entry: Entry; x: number; y: number } | null>(null)
  const now = useRef({ ...props, drag, over })
  now.current = { ...props, drag, over }
  const active = drag !== null

  const find = (x: number, y: number): Over => {
    const { pane, other, chosen, shortcuts } = now.current
    const to = slot ? 0 : 1
    const at = document.elementFromPoint(x, y)
    /** Why the items can't go into this folder, or into this one inside it. */
    const problem = (path: Place['crumbs'], inside?: Entry | null): Problem | null => {
      // The folders from the disk down to the one where the items would go.
      const from = path.findIndex((c) => c.id === pane.place.id)
      const next = from < 0 ? undefined : (path[from + 1]?.name ?? inside?.name)
      if (from >= 0 && next === undefined) return 'same'
      return chosen.some((e) => e.name === next) ? 'itself' : null
    }
    const spot = at?.closest('[data-place]')?.getAttribute('data-place')
    if (spot) {
      const shortcut = shortcuts.find((s) => String(s.place.id) === spot)
      if (!shortcut) return null
      const why = problem(shortcut.place.crumbs)
      if (why) return { problem: why }
      return {
        target: { slot: null, entry: null, place: { ...shortcut.place, name: placeName(shortcut, t) } },
      }
    }
    if (at?.closest('[data-drop]')?.getAttribute('data-drop') !== String(to)) return null
    if (!other.entries) return { problem: 'unavailable' }
    const row = at.closest('[data-entry]')?.getAttribute('data-entry')
    const entry = other.entries.find((e) => String(e.id) === row && e.kind === 'folder') ?? null
    const why = problem(other.place.crumbs, entry)
    if (why) return { problem: why }
    // This row is the folder that the items are already in.
    const parent = pane.place.crumbs.at(-2)
    if (entry && parent?.id === other.place.id && entry.name === pane.place.name) return { problem: 'same' }
    return { target: { slot: to, entry, place: null } }
  }

  // Look again after every change, so what the user sees is always what would happen.
  useLayoutEffect(() => {
    if (!drag) return
    if (!chosen.length) return setDrag(null)
    const next = find(drag.x, drag.y)
    if (!same(next, over)) setOver(next)
  })
  const target = active && over && 'target' in over ? over.target : null
  const show = useRef(props.onTarget)
  show.current = props.onTarget
  useEffect(() => {
    show.current(target)
  }, [target])

  useEffect(() => {
    const stop = () => {
      press.current = null
      setDrag(null)
      setOver(null)
    }
    const onMove = (e: PointerEvent) => {
      const { drag, onStart } = now.current
      const start = press.current
      if (!drag) {
        if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) < START) return
        onStart(start.entry)
      }
      setDrag({ x: e.clientX, y: e.clientY, moving: e.metaKey })
    }
    const onUp = () => {
      const { drag, over, onDrop } = now.current
      stop()
      if (!drag) return
      // The end of a drag isn't a click on the row under the pointer.
      const ignore = (e: MouseEvent) => e.stopPropagation()
      window.addEventListener('click', ignore, true)
      setTimeout(() => window.removeEventListener('click', ignore, true))
      if (over && 'target' in over) onDrop(over.target, drag.moving)
    }
    const onKey = (e: KeyboardEvent) => {
      if (!now.current.drag) return
      // Other shortcuts could change the selection or the folder during a drag.
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Meta') setDrag((d) => d && { ...d, moving: e.type === 'keydown' })
      else if (e.key === 'Escape') stop()
    }
    // Runs before a row's own handler. If the last release was missed, this ends that drag without a drop.
    window.addEventListener('pointerdown', stop, true)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', stop, true)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const list = document.querySelector<HTMLElement>(`[data-list="${slot ? 0 : 1}"]`)
    let frame = requestAnimationFrame(function scroll() {
      frame = requestAnimationFrame(scroll)
      const { drag } = now.current
      const box = list?.getBoundingClientRect()
      if (!list || !box || !drag || drag.x < box.left || drag.x > box.right) return
      const step =
        Math.abs(drag.y - box.top) < EDGE ? -SCROLL : Math.abs(drag.y - box.bottom) < EDGE ? SCROLL : 0
      // The open sidebar can cover a part of the list.
      if (step && document.elementFromPoint(drag.x, drag.y)?.closest('.sidebar')) return
      const before = list.scrollTop
      if (step) list.scrollTop += step
      // The rows moved under the pointer.
      if (list.scrollTop !== before) setDrag((d) => d && { ...d })
    })
    return () => cancelAnimationFrame(frame)
  }, [active, slot])

  const state = !drag ? null : target ? (drag.moving ? 'move' : 'copy') : 'none'
  useEffect(() => {
    if (!state) return
    document.documentElement.dataset.drag = state
    return () => void delete document.documentElement.dataset.drag
  }, [state])

  const onPress = (e: Press, entry: Entry) => {
    // Control-click is a right click on a Mac.
    if (e.button === 0 && !e.ctrlKey && !e.shiftKey) press.current = { entry, x: e.clientX, y: e.clientY }
  }

  const [first] = chosen
  if (!drag || !first) return { onPress, preview: null }
  const what = chosen.length === 1 ? t.quoted(first.name) : t.items(chosen.length)
  const folder = (target?.place ?? target?.entry ?? other.place).name
  const text = target
    ? (drag.moving ? t.dropMove : t.dropCopy)(what, folder)
    : over && 'problem' in over
      ? t.dropProblems[over.problem]
      : what
  // Keep it inside the window. Near the right edge, show it on the left of the pointer.
  const right = drag.x > window.innerWidth - 280
  const preview = createPortal(
    <div
      className={`drag-preview ${state}`}
      style={{
        top: Math.min(drag.y + 14, window.innerHeight - 60),
        ...(right ? { right: window.innerWidth - drag.x + 10 } : { left: drag.x + 14 }),
      }}
    >
      <p>{text}</p>
      {target && <small>{drag.moving ? t.dropMoveHint : t.dropCopyHint}</small>}
    </div>,
    document.body,
  )
  return { onPress, preview }
}
