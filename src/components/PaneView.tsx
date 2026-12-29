import { type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Entry, PathFormat, Point, Shortcut, Sort } from '../api'
import { type Into, OTHER_PANE, type Target, useDrag } from '../drag'
import { formatSize } from '../format'
import { errorText, useTexts } from '../i18n'
import { SIZES } from '../layout'
import { type OpenMenu, short } from '../menu'
import type { Pane, PaneAction, Tabs, TabsAction } from '../pane'
import { GROUP_KEYS, groupEntries, lastColumn, orderOf, SORT_KEYS, sortEntries, usualSort } from '../sort'
import { FileList } from './FileList'
import { Icon } from './icons'
import { PaneTools } from './PaneTools'
import { PathBar } from './PathBar'
import { TabBar } from './TabBar'

/** Opening more items at once is probably a mistake. */
const MAX_OPEN = 20
const PATH_FORMATS: PathFormat[] = ['terminal', 'full', 'url', 'name', 'windows']

type Props = {
  slot: number
  active: boolean
  /** The place for the buttons in the title bar, if this pane is active. */
  tools: HTMLElement | null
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
  /** Without entries, it's the path of the open folder. */
  onCopyPath: (entries: Entry[], format: PathFormat) => void
  /** These add new items to the open folder. */
  onDuplicate: (entries: Entry[]) => void
  onCompress: (entries: Entry[]) => void
  onExtract: (archive: Entry) => void
  /** The folder in the other pane. Null if it isn't available. */
  copyTo: string | null
  other: Pane
  /** The sidebar's places, where items can be dropped. */
  shortcuts: Shortcut[]
  /** Where dragged items would go, if it's in this pane. */
  target: Target | null
  onTarget: (target: Target | null) => void
  /** Opens these items, folders in new tabs. */
  onOpenAll: (entries: Entry[]) => void
  onOpenTab: (entry: Entry) => void
  onMenu: OpenMenu
  /** Selects the items in Finder, or without them, the open folder. */
  onShow: (entries: Entry[] | null) => void
  onPasteInto: (folder: Entry) => void
  /** Without an entry, it's about the open folder. */
  onInfo: (entry: Entry | null, at: Point) => void
  onShare: (entries: Entry[], at: Point) => void
  /** Opens it in the app chosen in the menu. */
  onOpenWith: (entry: Entry) => void
  /** Adds the folder to the favorites or removes it. Without an entry, it's the open folder. */
  onFavorite: (entry: Entry | null, add: boolean) => void
  onCrumb: (id: number, byMouse?: boolean) => void
  onSwitch: (slot: number) => void
}

/** `byMouse` leaves out the outline that shows where the keyboard is. */
export const focusList = (slot: number, byMouse = false) =>
  document.querySelector<HTMLElement>(`[data-list="${slot}"]`)?.focus({
    preventScroll: true,
    ...(byMouse && { focusVisible: false }),
  } as FocusOptions)

