import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Entry, Shortcut, SortKey } from '../api'
import { type Into, OTHER_PANE, type Target, useDrag } from '../drag'
import { formatSize } from '../format'
import { errorText, useTexts } from '../i18n'
import type { Pane, PaneAction, Tabs, TabsAction } from '../pane'
import { sortEntries } from '../sort'
import { FileList } from './FileList'
import { Icon } from './icons'
import { PathBar } from './PathBar'
import { TabBar } from './TabBar'

const COLUMNS: SortKey[] = ['name', 'size', 'modified']

type Props = {
  slot: number
  active: boolean
  pane: Pane
  tabs: Tabs
  onTabs: (action: TabsAction) => void
  showHidden: boolean
  dispatch: (action: PaneAction) => void
  onActive: () => void
  onOpen: (entry: Entry) => void
  onRename: (entry: Entry, name: string) => Promise<boolean>
  onCreated: (place: number, name: string) => void
  onTrash: (entries: Entry[], next: string | null) => void
  onCopy: (entries: Entry[], into: Into) => void
  onMove: (entries: Entry[], next: string | null, into: Into) => void
  onClipboard: (entries: Entry[]) => void
  onPaste: (moving: boolean) => void
  /** The folder in the other pane. Null if it isn't available. */
  copyTo: string | null
  other: Pane
  /** The sidebar's places, where items can be dropped. */
  shortcuts: Shortcut[]
  /** Where dragged items would go, if it's in this pane. */
  target: Target | null
  onTarget: (target: Target | null) => void
  onCrumb: (id: number) => void
  onSwitch: (slot: number) => void
}

export const focusList = (slot: number) =>
  document.querySelector<HTMLElement>(`[data-list="${slot}"]`)?.focus({ preventScroll: true })

