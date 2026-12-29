import { type Dispatch, useCallback, useEffect, useReducer, useRef } from 'react'
import type { AppError, Entry, PaneStart, Place, Sort } from './api'
import * as api from './api'
import { clampSize, SIZES } from './layout'
import { covers } from './sort'

export type Pane = {
  place: Place
  back: Place[]
  forward: Place[]
  sort: Sort
  /** How the visible list is sorted and grouped. It can wait for details that the new sorting needs. */
  shown: Sort
  /** Shows thumbnails instead of the list. */
  thumbnails: boolean
  /** How wide the thumbnails are, also while the list is shown. */
  size: number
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
  /** Counts the user's own choices, such as selecting an item or going to another folder. */
  choices: number
}

export type PaneAction =
  /** With `from`, only if the tab still shows that folder. */
  | { type: 'go'; place: Place; from?: number }
  | { type: 'back' }
  | { type: 'forward' }
  | { type: 'refresh' }
  | { type: 'rename'; id: number | null }
  /** The user is doing something with the selected items, such as dragging them, so they must stay selected. */
  | { type: 'keep' }
  /** Foldr renamed the item with this ID. */
  | { type: 'renamed'; place: number; name: string; id: number }
  /** Foldr created an item. `choices` is the pane's count from when that started. */
  | { type: 'created'; place: number; name: string; choices: number }
  /** These items are in the Trash. `next` is the name of the item to continue from. */
  | { type: 'removed'; place: number; ids: ReadonlySet<number>; next: string | null }
  | { type: 'loaded'; place: number; request: number; entries: Entry[] }
  | { type: 'failed'; place: number; request: number; error: AppError }
  | { type: 'sort'; sort: Sort }
  | { type: 'view'; thumbnails: boolean }
  | { type: 'resize'; size: number }
  | { type: 'select'; selected: ReadonlySet<number>; focus: number | null; anchor: number | null }

type Shown = { place: Place; sort: Sort; thumbnails?: boolean; size?: number }

export const newPane = ({ place, sort, thumbnails = false, size = SIZES.usual }: Shown): Pane => ({
  place,
  sort,
  shown: sort,
  thumbnails,
  size,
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
  choices: 0,
})

function moveTo(
  pane: Pane,
  place: Place,
  direction: Pane['direction'],
  history: Pick<Pane, 'back' | 'forward'>,
) {
  const at = pane.place.crumbs.findIndex((c) => c.id === place.id)
  const next: Pane = {
    ...newPane({ ...pane, place }),
    ...history,
    request: pane.request + 1,
    finished: pane.finished,
    moves: pane.moves + 1,
    direction,
    choose: at >= 0 ? (pane.place.crumbs[at + 1]?.name ?? null) : null,
    choices: pane.choices + 1,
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

/** The user's choice comes first, so a new item that isn't listed yet won't be selected. */
const choice = (pane: Pane): Pane => ({ ...pane, choices: pane.choices + 1, choose: null })

export function paneReducer(pane: Pane, action: PaneAction): Pane {
  switch (action.type) {
    case 'go': {
      if (action.from !== undefined && action.from !== pane.place.id) return pane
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
      const loaded = {
        ...finish(pane),
        entries: action.entries,
        shown: pane.sort,
        error: null,
        choose: later,
      }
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
        shown: pane.sort,
        error: action.error,
        selected: new Set(),
        focus: null,
        anchor: null,
        renaming: null,
      }
    case 'rename':
      return action.id === null ? { ...pane, renaming: null } : { ...choice(pane), renaming: action.id }
    case 'keep':
      return choice(pane)
    case 'created': {
      if (action.place !== pane.place.id) return pane
      // Otherwise ⌘⌫ or an open menu would act on the new item instead of the one the user chose.
      const free = action.choices === pane.choices && pane.renaming === null
      return { ...refresh(pane), choose: free ? action.name : pane.choose }
    }
    case 'renamed': {
      if (action.place !== pane.place.id) return pane
      // Show the new name now, so the old one doesn't flash while the folder is read again.
      const entries = pane.entries?.map((e) => (e.id === action.id ? { ...e, name: action.name } : e)) ?? null
      // If the user has already selected something else, leave it selected.
      const choose = pane.selected.has(action.id) ? action.name : pane.choose
      return { ...refresh(pane), entries, choose, renaming: null }
    }
    case 'removed': {
      if (action.place !== pane.place.id) return pane
      const entries = pane.entries?.filter((e) => !action.ids.has(e.id)) ?? null
      const left = new Set(entries?.map((e) => e.id))
      // Move only the keyboard position. Selecting the next item could trash or move it by mistake.
      const next = entries?.find((e) => e.name === action.next)?.id ?? null
      const focus = pane.focus !== null && left.has(pane.focus) ? pane.focus : next
      const selected = new Set([...pane.selected].filter((id) => left.has(id)))
      return { ...refresh(pane), entries, selected, focus, anchor: focus }
    }
    case 'sort':
      return {
        ...pane,
        sort: action.sort,
        // Without the details, the list must not change yet.
        shown: !pane.entries || covers(pane.shown, action.sort) ? action.sort : pane.shown,
        // An earlier read without the details is no use, so don't wait for it.
        ...(!covers(pane.sort, action.sort) && { request: pane.request + 1, again: false }),
      }
    case 'view':
      return { ...pane, thumbnails: action.thumbnails }
    case 'resize':
      return { ...pane, size: clampSize(action.size) }
    case 'select': {
      const { selected, focus, anchor } = action
      // Clicking empty space can be just a way to make the pane active.
      const nothing = !selected.size && !pane.selected.size
      return { ...(nothing ? pane : choice(pane)), selected, focus, anchor }
    }
  }
}

/** Each tab keeps its own folder, history, sorting and selection. */
export type Tab = { id: number; pane: Pane }
export type Tabs = { tabs: Tab[]; active: number; next: number }

export type TabsAction =
  /** A change in one tab. It may no longer be the open one. */
  | { type: 'in'; tab: number; action: PaneAction }
  /** Without a place, it shows the same folder as the current tab. */
  | { type: 'new'; place?: Place }
  | { type: 'open'; tab: number }
  | { type: 'close'; tab: number }
  /** Opens the tab beside the current one. After the last one comes the first. */
  | { type: 'step'; by: 1 | -1 }
  /** These disks were ejected. Their tabs go to the home folder. */
  | { type: 'ejected'; disks: ReadonlySet<number>; home: Place }
  /** Put a tab at another position. */
  | { type: 'move'; tab: number; to: number }

export const newTabs = ({ activeTab, tabs }: PaneStart): Tabs => ({
  tabs: tabs.map((tab, id) => ({ id, pane: newPane(tab) })),
  active: activeTab,
  next: tabs.length,
})

const change = (state: Tabs, id: number, to: (pane: Pane) => Pane): Tabs => ({
  ...state,
  tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, pane: to(tab.pane) } : tab)),
})

