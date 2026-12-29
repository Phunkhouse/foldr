import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import type { Entry, SortKey } from '../api'
import { formatDate, formatSize } from '../format'
import { type Dict, useTexts } from '../i18n'
import { animateList } from '../motion'
import type { Pane, PaneAction } from '../pane'
import { type Group, lastColumn } from '../sort'
import { FileIcon, Icon } from './icons'
import { NameEditor } from './NameEditor'

export const ROW = 30

/** The last column's text. */
function lastText(entry: Entry, key: SortKey, t: Dict): string {
  const { detail, name } = entry
  if (key === 'kind') {
    const dot = name.lastIndexOf('.')
    const extension = dot > 0 ? name.slice(dot + 1).toUpperCase() : ''
    return t.kindOf(entry.kind, typeof detail === 'string' ? detail : null, extension)
  }
  if (Array.isArray(detail)) return detail.map((tag) => tag.name).join(', ')
  const date = key === 'modified' ? entry.modified : detail
  return typeof date === 'number' ? formatDate(date, t) : '–'
}

type Props = {
  slot: number
  label: string
  /** Where this tab was scrolled when it was last open. Each tab has its own list. */
  start: number
  onScroll: (top: number) => void
  pane: Pane
  rows: Entry[]
  /** The same items in groups, or empty if the list isn't grouped. */
  groups: Group[]
  dispatch: (action: PaneAction) => void
  onOpen: (entry: Entry) => void
  onRename: (entry: Entry, name: string) => Promise<boolean>
  onTrash: () => void
  onCopy: () => void
  onMove: () => void
  onPasteMove: () => void
  onInfo: () => void
  onDuplicate: () => void
  /** The pointer was pressed on a row, which can start a drag. */
  onPress: (e: PointerEvent, entry: Entry) => void
  /** The folder where dragged items would go. */
  target: number | null
  onParent: () => void
  onSwitch: (slot: number) => void
}