export function PaneView({
  slot,
  active,
  tools,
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
  onCopyPath,
  onDuplicate,
  onCompress,
  onExtract,
  copyTo,
  other,
  shortcuts,
  target,
  onTarget,
  onOpenAll,
  onOpenTab,
  onMenu,
  onShow,
  onPasteInto,
  onInfo,
  onShare,
  onOpenWith,
  onFavorite,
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
  // The panel belongs to the title bar's buttons, which now act on the other pane.
  useEffect(() => {
    if (!active) setCreating(false)
  }, [active])
  const refresh = () => dispatch({ type: 'refresh' })
  useCommands(
    active,
    () => setEditing(true),
    refresh,
    (thumbnails) => dispatch({ type: 'view', thumbnails }),
    pane.thumbnails ? (steps) => dispatch({ type: 'resize', size: pane.size + steps * SIZES.step }) : null,
  )
  const shown = useRef(tab)
  useLayoutEffect(() => {
    if (shown.current === tab) return
    shown.current = tab
    // The other tab's list is gone. If it had keyboard focus, this one continues.
    if (document.activeElement === document.body) focusList(slot)
  }, [tab, slot])
  const { entries, error, sort, shown: listed, selected } = pane
  // After midnight, the groups must change together with the dates in the rows.
  const today = new Date().toDateString()
  const { rows, groups } = useMemo(() => {
    const visible = (entries ?? []).filter((e) => showHidden || !e.hidden)
    const sorted = sortEntries(visible, listed, t.locale)
    const groups = groupEntries(sorted, listed, t, new Date(today))
    return { rows: listed.group ? groups.flatMap((g) => g.entries) : sorted, groups }
  }, [entries, showHidden, listed, t, today])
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
    onStart: ({ id }) =>
      dispatch(
        chosen.some((e) => e.id === id)
          ? { type: 'keep' }
          : { type: 'select', selected: new Set([id]), focus: id, anchor: id },
      ),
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
  // The list can be read again while a menu is open, which gives the items new IDs.
  const latest = {
    chosen,
    copy,
    move,
    trash,
    paste,
    onOpenAll,
    onOpenTab,
    onShow,
    onPasteInto,
    onFavorite,
    onCopyPath,
    onDuplicate,
    onCompress,
    onExtract,
  }
  const now = useRef(latest)
  now.current = latest
  /** The folder with this name in the open folder, or without a name, the open folder. */
  const favorite = (entry: Entry | null, run: (add: boolean) => void) => {
    const { crumbs } = pane.place
    const shown = shortcuts.find(({ place }) =>
      entry
        ? place.crumbs.at(-2)?.id === pane.place.id && place.crumbs.at(-1)?.name === entry.name
        : place.id === crumbs.at(-1)?.id,
    )
    // Disks are always in the sidebar.
    const off = shown?.spot === 'disk' || shown?.spot === 'cloud'
    const add = !shown || off
    return { text: add ? t.addToFavorites : t.removeFromFavorites, off, run: () => run(add) }
  }
  const copyPath = (entries: () => Entry[]) => ({
    text: t.copyPath,
    submenu: PATH_FORMATS.map((format) => ({
      text: t.pathFormats[format],
      run: () => now.current.onCopyPath(entries(), format),
    })),
  })
  const itemMenu = (e: MouseEvent, items: Entry[]) => {
    const point = { x: e.clientX, y: e.clientY }
    const [first] = items
    const only = items.length === 1 ? first : undefined
    const folder = only?.kind === 'folder' ? only : undefined
    const one = (run: (entry: Entry) => void) => () => {
      const [entry] = now.current.chosen
      if (entry) run(entry)
    }
    const { crumbs } = other.place
    const at = crumbs.findIndex((c) => c.id === pane.place.id)
    // The other pane shows the same folder, or one inside a selected folder.
    const inside = at >= 0 && (at === crumbs.length - 1 || items.some((i) => i.name === crumbs[at + 1]?.name))
    const toOther = { off: copyTo === null || inside }
    const target = short(copyTo ?? other.place.name)
    return onMenu(e, [
      [
        {
          text: t.open,
          key: 'open',
          off: items.length > MAX_OPEN,
          run: () => (only ? one(onOpen)() : now.current.onOpenAll(now.current.chosen)),
        },
        only &&
          !folder &&
          !only.name.toLowerCase().endsWith('.app') && {
            text: t.openWith,
            openWith: { entry: only.id, defaultText: t.defaultApp, otherText: t.otherApp },
            run: () => onOpenWith(only),
          },
        folder && { text: t.openInNewTab, run: one((entry) => now.current.onOpenTab(entry)) },
        folder && favorite(folder, (add) => one((entry) => now.current.onFavorite(entry, add))()),
      ],
      [
        { text: t.copyTo(target), key: 'copyTo', ...toOther, run: () => now.current.copy() },
        { text: t.moveTo(target), key: 'moveTo', ...toOther, run: () => now.current.move() },
      ],
      [{ text: t.moveToTrash, key: 'trash', run: () => now.current.trash() }],
      [
        only && { text: t.getInfo, key: 'info', run: one((entry) => onInfo(entry, point)) },
        only && {
          text: t.rename,
          key: 'rename',
          run: one((entry) => dispatch({ type: 'rename', id: entry.id })),
        },
        only?.kind === 'file' && only.name.toLowerCase().endsWith('.zip')
          ? { text: t.extract, run: one((entry) => now.current.onExtract(entry)) }
          : {
              text: only ? t.compress(short(only.name)) : t.compressAll(items.length),
              run: () => now.current.onCompress(now.current.chosen),
            },
        { text: t.duplicate, key: 'duplicate', run: () => now.current.onDuplicate(now.current.chosen) },
        { text: t.copy, key: 'copy', run: () => onClipboard(now.current.chosen) },
        folder
          ? {
              text: t.pasteInto(short(folder.name)),
              needsFiles: true,
              run: one((entry) => now.current.onPasteInto(entry)),
            }
          : { text: t.paste, key: 'paste', needsFiles: true, run: () => now.current.paste(false) },
        copyPath(() => now.current.chosen),
      ],
      [{ text: t.share, key: 'share', run: () => onShare(now.current.chosen, point) }],
      [{ text: t.showInFinder, run: () => now.current.onShow(now.current.chosen) }],
    ])
  }
  const openMenu = (e: MouseEvent<HTMLElement>) => {
    const at = e.target as Element
    // Text fields keep the menu for text.
    if (at.closest('input')) return
    const id = at.closest('[data-entry]')?.getAttribute('data-entry')
    const entry = rows.find((r) => String(r.id) === id)
    focusList(slot, true)
    if (entry) {
      const inSelection = selected.has(entry.id)
      dispatch(
        inSelection
          ? { type: 'keep' }
          : { type: 'select', selected: new Set([entry.id]), focus: entry.id, anchor: entry.id },
      )
      return void itemMenu(e, inSelection ? chosen : [entry])
    }
    const off = !entries
    void onMenu(e, [
      [
        { text: t.newFolder, key: 'newFolder', off, run: () => setCreating(true) },
        { text: t.paste, key: 'paste', off, needsFiles: true, run: () => now.current.paste(false) },
        { ...copyPath(() => []), off },
      ],
      [{ ...favorite(null, (add) => now.current.onFavorite(null, add)), ...(off && { off }) }],
      [
        {
          text: t.getInfo,
          key: 'info',
          off,
          run: () => onInfo(null, { x: e.clientX, y: e.clientY }),
        },
        { text: t.showInFinder, off, run: () => now.current.onShow(null) },
      ],
    ])
  }
  const [usual, reverse] = t.orders[orderOf(sort.key)]
  const isUsual = sort.descending === usualSort(sort.key).descending
  const sortMenu = (e: MouseEvent, at?: Point) => {
    const to = (next: Sort) => () => dispatch({ type: 'sort', sort: next })
    const order = (text: string, same: boolean) => ({
      text,
      checked: same === isUsual,
      run: to({ ...sort, descending: same === usualSort(sort.key).descending }),
    })
    focusList(slot, true)
    void onMenu(
      e,
      [
        [
          { text: t.sortHeading, heading: true },
          ...SORT_KEYS.map((key) => ({
            text: t[key],
            checked: key === sort.key,
            // Choosing the same one again keeps its direction.
            run: to(key === sort.key ? sort : { ...sort, ...usualSort(key) }),
          })),
        ],
        [order(usual, true), order(reverse, false)],
        [
          {
            text: t.groupHeading(sort.group ? t[sort.group] : null),
            submenu: [
              { text: t.notGrouped, checked: !sort.group, run: to({ ...sort, group: undefined }) },
              ...GROUP_KEYS.map((key, i) => ({
                text: t[key],
                checked: key === sort.group,
                line: i === 0,
                run: to({ ...sort, group: key }),
              })),
            ],
          },
        ],
      ],
      at,
    )
  }
  /** ⌘I: about the selected item, or the open folder if nothing is selected. */
  const showInfo = () => {
    const [entry] = chosen
    if (!entries || chosen.length > 1) return
    const near = entry && document.getElementById(`row-${slot}-${entry.id}`)
    const box = (near ?? document.querySelector(`[data-list="${slot}"]`))?.getBoundingClientRect()
    if (box) onInfo(entry ?? null, { x: box.left + 40, y: near ? box.bottom : box.top + 8 })
  }
  const paneName = slot ? t.rightPane : t.leftPane
  const parent = pane.place.crumbs.at(-2)
  const goUp = (byMouse = false) => parent && onCrumb(parent.id, byMouse)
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
      {tools &&
        createPortal(
          <PaneTools
            pane={pane}
            dispatch={dispatch}
            onParent={goUp}
            creating={creating}
            setCreating={setCreating}
            onCreated={onCreated}
            onDone={(byMouse) => focusList(slot, byMouse)}
            sortTitle={t.sortedBy(t[sort.key], isUsual ? usual : reverse, sort.group ? t[sort.group] : null)}
            onSort={sortMenu}
          />,
          tools,
        )}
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
        editing={editing}
        setEditing={setEditing}
        onCrumb={onCrumb}
        onDone={() => focusList(slot)}
      />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the Sort and group button opens the same menu */}
      <div className="columns" hidden={pane.thumbnails} onContextMenu={sortMenu}>
        {(['name', 'size', lastColumn(listed)] as const).map((key, i) => {
          const on = listed.key === key
          const state = on ? (listed.descending ? 'down' : 'up') : 'none'
          return (
            <button
              key={key}
              type="button"
              className={i === 2 ? 'column last' : `column ${key}`}
              aria-pressed={on}
              aria-label={t.sortBy(t[key], state)}
              onClick={() =>
                dispatch({
                  type: 'sort',
                  sort: { ...sort, ...(on ? { key, descending: !listed.descending } : usualSort(key)) },
                })
              }
            >
              <span className="column-name">{t[key]}</span>
              {on && <span aria-hidden="true">{listed.descending ? '↓' : '↑'}</span>}
            </button>
          )
        })}
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: every action in the menu also works another way */}
      <div
        className={target && !target.entry ? 'content target' : 'content'}
        data-drop={slot}
        onContextMenu={openMenu}
      >
        <FileList
          key={tab}
          start={scrolls.current.get(tab) ?? 0}
          onScroll={(top) => scrolls.current.set(tab, top)}
          slot={slot}
          label={`${t.files}, ${pane.place.name}`}
          pane={pane}
          rows={rows}
          groups={groups}
          dispatch={dispatch}
          onOpen={onOpen}
          onRename={onRename}
          onTrash={trash}
          onCopy={() => copy()}
          onMove={() => move()}
          onPress={onPress}
          target={target?.entry?.id ?? null}
          onPasteMove={() => paste(true)}
          onInfo={showInfo}
          onDuplicate={() => chosen.length > 0 && onDuplicate(chosen)}
          onParent={() => goUp()}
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
        {pane.thumbnails && (
          <label className="zoom">
            <Icon name="pictures" />
            <input
              type="range"
              min={SIZES.min}
              max={SIZES.max}
              step={SIZES.step}
              value={pane.size}
              aria-label={t.thumbnailSize}
              title={`${t.thumbnailSize} (⌘+, ⌘−)`}
              onChange={(e) => dispatch({ type: 'resize', size: e.target.valueAsNumber })}
              // After the mouse, the arrow keys belong to the list again.
              onPointerUp={() => focusList(slot, true)}
            />
            <Icon name="pictures" />
          </label>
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

/**
 * ⇧⌘G goes to a path, ⌘R refreshes, ⌘1 shows thumbnails and ⌘2 the list, and ⌘+ and ⌘− resize thumbnails, in
 * the active pane, wherever the keyboard is.
 */
function useCommands(
  active: boolean,
  onPath: () => void,
  onRefresh: () => void,
  onView: (thumbnails: boolean) => void,
  /** Null if the pane doesn't show thumbnails. */
  onResize: ((steps: number) => void) | null,
) {
  const now = useRef({ active, onPath, onRefresh, onView, onResize })
  now.current = { active, onPath, onRefresh, onView, onResize }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { active, onPath, onRefresh, onView, onResize } = now.current
      if (!active || !e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const key = e.key.toLowerCase()
      // Czech keyboards have letters on the number keys, so check the key itself.
      const digit = e.shiftKey ? null : /^(?:Digit|Numpad)([12])$/.exec(e.code)?.[1]
      const steps = digit ? 0 : zoomSteps(e)
      if (steps && onResize) {
        e.preventDefault()
        // Holding the key continues.
        return onResize(steps)
      }
      const run = digit
        ? () => onView(digit === '1')
        : key === 'g' && e.shiftKey
          ? onPath
          : key === 'r' && !e.shiftKey
            ? onRefresh
            : null
      if (!run) return
      e.preventDefault()
      if (!e.repeat) run()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

/** The character comes first, because it can be on another key. On a Czech keyboard, the key for + in ⌘+ has an accent. */
function zoomSteps({ key, code }: KeyboardEvent): number {
  if (key === '+' || key === '=') return 1
  if (key === '-' || key === '_') return -1
  return code === 'Equal' ? 1 : code === 'Minus' ? -1 : 0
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
