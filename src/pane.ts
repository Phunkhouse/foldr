import { type Dispatch, useEffect, useReducer } from 'react'
import type { AppError, Entry, Place, Sort } from './api'
import * as api from './api'

export type Pane = {
  place: Place
  back: Place[]
  forward: Place[]
  sort: Sort
  /** Null while a new folder is loading. */
  entries: Entry[] | null
  error: AppError | null
  selected: ReadonlySet<number>
  focus: number | null
  anchor: number | null
  /** Changes each time the folder needs to be read again. */
  request: number
  /** The last request that finished. */
  finished: number
  /** Something changed while the folder was loading, so read it once more. */
  again: boolean
  /** Changes when the user goes to another folder, so the list can animate once. */
  moves: number
  direction: -1 | 0 | 1
  /** Select this item once it's listed: the folder the user came from, or a new or renamed item. */
  choose: string | null
  /** Changes when a new or renamed item is selected, so the list can scroll to it. */
  reveal: number
  /** The item whose name is being edited. */
  renaming: number | null
}

export type PaneAction =
  | { type: 'go'; place: Place }
  | { type: 'back' }
  | { type: 'forward' }
  | { type: 'refresh' }
  | { type: 'rename'; id: number | null }
  /** Foldr created an item in this place, or renamed the one with this ID. */
  | { type: 'changed'; place: number; name: string; id?: number }
  /** These items are in the Trash. `next` is the name of the item to continue from. */
  | { type: 'trashed'; place: number; ids: ReadonlySet<number>; next: string | null }
  | { type: 'loaded'; place: number; request: number; entries: Entry[] }
  | { type: 'failed'; place: number; request: number; error: AppError }
  | { type: 'sort'; sort: Sort }
  | { type: 'select'; selected: ReadonlySet<number>; focus: number | null; anchor: number | null }

export const newPane = ({ place, sort }: { place: Place; sort: Sort }): Pane => ({
  place,
  sort,
  back: [],
  forward: [],
  entries: null,
  error: null,
  selected: new Set(),
  focus: null,
  anchor: null,
  request: 0,
  finished: -1,
  again: false,
  moves: 0,
  direction: 0,
  choose: null,
  reveal: 0,
  renaming: null,
})

function moveTo(
  pane: Pane,
  place: Place,
  direction: Pane['direction'],
  history: Pick<Pane, 'back' | 'forward'>,
) {
  const at = pane.place.crumbs.findIndex((c) => c.id === place.id)
  const next: Pane = {
    ...newPane({ place, sort: pane.sort }),
    ...history,
    request: pane.request + 1,
    finished: pane.finished,
    moves: pane.moves + 1,
    direction,
    choose: at >= 0 ? (pane.place.crumbs[at + 1]?.name ?? null) : null,
  }
  return next
}

/** Keep the same items selected after a refresh. Don't guess if two items have the same displayed name. */
function keepIds(old: readonly Entry[], now: readonly Entry[]) {
  const byName = new Map<string, number | null>()
  for (const e of now) byName.set(e.name, byName.has(e.name) ? null : e.id)
  const names = new Map(old.map((e) => [e.id, e.name]))
  return (id: number | null): number | null => {
    const name = id === null ? undefined : names.get(id)
    return (name === undefined ? null : byName.get(name)) ?? null
  }
}

/** Some disks store accented letters differently from how they were typed. */
const sameName = (a: string, b: string) => a.normalize() === b.normalize()

/** Let the current read finish. On a slow disk, constant changes could otherwise cancel every read. */
const refresh = (pane: Pane): Pane =>
  pane.request === pane.finished ? { ...pane, request: pane.request + 1 } : { ...pane, again: true }

const finish = (pane: Pane): Pane => ({
  ...pane,
  finished: pane.request,
  request: pane.request + (pane.again ? 1 : 0),
  again: false,
})

