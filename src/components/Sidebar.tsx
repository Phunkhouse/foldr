import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from 'react'
import type { Pair, Place, Places, Shortcut, Two } from '../api'
import * as api from '../api'
import { formatSize } from '../format'
import { useTexts } from '../i18n'
import { Icon } from './icons'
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
  /** Changes when free space may have changed. */
  changes: number
  onOpen: (place: Place, otherPane: boolean) => void
  /** Finishes when the disk is ejected, or when it couldn't be. */
  onEject: (disk: Place) => Promise<void>
  onError: (error: unknown) => void
}

export function Sidebar(props: Props) {
  const { folded, pairs, current, places, actions, at, changes, onOpen, onEject, onError } = props
  const t = useTexts()
  const add = useRef<HTMLButtonElement>(null)
  const [managing, setManaging] = useState(false)
  const { favorites, locations, change } = usePlaces(changes, onError)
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

  const spot = (shortcut: Shortcut) => (
    <SpotButton
      key={shortcut.place.id}
      shortcut={shortcut}
      folded={folded}
      current={shortcut.place.id === here}
      onOpen={(e) => onOpen(shortcut.place, e.altKey)}
      onUnpin={() => unpin(shortcut.place)}
      onEject={() => eject(shortcut.place)}
      ejecting={ejecting !== null}
    />
  )
  return (
    <nav className={folded ? 'sidebar folded' : 'sidebar'} aria-label={t.sidebar} onKeyDown={moveFocus}>
      <section aria-label={t.pairs}>
        <div className="sidebar-title">
          {!folded && <h2>{t.pairs}</h2>}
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
        {pairs.map((pair) => (
          <button
            key={pair.id}
            type="button"
            className="spot"
            aria-label={pair.name}
            title={pair.name}
            aria-pressed={pair.id === current}
            onClick={() => actions.open(pair.id)}
          >
            {folded ? <span className="initials">{initials(pair.name)}</span> : <Icon name="pair" />}
            {!folded && <span className="spot-name">{pair.name}</span>}
          </button>
        ))}
      </section>
      {favorites.length > 0 && (
        <section aria-label={t.favorites}>
          {!folded && (
            <div className="sidebar-title">
              <h2>{t.favorites}</h2>
              <button
                ref={pin}
                type="button"
                className="tool"
                aria-label={pinLabel}
                title={pinLabel}
                // It stays focusable, so the keyboard doesn't lose its place after pinning.
                aria-disabled={known}
                onClick={() => known || change(() => api.pinFolder(at.id))}
              >
                <Icon name="add" />
              </button>
            </div>
          )}
          {favorites.map(spot)}
        </section>
      )}
      {locations.length > 0 && (
        <section aria-label={t.locations}>
          {!folded && (
            <div className="sidebar-title">
              <h2>{t.locations}</h2>
            </div>
          )}
          {locations.map(spot)}
        </section>
      )}
      {managing && (
        <Popover label={t.savedPairs} anchor={add} align="left" onClose={() => setManaging(false)}>
          <PairsPanel pairs={pairs} places={places} actions={actions} onSaved={() => setManaging(false)} />
        </Popover>
      )}
    </nav>
  )
}

type SpotProps = {
  shortcut: Shortcut
  folded: boolean
  current: boolean
  onOpen: (e: MouseEvent) => void
  onUnpin: () => void
  onEject: () => void
  /** One disk at a time. */
  ejecting: boolean
}

function SpotButton({ shortcut, folded, current, onOpen, onUnpin, onEject, ejecting }: SpotProps) {
  const t = useTexts()
  const { place, spot, free, ejectable } = shortcut
  const name = spot === 'home' ? t.home : place.name
  const space = free === null ? null : formatSize(free, t)
  const label = space ? `${name}, ${t.freeSpace(space)}` : name
  // Pinned folders can have the same name.
  const title = [label, spot === 'folder' && place.path, t.otherPaneHint].filter(Boolean).join('\n')
  const pinned = spot === 'folder'
  return (
    <div className="spot-row">
      <button
        type="button"
        className="spot"
        aria-label={label}
        title={title}
        aria-current={current ? 'location' : undefined}
        onClick={onOpen}
      >
        <Icon name={spot} />
        {!folded && <span className="spot-name">{name}</span>}
        {!folded && space && <small>{space}</small>}
      </button>
      {!folded && pinned && (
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
      {!folded && ejectable && (
        <button
          type="button"
          className="tool"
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

/** “Sort downloads” becomes SD. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join('')

/** Reads the places again when a disk connects or disconnects, and when the user returns to Foldr. */
function usePlaces(changes: number, onError: (error: unknown) => void) {
  const [places, setPlaces] = useState<Places>({ favorites: [], locations: [] })
  const report = useRef(onError)
  report.current = onError
  const latest = useRef(0)
  const load = useRef(() => {
    const now = ++latest.current
    api.listPlaces().then(
      // An earlier answer can arrive later.
      (found) => now === latest.current && setPlaces(found),
      (error) => now === latest.current && report.current(error),
    )
  }).current
  /** Pins or removes a folder. The answer is newer than any list that's still being read. */
  const change = async (ask: () => Promise<Places>) => {
    try {
      const found = await ask()
      latest.current++
      setPlaces(found)
    } catch (error) {
      report.current(error)
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after every change
  useEffect(load, [load, changes])
  useEffect(() => {
    // Without this, the list still updates when the user returns to Foldr.
    api.watchDisks(load).catch(() => {})
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])
  return { ...places, change }
}
