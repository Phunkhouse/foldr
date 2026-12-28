import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from 'react'
import type { Pair, Place, Point, Shortcut, Two } from '../api'
import * as api from '../api'
import { formatSize } from '../format'
import { useTexts } from '../i18n'
import type { MenuGroups, OpenMenu } from '../menu'
import { type PlaceLists, placeName } from '../places'
import { useUnfold } from '../unfold'
import { Icon } from './icons'
import { PairMark } from './PairLook'
import { PairPicker } from './PairPicker'
import { type PairActions, PairsPanel } from './PairsPanel'
import { Popover } from './Popover'

type Props = {
  folded: boolean
  pairs: Pair[]
  /** The open pair, while both panes still show its folders. */
  current: string | null
  places: Two<Place>
  actions: PairActions
  /** The folder of the active pane. */
  at: Place
  lists: PlaceLists
  /** Dragged items would go to this place. */
  target: number | null
  onOpen: (place: Place, otherPane: boolean) => void
  onOpenTab: (place: Place) => void
  onShow: (place: Place) => void
  onMenu: OpenMenu
  /** Finishes when the disk is ejected, or when it couldn't be. */
  onEject: (disk: Place) => Promise<void>
}

export function Sidebar(props: Props) {
  const {
    folded,
    pairs,
    current,
    places,
    actions,
    at,
    lists,
    target,
    onOpen,
    onEject,
    onOpenTab,
    onShow,
    onMenu,
  } = props
  const t = useTexts()
  const add = useRef<HTMLButtonElement>(null)
  const [managing, setManaging] = useState(false)
  const { favorites, locations, change } = lists
  const pin = useRef<HTMLButtonElement>(null)
  const [ejecting, setEjecting] = useState<number | null>(null)
  // The nearest place above the open folder, or the folder itself.
  const ids = new Set([...favorites, ...locations].map((s) => s.place.id))
  const here = at.crumbs.filter((c) => ids.has(c.id)).at(-1)?.id

  const known = ids.has(at.id)
  const pinLabel = known ? t.alreadyInSidebar(at.name) : t.pin(at.name)

  const unpin = async ({ id }: Place) => {
    await change(() => api.unpinFolder(id))
    // The button that had the keyboard is gone.
    pin.current?.focus()
  }
  const eject = async (disk: Place) => {
    setEjecting(disk.id)
    await onEject(disk)
    setEjecting(null)
  }

  /** What the open menu belongs to: the ID of a place or a pair. */
  const [menuFor, setMenuFor] = useState<number | string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  /** The pair whose icon and color are being chosen, its button, and where the panel opens. */
  const [picking, setPicking] = useState<{ id: string; button: HTMLElement; at: Point } | null>(null)
  const picked = pairs.find((p) => p.id === picking?.id)
  const bar = useRef<HTMLElement>(null)
  const held = managing || menuFor !== null || renaming !== null || !!picked
  const over = useUnfold(bar, folded, held)
  const openMenu = async (e: MouseEvent, id: number | string, groups: MenuGroups) => {
    setMenuFor(id)
    await onMenu(e, groups)
    setMenuFor(null)
  }
  const placeMenu = (e: MouseEvent, { place, spot, ejectable }: Shortcut) =>
    openMenu(e, place.id, [
      [
        { text: t.open, run: () => onOpen(place, false) },
        { text: t.openInOtherPane, run: () => onOpen(place, true) },
        { text: t.openInNewTab, run: () => onOpenTab(place) },
      ],
      [{ text: t.showInFinder, run: () => onShow(place) }],
      [
        spot !== 'disk' && spot !== 'cloud' && { text: t.removeFromFavorites, run: () => unpin(place) },
        ejectable && { text: t.ejectDisk, off: ejecting !== null, run: () => eject(place) },
      ],
    ])
  const pick = (id: string, button: HTMLElement) => {
    // Beside the open sidebar, which is still opening if it was folded.
    const { left, top } = button.getBoundingClientRect()
    setPicking({ id, button, at: { x: left + 212, y: top - 12 } })
  }
  const closePicker = () => {
    setPicking(null)
    picking?.button.focus()
  }
  const pairMenu = (e: MouseEvent<HTMLElement>, pair: Pair) => {
    const button = e.currentTarget
    return openMenu(e, pair.id, [
      [{ text: t.open, run: () => actions.open(pair.id) }],
      [
        { text: t.rename, run: () => setRenaming(pair.id) },
        { text: t.changeLook, run: () => pick(pair.id, button) },
        { text: t.replacePair, off: pair.id === current, run: () => actions.replace(pair.id) },
      ],
      [{ text: t.removePair, run: () => actions.removeNow(pair) }],
    ])
  }

  const spot = (shortcut: Shortcut) => (
    <SpotButton
      key={shortcut.place.id}
      shortcut={shortcut}
      folded={folded}
      current={shortcut.place.id === here}
      target={shortcut.place.id === target}
      menuOpen={shortcut.place.id === menuFor}
      onMenu={(e) => placeMenu(e, shortcut)}
      onOpen={(e) => onOpen(shortcut.place, e.altKey)}
      onUnpin={() => unpin(shortcut.place)}
      onEject={() => eject(shortcut.place)}
      ejecting={ejecting !== null}
    />
  )
  return (
    <nav
      ref={bar}
      className={`sidebar${folded ? ' folded' : ''}${over ? ' over' : ''}`}
      aria-label={t.sidebar}
      onKeyDown={moveFocus}
    >
      <div className="sidebar-panel">
        <section aria-label={t.pairs}>
          <div className="sidebar-title">
            <h2 className="fade">{t.pairs}</h2>
            <button
              ref={add}
              type="button"
              className="tool"
              aria-label={t.managePairs}
              title={t.managePairs}
              aria-expanded={managing}
              onClick={() => setManaging(!managing)}
            >
              <Icon name="add" />
            </button>
          </div>
          {pairs.map((pair) =>
            pair.id === renaming ? (
              <PairName
                key={pair.id}
                pair={pair}
                onRename={actions.rename}
                onClose={() => setRenaming(null)}
              />
            ) : (
              <button
                key={pair.id}
                type="button"
                className={pair.id === menuFor || pair.id === picking?.id ? 'spot menu-open' : 'spot'}
                onContextMenu={(e) => pairMenu(e, pair)}
                aria-label={pair.name}
                title={folded ? undefined : pair.name}
                aria-pressed={pair.id === current}
                onClick={() => actions.open(pair.id)}
              >
                <span className="spot-in">
                  <PairMark name={pair.name} look={pair} wide={!folded} />
                  <span className="spot-name fade">{pair.name}</span>
                </span>
              </button>
            ),
          )}
        </section>
        {/* The + button stays when every favorite is removed. */}
        {(favorites.length > 0 || locations.length > 0) && (
          <section aria-label={t.favorites}>
            <div className="sidebar-title">
              <h2 className="fade">{t.favorites}</h2>
              <button
                ref={pin}
                type="button"
                className="tool fade"
                aria-label={pinLabel}
                title={pinLabel}
                // It stays focusable, so the keyboard doesn't lose its place after pinning.
                aria-disabled={known}
                onClick={() => known || change(() => api.pinFolder(at.id))}
              >
                <Icon name="add" />
              </button>
            </div>
            {favorites.map(spot)}
          </section>
        )}
        {locations.length > 0 && (
          <section aria-label={t.locations}>
            <div className="sidebar-title">
              <h2 className="fade">{t.locations}</h2>
            </div>
            {locations.map(spot)}
          </section>
        )}
      </div>
      {managing && (
        <Popover label={t.savedPairs} anchor={add} align="left" onClose={() => setManaging(false)}>
          <PairsPanel pairs={pairs} places={places} actions={actions} onSaved={() => setManaging(false)} />
        </Popover>
      )}
      {picking && picked && (
        <PairPicker
          key={picked.id}
          name={picked.name}
          look={picked}
          anchor={picking.at}
          onPick={(look) => actions.style(picked.id, look)}
          onClose={closePicker}
        />
      )}
    </nav>
  )
}