export function PaneView({
  slot,
  active,
  pane,
  tabs,
  onTabs,
  showHidden,
  dispatch,
  onActive,
  onOpen,
  onRename,
  onCreated,
  onTrash,
  onCopy,
  onMove,
  onClipboard,
  onPaste,
  copyTo,
  other,
  shortcuts,
  target,
  onTarget,
  onCrumb,
  onSwitch,
}: Props) {
  const t = useTexts()
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  /** How far each tab is scrolled. */
  const scrolls = useRef(new Map<number, number>())
  const tab = tabs.active
  // biome-ignore lint/correctness/useExhaustiveDependencies: these belong to the tab where they were opened
  useEffect(() => {
    setEditing(false)
    setCreating(false)
  }, [tab])
  const refresh = () => dispatch({ type: 'refresh' })
  useCommands(active, () => setEditing(true), refresh)
  const shown = useRef(tab)
  useLayoutEffect(() => {
    if (shown.current === tab) return
    shown.current = tab
    // The other tab's list is gone. If it had keyboard focus, this one continues.
    if (document.activeElement === document.body) focusList(slot)
  }, [tab, slot])
  const { entries, error, sort, selected } = pane
  const rows = useMemo(
    () =>
      sortEntries(
        (entries ?? []).filter((e) => showHidden || !e.hidden),
        sort,
        t.locale,
      ),
    [entries, showHidden, sort, t.locale],
  )
  const chosen = rows.filter((e) => selected.has(e.id))
  const bytes = chosen.reduce((sum, e) => sum + (e.size ?? 0), 0)
  /** Both take the items away, so the keyboard continues from the next one. */
  const takeAway = (action: Props['onTrash']) => {
    // Only items the user can see. Hidden ones may still be selected.
    const last = chosen.at(-1)
    if (!last) return
    const next = rows[rows.indexOf(last) + 1] ?? rows.filter((e) => !selected.has(e.id)).at(-1)
    action(chosen, next?.name ?? null)
  }
  const trash = () => takeAway(onTrash)
  const move = (into = OTHER_PANE) => {
    if (into.place || copyTo !== null) takeAway((entries, next) => onMove(entries, next, into))
  }
  const copy = (into = OTHER_PANE) => {
    if (chosen.length && (into.place || copyTo !== null)) onCopy(chosen, into)
  }
  const { onPress, preview } = useDrag({
    slot,
    pane,
    other,
    shortcuts,
    chosen,
    onSelect: ({ id }) => dispatch({ type: 'select', selected: new Set([id]), focus: id, anchor: id }),
    onTarget,
    onDrop: (into, moving) => (moving ? move : copy)(into),
  })
  const paste = (moving: boolean) => {
    if (entries) onPaste(moving)
  }
  useClipboard(
    slot,
    () => chosen.length > 0 && onClipboard(chosen),
    () => paste(false),
  )
  const paneName = slot ? t.rightPane : t.leftPane
  const parent = pane.place.crumbs.at(-2)
  const goUp = () => parent && onCrumb(parent.id)
  const slow = useSlow(entries === null && !error, `${tab} ${pane.moves}`)

  return (
    <section
      className={active ? 'pane active' : 'pane'}
      aria-label={paneName}
      onFocusCapture={onActive}
      onPointerDownCapture={onActive}
      onKeyDown={(e) => {
        if (!e.metaKey || !e.shiftKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'n') return
        e.preventDefault()
        if (entries) setCreating(true)
      }}
    >
      <TabBar
        tabs={tabs.tabs}
        active={tab}
        onNew={() => onTabs({ type: 'new' })}
        onOpen={(tab) => onTabs({ type: 'open', tab })}
        onClose={(tab) => onTabs({ type: 'close', tab })}
        onMove={(tab, to) => onTabs({ type: 'move', tab, to })}
        onDone={() => focusList(slot)}
      />
      <PathBar
        key={`path-${tab}`}
        slot={slot}
        pane={pane}
        dispatch={dispatch}
        onParent={goUp}
        editing={editing}
        setEditing={setEditing}
        creating={creating}
        setCreating={setCreating}
        onCreated={onCreated}
        onCrumb={onCrumb}
        onDone={() => focusList(slot)}
      />
      <div className="columns">
        {COLUMNS.map((key) => {
          const on = sort.key === key
          const state = on ? (sort.descending ? 'down' : 'up') : 'none'
          return (
            <button
              key={key}
              type="button"
              className={`column ${key}`}
              aria-pressed={on}
              aria-label={t.sortBy(t[key], state)}
              // Start with the largest or newest first, but with A to Z for names.
              onClick={() =>
                dispatch({ type: 'sort', sort: { key, descending: on ? !sort.descending : key !== 'name' } })
              }
            >
              {t[key]}
              {on && <span aria-hidden="true">{sort.descending ? '↓' : '↑'}</span>}
            </button>
          )
        })}
      </div>
      <div className={target && !target.entry ? 'content target' : 'content'} data-drop={slot}>
        <FileList
          key={tab}
          start={scrolls.current.get(tab) ?? 0}
          onScroll={(top) => scrolls.current.set(tab, top)}
          slot={slot}
          label={`${t.files}, ${pane.place.name}`}
          pane={pane}
          rows={rows}
          dispatch={dispatch}
          onOpen={onOpen}
          onRename={onRename}
          onTrash={trash}
          onCopy={() => copy()}
          onMove={() => move()}
          onPress={onPress}
          target={target?.entry?.id ?? null}
          onPasteMove={() => paste(true)}
          onParent={goUp}
          onSwitch={onSwitch}
        />
        {error && (
          <div className="message" role="alert">
            <strong>{t.unavailable}</strong>
            <p>{errorText(t, error)}</p>
            <code>{pane.place.path}</code>
            {(error.code === 'diskOff' || error.code === 'notFound') && <p>{t.pairsUnchanged}</p>}
            <div className="actions">
              <button type="button" className="button" onClick={() => dispatch({ type: 'refresh' })}>
                {t.retry}
              </button>
              <button type="button" className="button" onClick={() => setEditing(true)}>
                {t.otherPath}
              </button>
            </div>
          </div>
        )}
        {entries && !rows.length && (
          <div className="message empty">
            <p>{entries.length ? t.onlyHidden : t.emptyFolder}</p>
          </div>
        )}
      </div>
      <footer className="status">
        <span>
          {error
            ? t.unavailable
            : slow
              ? t.loading
              : entries && (chosen.length ? t.selected(chosen.length, rows.length) : t.items(rows.length))}
          {bytes > 0 && ` · ${formatSize(bytes, t)}`}
        </span>
        {chosen.length > 0 && (
          <div className="actions">
            {copyTo !== null && (
              <>
                <button
                  type="button"
                  className="tool"
                  aria-label={t.copyTo(copyTo)}
                  title={`${t.copyTo(copyTo)} (⇧⌘C)`}
                  onClick={() => {
                    focusList(slot)
                    copy()
                  }}
                >
                  <Icon name="copy" />
                </button>
                <button
                  type="button"
                  className="tool"
                  aria-label={t.moveTo(copyTo)}
                  title={`${t.moveTo(copyTo)} (⇧⌘M)`}
                  onClick={() => {
                    focusList(slot)
                    move()
                  }}
                >
                  <Icon name="move" />
                </button>
              </>
            )}
            <button
              type="button"
              className="tool"
              aria-label={t.moveToTrash}
              title={`${t.moveToTrash} (⌘⌫)`}
              onClick={() => {
                focusList(slot)
                trash()
              }}
            >
              <Icon name="trash" />
            </button>
          </div>
        )}
      </footer>
      {preview}
    </section>
  )
}