export function paneReducer(pane: Pane, action: PaneAction): Pane {
  switch (action.type) {
    case 'go': {
      if (action.place.id === pane.place.id) return refresh(pane)
      const up = pane.place.crumbs.some((c) => c.id === action.place.id)
      const down = action.place.crumbs.some((c) => c.id === pane.place.id)
      return moveTo(pane, action.place, up ? -1 : down ? 1 : 0, {
        back: [...pane.back, pane.place],
        forward: [],
      })
    }
    case 'back': {
      const place = pane.back.at(-1)
      if (!place) return pane
      return moveTo(pane, place, -1, { back: pane.back.slice(0, -1), forward: [...pane.forward, pane.place] })
    }
    case 'forward': {
      const place = pane.forward.at(-1)
      if (!place) return pane
      return moveTo(pane, place, 1, { back: [...pane.back, pane.place], forward: pane.forward.slice(0, -1) })
    }
    case 'refresh':
      return refresh(pane)
    case 'loaded': {
      if (action.place !== pane.place.id || action.request !== pane.request) return pane
      const { choose } = pane
      const id = action.entries.find((e) => choose !== null && sameName(e.name, choose))?.id ?? null
      // This list may be from before the change. If it's about to be read again, look for the item then.
      const later = id === null && pane.again ? choose : null
      const loaded = { ...finish(pane), entries: action.entries, error: null, choose: later }
      if (pane.entries === null || id !== null) {
        const reveal = pane.entries === null ? pane.reveal : pane.reveal + 1
        const selected = new Set(id === null ? [] : [id])
        return { ...loaded, selected, focus: id, anchor: id, reveal, renaming: null }
      }
      const keep = keepIds(pane.entries, action.entries)
      const selected = new Set([...pane.selected].map(keep).filter((id) => id !== null))
      return {
        ...loaded,
        selected,
        focus: keep(pane.focus),
        anchor: keep(pane.anchor),
        renaming: keep(pane.renaming),
      }
    }
    case 'failed':
      if (action.place !== pane.place.id || action.request !== pane.request) return pane
      return {
        ...finish(pane),
        entries: null,
        error: action.error,
        selected: new Set(),
        focus: null,
        anchor: null,
        renaming: null,
      }
    case 'rename':
      return { ...pane, renaming: action.id }
    case 'changed': {
      if (action.place !== pane.place.id) return pane
      // Show the new name now, so the old one doesn't flash while the folder is read again.
      const entries = pane.entries?.map((e) => (e.id === action.id ? { ...e, name: action.name } : e)) ?? null
      // If the user has already selected something else, leave it selected.
      const choose = action.id === undefined || pane.selected.has(action.id) ? action.name : pane.choose
      return { ...refresh(pane), entries, choose, renaming: null }
    }
    case 'trashed': {
      if (action.place !== pane.place.id) return pane
      const entries = pane.entries?.filter((e) => !action.ids.has(e.id)) ?? null
      const left = new Set(entries?.map((e) => e.id))
      // Move only the keyboard position. Selecting the next item could send it to the Trash by mistake.
      const next = entries?.find((e) => e.name === action.next)?.id ?? null
      const focus = pane.focus !== null && left.has(pane.focus) ? pane.focus : next
      const selected = new Set([...pane.selected].filter((id) => left.has(id)))
      return { ...refresh(pane), entries, selected, focus, anchor: focus }
    }
    case 'sort':
      return { ...pane, sort: action.sort }
    case 'select':
      return { ...pane, selected: action.selected, focus: action.focus, anchor: action.anchor }
  }
}

/** Reads and watches one pane's folder. Results from an earlier request are ignored. */
export function usePane(slot: number, start: { place: Place; sort: Sort }): [Pane, Dispatch<PaneAction>] {
  const [pane, dispatch] = useReducer(paneReducer, start, newPane)
  const { request } = pane
  const place = pane.place.id
  const available = pane.error === null
  // The disk may be connected again. While it's connecting, the folder can be missing for a moment.
  const mayReturn = pane.error?.code === 'diskOff' || pane.error?.code === 'notFound'

  useEffect(() => {
    api.listFolder(slot, place).then(
      (entries) => dispatch({ type: 'loaded', place, request, entries }),
      (error) => dispatch({ type: 'failed', place, request, error: api.toError(error) }),
    )
  }, [slot, place, request])

  useEffect(() => {
    if (!available && !mayReturn) return
    let current = true
    // If watching doesn't work, the user can still refresh. Foldr also refreshes when its window becomes active.
    api.watchFolder(slot, place, () => current && dispatch({ type: 'refresh' })).catch(() => {})
    return () => {
      current = false
    }
  }, [slot, place, available, mayReturn])

  useEffect(() => {
    const refresh = () => dispatch({ type: 'refresh' })
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  return [pane, dispatch]
}