/** Only the open tab is watched, so read the folder again. The old list stays visible until then. */
const open = (state: Tabs, id: number): Tabs =>
  change({ ...state, active: id }, id, (pane) => ({
    ...pane,
    request: pane.request + 1,
    again: false,
    renaming: null,
  }))

export function tabsReducer(state: Tabs, action: TabsAction): Tabs {
  const { tabs, active, next } = state
  switch (action.type) {
    case 'in':
      return change(state, action.tab, (pane) => paneReducer(pane, action.action))
    case 'ejected': {
      const go: PaneAction = { type: 'go', place: action.home }
      const onDisk = ({ pane }: Tab) => pane.place.crumbs.some((c) => action.disks.has(c.id))
      return { ...state, tabs: tabs.map((t) => (onDisk(t) ? { ...t, pane: paneReducer(t.pane, go) } : t)) }
    }
    case 'new': {
      const at = tabs.findIndex((tab) => tab.id === active)
      const from = tabs[at]?.pane
      if (!from) return state
      // The same folder's list can be shown at once.
      const pane = action.place
        ? newPane({ ...from, place: action.place })
        : { ...newPane(from), entries: from.entries, shown: from.shown }
      const tab = { id: next, pane }
      return { tabs: [...tabs.slice(0, at + 1), tab, ...tabs.slice(at + 1)], active: next, next: next + 1 }
    }
    case 'open':
      return action.tab === active || !tabs.some((tab) => tab.id === action.tab)
        ? state
        : open(state, action.tab)
    case 'step': {
      const at = tabs.findIndex((tab) => tab.id === active)
      const beside = tabs[(at + action.by + tabs.length) % tabs.length]
      return !beside || beside.id === active ? state : open(state, beside.id)
    }
    case 'move': {
      const tab = tabs.find((tab) => tab.id === action.tab)
      if (!tab || tabs[action.to] === tab) return state
      const others = tabs.filter((other) => other !== tab)
      return { ...state, tabs: [...others.slice(0, action.to), tab, ...others.slice(action.to)] }
    }
    case 'close': {
      const at = tabs.findIndex((tab) => tab.id === action.tab)
      if (at < 0 || tabs.length < 2) return state
      const left = { ...state, tabs: tabs.filter((tab) => tab.id !== action.tab) }
      const beside = left.tabs[at] ?? left.tabs[at - 1]
      return action.tab === active && beside ? open(left, beside.id) : left
    }
  }
}

export type PaneState = [Pane, Dispatch<PaneAction>, Tabs, Dispatch<TabsAction>]

/**
 * One pane's tabs. Reads and watches the open tab's folder. Results from an earlier request are ignored.
 * The second value changes the tab that's open now, even if it's called after another tab opens.
 */
export function usePane(slot: number, start: PaneStart): PaneState {
  const [state, change] = useReducer(tabsReducer, start, newTabs)
  const tab = state.active
  // There is always an open tab.
  const { pane } = state.tabs.find((t) => t.id === tab) as Tab
  const dispatch = useCallback((action: PaneAction) => change({ type: 'in', tab, action }), [tab])
  const { request } = pane
  const { sort } = pane
  const place = pane.place.id
  const available = pane.error === null
  // The disk may be connected again. While it's connecting, the folder can be missing for a moment.
  const mayReturn = pane.error?.code === 'diskOff' || pane.error?.code === 'notFound'

  // Changing the sorting or grouping asks for a new read only if it needs other details.
  const wanted = useRef(sort)
  wanted.current = sort

  useEffect(() => {
    api.listFolder(slot, place, wanted.current).then(
      (entries) => dispatch({ type: 'loaded', place, request, entries }),
      (error) => dispatch({ type: 'failed', place, request, error: api.toError(error) }),
    )
  }, [slot, place, request, dispatch])

  useEffect(() => {
    if (!available && !mayReturn) return
    let current = true
    // If watching doesn't work, the user can still refresh. Foldr also refreshes when its window becomes active.
    api.watchFolder(slot, place, () => current && dispatch({ type: 'refresh' })).catch(() => {})
    return () => {
      current = false
    }
  }, [slot, place, available, mayReturn, dispatch])

  useEffect(() => {
    const refresh = () => dispatch({ type: 'refresh' })
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [dispatch])

  return [pane, dispatch, state, change]
}