/**
 * Copy and Paste in the Edit menu, also with ⌘C and ⌘V. macOS sends them to the page, not to the list.
 * In text fields they keep working on text.
 */
function useClipboard(slot: number, onCopy: () => void, onPaste: () => void) {
  const actions = useRef({ copy: onCopy, paste: onPaste })
  actions.current = { copy: onCopy, paste: onPaste }
  useEffect(() => {
    const inList = () => document.activeElement?.getAttribute('data-list') === String(slot)
    // Without this, macOS turns the commands off when no text is selected.
    const allow = (e: Event) => inList() && e.preventDefault()
    const run = (e: Event) => {
      if (!inList()) return
      e.preventDefault()
      actions.current[e.type as 'copy' | 'paste']()
    }
    for (const name of ['beforecopy', 'beforepaste']) document.addEventListener(name, allow)
    for (const name of ['copy', 'paste']) document.addEventListener(name, run)
    return () => {
      for (const name of ['beforecopy', 'beforepaste']) document.removeEventListener(name, allow)
      for (const name of ['copy', 'paste']) document.removeEventListener(name, run)
    }
  }, [slot])
}

/** ⇧⌘G goes to a path and ⌘R refreshes, in the active pane, wherever the keyboard is. */
function useCommands(active: boolean, onPath: () => void, onRefresh: () => void) {
  const now = useRef({ active, onPath, onRefresh })
  now.current = { active, onPath, onRefresh }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { active, onPath, onRefresh } = now.current
      if (!active || !e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const key = e.key.toLowerCase()
      const run = key === 'g' && e.shiftKey ? onPath : key === 'r' && !e.shiftKey ? onRefresh : null
      if (!run) return
      e.preventDefault()
      if (!e.repeat) run()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

/** Show "Loading…" only if it takes long enough to notice. */
function useSlow(waiting: boolean, move: string): boolean {
  const [slow, setSlow] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: start the timer again for each folder
  useEffect(() => {
    setSlow(false)
    if (!waiting) return
    const timer = setTimeout(() => setSlow(true), 250)
    return () => clearTimeout(timer)
  }, [waiting, move])
  return slow
}