type PairNameProps = { pair: Pair; onRename: PairActions['rename']; onClose: () => void }

/** Edits a pair's name in its row. */
function PairName({ pair, onRename, onClose }: PairNameProps) {
  const t = useTexts()
  const input = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  useEffect(() => input.current?.select(), [])
  const finish = async (how: 'enter' | 'blur') => {
    const name = input.current?.value.trim() ?? ''
    // Closing the field also removes its focus, which must not rename again.
    if (busy.current) return
    busy.current = true
    const done = name === pair.name || (await onRename(pair.id, name))
    if (done || how === 'blur') onClose()
    else busy.current = false
  }
  return (
    <input
      ref={input}
      type="text"
      className="pair-name"
      defaultValue={pair.name}
      maxLength={80}
      aria-label={t.pairName(pair.name)}
      onBlur={() => document.hasFocus() && void finish('blur')}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') void finish('enter')
        else if (e.key === 'Escape') {
          busy.current = true
          onClose()
        }
      }}
    />
  )
}

type SpotProps = {
  shortcut: Shortcut
  folded: boolean
  current: boolean
  target: boolean
  menuOpen: boolean
  onMenu: (e: MouseEvent) => void
  onOpen: (e: MouseEvent) => void
  onUnpin: () => void
  onEject: () => void
  /** One disk at a time. */
  ejecting: boolean
}

