import {
  type KeyboardEvent as KeyPress,
  type PointerEvent as Press,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useTexts } from '../i18n'
import type { Tab } from '../pane'
import { Icon } from './icons'

/** A click can move the pointer a little. Dragging starts only after this distance. */
const START = 5

type Props = {
  tabs: Tab[]
  active: number
  onNew: () => void
  onOpen: (tab: number) => void
  onClose: (tab: number) => void
  onMove: (tab: number, to: number) => void
  /** Return keyboard focus to the list. */
  onDone: () => void
}

export function TabBar({ tabs, active, onNew, onOpen, onClose, onMove, onDone }: Props) {
  const t = useTexts()
  const bar = useRef<HTMLDivElement>(null)
  const current = () => bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')

  const at = tabs.findIndex((tab) => tab.id === active)
  const { dragged, onPress } = useTabDrag(bar, { tabs, onOpen, onMove })

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when another tab opens, or the open one moves
  useLayoutEffect(() => {
    // The whole tab, with its close button.
    current()?.parentElement?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    // With the arrow keys, focus moves along the tabs.
    if (bar.current?.contains(document.activeElement)) current()?.focus()
  }, [active, at, tabs.length])

  const onKeyDown = (e: KeyPress) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    const to = e.key === 'ArrowLeft' ? at - 1 : e.key === 'ArrowRight' ? at + 1 : -1
    const next = tabs[to]
    if (!next) return
    e.preventDefault()
    // With ⌥, the tab itself moves.
    if (e.altKey) onMove(active, to)
    else onOpen(next.id)
  }

  return (
    <div className="tab-bar">
      <div ref={bar} className="tabs" role="tablist" aria-label={t.tabs} onKeyDown={onKeyDown}>
        {tabs.map(({ id, pane }) => (
          <div
            key={id}
            className={`tab${id === active ? ' open' : ''}${id === dragged ? ' dragged' : ''}`}
            role="presentation"
            data-tab={id}
          >
            <button
              type="button"
              role="tab"
              aria-selected={id === active}
              tabIndex={id === active ? 0 : -1}
              title={pane.place.path}
              onPointerDown={(e) => onPress(e, id)}
              onClick={() => {
                onOpen(id)
                onDone()
              }}
            >
              {pane.place.name}
            </button>
            {tabs.length > 1 && (
              // For the mouse only. With the keyboard, ⌘W closes the open tab.
              <button
                type="button"
                className="close-tab"
                tabIndex={-1}
                aria-hidden="true"
                title={id === active ? `${t.closeTab} (⌘W)` : t.closeTab}
                onClick={() => {
                  onClose(id)
                  onDone()
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="tool"
        aria-label={t.newTab}
        title={`${t.newTab} (⌘T)`}
        onClick={() => {
          onNew()
          onDone()
        }}
      >
        <Icon name="add" />
      </button>
    </div>
  )
}

/** Drag a tab along the bar. The others make room at once, and Esc puts it back. */
function useTabDrag(bar: { current: HTMLElement | null }, props: Pick<Props, 'tabs' | 'onOpen' | 'onMove'>) {
  const [dragged, setDragged] = useState<number | null>(null)
  const now = useRef(props)
  now.current = props
  const end = useRef(() => {})
  useEffect(() => () => end.current(), [])

  const onPress = (press: Press, id: number) => {
    end.current()
    // Control-click is a right click on a Mac.
    if (press.button !== 0 || press.ctrlKey || now.current.tabs.length < 2) return
    const from = now.current.tabs.findIndex((tab) => tab.id === id)
    let moving = false

    const onPointer = (e: PointerEvent) => {
      if (!moving) {
        if (Math.abs(e.clientX - press.clientX) < START) return
        moving = true
        setDragged(id)
        now.current.onOpen(id)
      }
      const boxes = [...(bar.current?.children ?? [])].map((tab) => tab.getBoundingClientRect())
      let to = now.current.tabs.findIndex((tab) => tab.id === id)
      const width = boxes[to]?.width
      if (width === undefined) return
      // Tabs have different widths. Move only as far as the tab would still be under the pointer.
      for (let next = boxes[to + 1]; next; next = boxes[to + 1]) {
        if (e.clientX <= Math.max(next.left, next.right - width)) break
        to++
      }
      for (let next = boxes[to - 1]; next; next = boxes[to - 1]) {
        if (e.clientX >= Math.min(next.right, next.left + width)) break
        to--
      }
      now.current.onMove(id, to)
    }
    const onKey = (e: KeyboardEvent) => {
      if (!moving) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key !== 'Escape') return
      now.current.onMove(id, from)
      end.current()
    }
    const stop = () => end.current()
    window.addEventListener('pointermove', onPointer)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    window.addEventListener('keydown', onKey, true)
    end.current = () => {
      end.current = () => {}
      setDragged(null)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      window.removeEventListener('keydown', onKey, true)
    }
  }
  return { dragged, onPress }
}
