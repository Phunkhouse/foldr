import {
  type CSSProperties,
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
import { atEdge, drawnPart, itemAt, layOut, moveRows, positionOf, ROW, shotHeight } from '../layout'
import { animateList } from '../motion'
import type { Pane, PaneAction } from '../pane'
import { type Group, lastColumn } from '../sort'
import { findTyped, NOTHING, type } from '../typing'
import { FileIcon } from './icons'
import { Marks } from './Marks'
import { NameEditor } from './NameEditor'
import { TileName } from './TileName'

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
  const [view, setView] = useState({ top: start, height: 600, width: 0 })
  const shown = useRef(false)
  const held = useRef('')
  const typed = useRef(NOTHING)
  const keepScroll = useRef(onScroll)
  keepScroll.current = onScroll
  const index = useMemo(() => new Map(rows.map((e, i) => [e.id, i])), [rows])
  const { thumbnails, size: width, shown: listed } = pane
  // Until the pane is measured, one column makes sure that the list can be scrolled to where it was.
  const room = thumbnails ? Math.max(0, view.width - 16) : 0
  const detail = listed.key !== 'name'
  const layout = useMemo(
    () => layOut(rows, groups, thumbnails ? { room, size: width, detail } : null),
    [rows, groups, thumbnails, room, width, detail],
  )
  const at = pane.focus === null ? -1 : (index.get(pane.focus) ?? -1)

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll there only once
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    el.scrollTop = start
    const measure = () => {
      keepScroll.current(el.scrollTop)
      setView({ top: el.scrollTop, height: el.clientHeight || 600, width: el.clientWidth || 600 })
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
    const { top, from } = positionOf(layout, i)
    if (top < el.scrollTop) el.scrollTop = from
    else if (top + layout.height > el.scrollTop + el.clientHeight) {
      el.scrollTop = top + layout.height - el.clientHeight
    }
  }

  // When items move to other rows, keep the same ones on screen.
  const place = useRef({ item: 0, top: -1 })
  const now = { measured: view.width > 0, thumbnails, layout, rows, groups }
  const arranged = useRef(now)
  useLayoutEffect(() => {
    const el = list.current
    const before = arranged.current
    arranged.current = now
    if (!el) return
    const switched = before.thumbnails !== thumbnails
    if (!before.measured) el.scrollTop = start
    else if (before.rows !== rows || before.groups !== groups) place.current.top = -1
    else if (switched || before.layout.columns !== layout.columns || before.layout.pitch !== layout.pitch) {
      let { item } = place.current
      const spot = positionOf(before.layout, at).top - place.current.top
      const seen = at >= 0 && spot > -before.layout.height && spot < el.clientHeight
      el.scrollTop = item ? positionOf(layout, item).from : 0
      const { scrollTop } = el
      if (switched || seen) show(at)
      if (el.scrollTop !== scrollTop) item = at
      place.current = { item, top: el.scrollTop }
    }
    // Resizing the pane many times must not move it a little each time.
    if (el.scrollTop !== place.current.top) {
      place.current = { item: itemAt(layout, el.scrollTop), top: el.scrollTop }
    }
  })

  // After going to another folder, start at the top, or show the folder the user came from.
  const loaded = pane.entries !== null
  // biome-ignore lint/correctness/useExhaustiveDependencies: run only once after each move to another folder
  useLayoutEffect(() => {
    // When a tab opens again, it's still where the user left it.
    typed.current = NOTHING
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

  /** ← and → move between thumbnails. In the list, they always go to the other pane. */
  const sideways = (e: KeyboardEvent) => {
    const right = e.key === 'ArrowRight'
    // A key that was already held when this pane became active must not move through it.
    if (!e.repeat) held.current = e.key
    else if (held.current !== e.key) return
    const other = right ? 1 : 0
    if (!thumbnails || !rows.length) return onSwitch(other)
    if (at < 0) return select(0, 'one')
    const edge = slot !== other && !e.shiftKey && atEdge(layout, at, right ? 'right' : 'left')
    if (edge) {
      if (!e.repeat) onSwitch(other)
    } else if (!pane.selected.size) select(at, 'one')
    else select(Math.max(0, Math.min(rows.length - 1, at + (right ? 1 : -1))), e.shiftKey ? 'range' : 'one')
  }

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
    // Typing a name selects the item. Other keys have names longer than one character.
    if (!e.metaKey && [...e.key].length === 1 && !e.nativeEvent.isComposing) {
      if (!e.repeat) typed.current = type(typed.current, e.key, Date.now())
      if (!typed.current.text) return
      e.preventDefault()
      if (!e.repeat) select(findTyped(rows, typed.current.text, at), 'one')
      return
    }
    // ⇧ is only part of the next character.
    if (e.key !== 'Shift') typed.current = NOTHING
    const how = e.shiftKey ? 'range' : 'one'
    const page = Math.max(1, Math.floor(view.height / layout.pitch) - 1)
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
    } else if (key === 'ArrowDown') select(at < 0 ? 0 : moveRows(layout, at, 1), how)
    else if (key === 'ArrowUp') select(at < 0 ? last : moveRows(layout, at, -1), how)
    else if (key === 'PageDown') select(moveRows(layout, Math.max(0, at), page), how)
    else if (key === 'PageUp') select(moveRows(layout, Math.max(0, at), -page), how)
    else if (key === 'Home') select(0, how)
    else if (key === 'End') select(last, how)
    else if (key === 'Escape') dispatch({ type: 'select', selected: new Set(), focus: null, anchor: null })
    else if (key === 'ArrowLeft' || key === 'ArrowRight') sideways(e)
    else return
    e.preventDefault()
  }

  const last = lastColumn(listed)
  // Draw one more screen above and below.
  const from = view.top - view.height
  const to = view.top + 2 * view.height
  const visible = (top: number, height: number) => top + height > from && top < to
  const active =
    at >= 0 && visible(positionOf(layout, at).top, layout.height) ? `row-${slot}-${pane.focus}` : undefined
  const nameStyle = () => {
    const { top, left } = positionOf(layout, edited)
    if (layout.width === null) return { top }
    // In the place of the name, under the picture.
    return { top: top + 8 + shotHeight(width) + 3, left, width: layout.width }
  }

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
      onFocus={() => {
        held.current = ''
        typed.current = NOTHING
      }}
      onMouseDown={(e) => {
        typed.current = NOTHING
        if (e.target === e.currentTarget || e.target === layer.current) {
          dispatch({ type: 'select', selected: new Set(), focus: null, anchor: null })
        }
      }}
    >
      <div
        ref={layer}
        className="layer"
        role="presentation"
        style={{ height: layout.total, '--size': `${width}px` } as CSSProperties}
      >
        {layout.blocks.map((block) => {
          const { group } = block
          const part = drawnPart(layout, block, from, to)
          const items = part.entries.map((entry, k) => {
            const i = block.first + part.start + k
            const { top, left } = positionOf(layout, i)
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
                className={`${thumbnails ? 'tile' : 'row'}${entry.hidden ? ' hidden-item' : ''}${entry.id === target ? ' target' : ''}${entry.id === pane.renaming ? ' renaming' : ''}`}
                data-entry={entry.id}
                role="option"
                tabIndex={-1}
                aria-label={spoken.join(', ')}
                aria-selected={pane.selected.has(entry.id)}
                aria-setsize={rows.length}
                aria-posinset={i + 1}
                style={layout.width === null ? { top } : { top, left, width: layout.width }}
                title={thumbnails ? entry.name : undefined}
                onPointerDown={(e) => onPress(e, entry)}
                onMouseDown={(e) => {
                  // Keep keyboard focus on the list, not on a row. The outline is only for the keyboard.
                  e.preventDefault()
                  list.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
                }}
                onClick={(e) => onClick(e, i)}
                onDoubleClick={(e) => !e.metaKey && !e.shiftKey && onOpen(entry)}
              >
                {thumbnails ? (
                  <>
                    <span className="shot">
                      <FileIcon entry={entry} size={width} />
                    </span>
                    <TileName entry={entry} width={width + 8} />
                    {detail && (listed.key === 'size' ? entry.size !== null : more !== '–') && (
                      <small>{listed.key === 'size' ? size : more}</small>
                    )}
                  </>
                ) : (
                  <>
                    <span className="cell-name">
                      <FileIcon entry={entry} />
                      <span title={entry.name}>{entry.name}</span>
                      <Marks entry={entry} />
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
                  </>
                )}
              </div>
            )
          })
          if (!group) return items
          const heading = visible(block.top, ROW)
          if (!items.length && !heading) return null
          return (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset can't be in a list
            <div key={group.id} role="group" aria-label={t.groupLabel(group.title, group.entries.length)}>
              {heading && (
                <div className="group-heading" aria-hidden="true" style={{ top: block.top }}>
                  <span>{group.title}</span>
                  <small>{group.entries.length.toLocaleString(t.locale)}</small>
                </div>
              )}
              {items}
            </div>
          )
        })}
        {editedEntry && (
          <NameEditor
            entry={editedEntry}
            style={nameStyle()}
            centered={thumbnails}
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