export function FileList({
  slot,
  label,
  start,
  onScroll,
  pane,
  rows,
  groups,
  dispatch,
  onOpen,
  onRename,
  onTrash,
  onCopy,
  onMove,
  onPasteMove,
  onInfo,
  onDuplicate,
  onPress,
  target,
  onParent,
  onSwitch,
}: Props) {
  const t = useTexts()
  const list = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: start, height: 600 })
  const shown = useRef(false)
  const keepScroll = useRef(onScroll)
  keepScroll.current = onScroll
  const index = useMemo(() => new Map(rows.map((e, i) => [e.id, i])), [rows])
  // Each group has a heading, which takes one line. `row` and `line` belong to the group's first item.
  const { blocks, lines, total } = useMemo(() => {
    const blocks: { group: Group | null; entries: Entry[]; row: number; line: number }[] = []
    const lines: number[] = []
    let line = 0
    for (const group of groups.length ? groups : [null]) {
      const entries = group?.entries ?? rows
      if (group) line++
      blocks.push({ group, entries, row: lines.length, line })
      for (const _ of entries) lines.push(line++)
    }
    return { blocks, lines, total: line }
  }, [rows, groups])
  const at = pane.focus === null ? -1 : (index.get(pane.focus) ?? -1)

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll there only once
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    el.scrollTop = start
    const measure = () => {
      keepScroll.current(el.scrollTop)
      setView({ top: el.scrollTop, height: el.clientHeight || 600 })
    }
    // Draw new rows in the same frame as the scroll. Otherwise fast scrolling shows blank areas.
    const onScroll = () => flushSync(measure)
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(el)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      resize.disconnect()
      el.removeEventListener('scroll', onScroll)
    }
  }, [])

  const show = (i: number) => {
    const el = list.current
    if (!el || i < 0) return
    const line = lines[i] ?? 0
    const top = line * ROW
    // Going up to the first item of a group also shows its heading.
    const first = line - 1 > (lines[i - 1] ?? -1)
    if (top < el.scrollTop) el.scrollTop = first ? top - ROW : top
    else if (top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW - el.clientHeight
  }

  // After going to another folder, start at the top, or show the folder the user came from.
  const loaded = pane.entries !== null
  // biome-ignore lint/correctness/useExhaustiveDependencies: run only once after each move to another folder
  useLayoutEffect(() => {
    // When a tab opens again, it's still where the user left it.
    if (!loaded || !list.current || !layer.current || (!shown.current && pane.finished >= 0)) return
    list.current.scrollTop = 0
    show(at)
    if (pane.moves > 0) animateList(layer.current, pane.direction)
  }, [pane.moves, loaded])

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll only when a new or renamed item appears
  useLayoutEffect(() => {
    if (shown.current && pane.reveal > 0) show(at)
  }, [pane.reveal])

  useLayoutEffect(() => {
    shown.current = true
  }, [])

  const edited = pane.renaming === null ? -1 : (index.get(pane.renaming) ?? -1)
  const editedEntry = rows[edited]

  const select = (i: number, how: 'one' | 'range' | 'toggle') => {
    const entry = rows[i]
    if (!entry) return
    if (how === 'toggle') {
      const selected = new Set(pane.selected)
      if (!selected.delete(entry.id)) selected.add(entry.id)
      dispatch({ type: 'select', selected, focus: entry.id, anchor: entry.id })
    } else if (how === 'range') {
      const from = (pane.anchor === null ? undefined : index.get(pane.anchor)) ?? i
      const range = rows.slice(Math.min(from, i), Math.max(from, i) + 1)
      const anchor = rows[from]?.id ?? entry.id
      dispatch({ type: 'select', selected: new Set(range.map((e) => e.id)), focus: entry.id, anchor })
    } else {
      dispatch({ type: 'select', selected: new Set([entry.id]), focus: entry.id, anchor: entry.id })
    }
    show(i)
  }

  const onClick = (e: MouseEvent, i: number) => select(i, e.shiftKey ? 'range' : e.metaKey ? 'toggle' : 'one')

  const onKeyDown = (e: KeyboardEvent) => {
    // ⌥ changes the letter, so check the key itself.
    if (e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyV') {
      e.preventDefault()
      if (!e.repeat) onPasteMove()
      return
    }
    // Holding ⌘V must not paste again and again. The first press goes to the Edit menu.
    if (e.metaKey && e.repeat && e.key.toLowerCase() === 'v') return e.preventDefault()
    if (e.ctrlKey || e.altKey) return
    const how = e.shiftKey ? 'range' : 'one'
    const page = Math.max(1, Math.floor(view.height / ROW) - 1)
    const last = rows.length - 1
    const focused = rows[at]
    const key = e.metaKey ? `⌘${e.key}` : e.key
    if (key === '⌘ArrowDown') {
      if (focused) onOpen(focused)
    } else if (key === '⌘ArrowUp') onParent()
    else if (key === '⌘Backspace' && !e.shiftKey) {
      if (!e.repeat) onTrash()
    } else if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'c') {
      if (!e.repeat) onCopy()
    } else if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'm') {
      if (!e.repeat) onMove()
    } else if (e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'i') {
      if (!e.repeat) onInfo()
    } else if (e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'd') {
      if (!e.repeat) onDuplicate()
    } else if (key === '⌘a' || (key === '⌘A' && !e.shiftKey)) {
      // Caps Lock can make this a capital A.
      const all = new Set(rows.map((r) => r.id))
      dispatch({
        type: 'select',
        selected: all,
        focus: pane.focus ?? rows[0]?.id ?? null,
        anchor: rows[0]?.id ?? null,
      })
    } else if (key === 'Enter' && !e.shiftKey) {
      const [only] = pane.selected
      if (only !== undefined && pane.selected.size === 1 && index.has(only) && !e.repeat) {
        show(index.get(only) ?? -1)
        dispatch({ type: 'rename', id: only })
      }
    } else if ((key === 'ArrowDown' || key === 'ArrowUp') && at >= 0 && !pane.selected.size) {
      // After items go to the Trash, start with the item that took their place.
      select(at, 'one')
    } else if (key === 'ArrowDown') select(Math.min(last, at + 1), how)
    else if (key === 'ArrowUp') select(at < 0 ? last : Math.max(0, at - 1), how)
    else if (key === 'PageDown') select(Math.min(last, at + page), how)
    else if (key === 'PageUp') select(Math.max(0, at - page), how)
    else if (key === 'Home') select(0, how)
    else if (key === 'End') select(last, how)
    else if (key === 'Escape') dispatch({ type: 'select', selected: new Set(), focus: null, anchor: null })
    else if (key === 'ArrowLeft' || key === 'ArrowRight') onSwitch(key === 'ArrowRight' ? 1 : 0)
    else return
    e.preventDefault()
  }

  const last = lastColumn(pane.shown)
  const extra = Math.ceil(view.height / ROW)
  const first = Math.max(0, Math.floor(view.top / ROW) - extra)
  const end = Math.min(total, Math.ceil((view.top + view.height) / ROW) + extra)
  const drawn = (line = -1) => line >= first && line < end
  const active = drawn(lines[at]) ? `row-${slot}-${pane.focus}` : undefined

  return (
    <div
      ref={list}
      className="list"
      role="listbox"
      data-list={slot}
      tabIndex={0}
      aria-label={label}
      aria-multiselectable="true"
      aria-activedescendant={active}
      aria-busy={!loaded}
      onKeyDown={onKeyDown}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget || e.target === layer.current) {
          dispatch({ type: 'select', selected: new Set(), focus: null, anchor: null })
        }
      }}
    >
      <div ref={layer} className="layer" role="presentation" style={{ height: total * ROW }}>
        {blocks.map(({ group, entries, row: start, line }) => {
          const from = Math.max(0, first - line)
          const items = entries.slice(from, Math.max(0, end - line)).map((entry, k) => {
            const i = start + from + k
            const size = entry.size === null ? '–' : formatSize(entry.size, t)
            const more = lastText(entry, last, t)
            const kind = `${t.kinds[entry.kind]}${entry.link ? `, ${t.link}` : ''}`
            const spoken = [
              entry.name,
              kind,
              entry.away && t.away,
              entry.size === null ? null : size,
              more,
            ].filter(Boolean)
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the list handles keyboard input
              <div
                key={entry.id}
                id={`row-${slot}-${entry.id}`}
                className={`row${entry.hidden ? ' hidden-item' : ''}${entry.id === target ? ' target' : ''}`}
                data-entry={entry.id}
                role="option"
                tabIndex={-1}
                aria-label={spoken.join(', ')}
                aria-selected={pane.selected.has(entry.id)}
                aria-setsize={rows.length}
                aria-posinset={i + 1}
                style={{ top: (lines[i] ?? 0) * ROW }}
                onPointerDown={(e) => onPress(e, entry)}
                onMouseDown={(e) => {
                  // Keep keyboard focus on the list, not on a row. The outline is only for the keyboard.
                  e.preventDefault()
                  list.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
                }}
                onClick={(e) => onClick(e, i)}
                onDoubleClick={(e) => !e.metaKey && !e.shiftKey && onOpen(entry)}
              >
                <span className="cell-name">
                  <FileIcon entry={entry} />
                  <span title={entry.name}>{entry.name}</span>
                  {entry.link && <small aria-hidden="true">↗</small>}
                  {entry.away && (
                    <small className="away" title={t.awayHint} aria-hidden="true">
                      <Icon name="away" />
                    </small>
                  )}
                </span>
                <span className="cell-size">{size}</span>
                <span className="cell-last" title={last === 'kind' || last === 'tags' ? more : undefined}>
                  {last === 'tags' && Array.isArray(entry.detail) && (
                    <span className="tag-dots" aria-hidden="true">
                      {entry.detail
                        .filter((tag) => tag.color > 0)
                        .slice(0, 3)
                        .map((tag) => (
                          <i key={tag.name} data-color={tag.color} />
                        ))}
                    </span>
                  )}
                  {more}
                </span>
              </div>
            )
          })
          if (!group) return items
          const heading = drawn(line - 1)
          if (!items.length && !heading) return null
          return (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset can't be in a list
            <div key={group.id} role="group" aria-label={t.groupLabel(group.title, entries.length)}>
              {heading && (
                <div className="group-heading" aria-hidden="true" style={{ top: (line - 1) * ROW }}>
                  <span>{group.title}</span>
                  <small>{entries.length.toLocaleString(t.locale)}</small>
                </div>
              )}
              {items}
            </div>
          )
        })}
        {editedEntry && (
          <NameEditor
            entry={editedEntry}
            top={(lines[edited] ?? 0) * ROW}
            onRename={onRename}
            onClose={(back) => {
              dispatch({ type: 'rename', id: null })
              if (back) list.current?.focus({ preventScroll: true })
            }}
          />
        )}
      </div>
    </div>
  )
}