function SpotButton(props: SpotProps) {
  const { shortcut, folded, current, target, menuOpen, onMenu, onOpen, onUnpin, onEject, ejecting } = props
  const t = useTexts()
  const { place, spot, free, ejectable } = shortcut
  const name = placeName(shortcut, t)
  const space = free === null ? null : formatSize(free, t)
  const label = space ? `${name}, ${t.freeSpace(space)}` : name
  // Pinned folders can have the same name.
  const title = [label, spot === 'folder' && place.path, t.otherPaneHint].filter(Boolean).join('\n')
  const pinned = spot === 'folder'
  return (
    <div className="spot-row" data-place={place.id}>
      <button
        type="button"
        onContextMenu={onMenu}
        className={`spot${target ? ' target' : ''}${menuOpen ? ' menu-open' : ''}`}
        aria-label={label}
        // The open panel already shows the name, and a tooltip would cover the places below.
        title={folded ? undefined : title}
        aria-current={current ? 'location' : undefined}
        onClick={onOpen}
      >
        <span className="spot-in">
          {/* The Mac's own disk and an external one look different, also when only icons are shown. */}
          <Icon name={spot === 'disk' && !ejectable ? 'laptop' : spot} />
          <span className="spot-name fade">{name}</span>
          {space && <small className="fade">{space}</small>}
        </span>
      </button>
      {pinned && (
        <button
          type="button"
          className="tool unpin"
          aria-label={t.unpin(name)}
          title={t.unpin(name)}
          onClick={onUnpin}
        >
          <Icon name="close" />
        </button>
      )}
      {ejectable && (
        <button
          type="button"
          className="tool fade"
          aria-label={t.eject(name)}
          title={t.eject(name)}
          disabled={ejecting}
          onClick={onEject}
        >
          <Icon name="eject" />
        </button>
      )}
    </div>
  )
}

/** ↑ and ↓ move along the whole sidebar, so Tab isn't the only way through it. */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
  if (!step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
  const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('.spot')]
  const next = buttons[buttons.indexOf(e.target as HTMLElement) + step]
  // The panel for pairs is inside the sidebar too, but it has its own fields.
  if (!next || (e.target as HTMLElement).closest('.popover')) return
  e.preventDefault()
  next.focus()
}
