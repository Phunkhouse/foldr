import { type CSSProperties, useEffect, useRef, useState } from 'react'
import type { Entry, Pair, Place, Point, Start } from './api'
import * as api from './api'
import { CopyBar } from './components/CopyBar'
import { Divider } from './components/Divider'
import { InfoPanel, type ShownInfo } from './components/InfoPanel'
import { Icon } from './components/icons'
import type { PairActions } from './components/PairsPanel'
import { focusList, PaneView } from './components/PaneView'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import type { Into, Target } from './drag'
import { copyText, dictionaries, errorText, noticeText, TextsProvider } from './i18n'
import { SIZES } from './layout'
import { type OpenMenu, showMenu } from './menu'
import { type Tabs, usePane } from './pane'
import { usePlaces } from './places'
import { usePrefs } from './prefs'

const SAVE_DELAY = 150

type Message = { kind: 'info' | 'error'; text: string; change?: boolean; unfinished?: boolean }

export function App({ start }: { start: Start }) {
  const [prefs, showPrefs] = usePrefs(start.prefs)
  const [pairs, setPairs] = useState(start.pairs)
  const [opened, setOpened] = useState<{ id: string; places: [number, number] } | null>(null)
  const [active, setActive] = useState(start.activePane)
  const [split, setSplit] = useState(start.split)
  const [dragging, setDragging] = useState(false)
  const [tools, setTools] = useState<HTMLElement | null>(null)
  const t = dictionaries[prefs.language]
  const [messages, setMessages] = useState<Message[]>(() => {
    const texts = dictionaries[start.prefs.language]
    const all: Message[] = start.notices.map((n) => ({ kind: 'error', text: noticeText(texts, n) }))
    const left = [
      start.unfinished.length && texts.unfinished(start.unfinished),
      start.originals.length && texts.originalsLeft(start.originals),
    ].filter(Boolean)
    if (left.length) all.push({ kind: 'error', text: left.join(' '), unfinished: true })
    return all
  })
  const left = usePane(0, start.panes[0])
  const right = usePane(1, start.panes[1])
  const panes = [left, right] as const
  const places: [Place, Place] = [left[0].place, right[0].place]

  const fail = (error: unknown, change = false) => {
    const text = errorText(t, api.toError(error))
    setMessages((all) => [
      ...all.filter((m) => m.kind === 'error' && m.text !== text),
      { kind: 'error', text, change },
    ])
  }
  /** For actions with listed items. If one has changed, the pane reads its folder again. Returns whether it does. */
  const failIn = (slot: 0 | 1, error: unknown, change = false) => {
    fail(error, change)
    const changed = api.toError(error).code === 'changed'
    if (changed) panes[slot][1]({ type: 'refresh' })
    return changed
  }
  const tell = (text: string) =>
    setMessages((all) => [...all.filter((m) => m.kind === 'error'), { kind: 'info', text }])
  const message = messages.at(-1)

  // Confirmations close on their own. Errors stay until the user closes them.
  useEffect(() => {
    if (message?.kind !== 'info') return
    const timer = setTimeout(() => setMessages((all) => all.filter((m) => m !== message)), 4000)
    return () => clearTimeout(timer)
  }, [message])

  const fold = (sidebarFolded: boolean) => {
    showPrefs({ ...prefs, sidebarFolded })
    api.foldSidebar(sidebarFolded).catch(fail)
  }

  // Save the last view shortly after it changes. As text, it's easy to see whether anything changed.
  const view = JSON.stringify({
    activePane: active,
    split,
    panes: [viewOf(left[2]), viewOf(right[2])],
  } satisfies api.View)
  const saved = useRef(view)
  const reportFailure = useRef(fail)
  const saveFailed = useRef(false)
  reportFailure.current = fail
  useEffect(() => {
    if (saved.current === view) return
    const timer = setTimeout(() => {
      saved.current = view
      api.saveSession(JSON.parse(view)).then(
        () => {
          saveFailed.current = false
        },
        (error) => {
          // Report the problem once, not after every move to another folder.
          if (!saveFailed.current) reportFailure.current(error)
          saveFailed.current = true
        },
      )
    }, SAVE_DELAY)
    return () => clearTimeout(timer)
  }, [view])

  const openEntry = async (slot: 0 | 1, entry: Entry) => {
    const [pane, dispatch] = panes[slot]
    const from = pane.place.id
    try {
      const result = await api.openEntry(entry.id)
      // Do nothing if the user has already gone somewhere else.
      if (result.type === 'folder') dispatch({ type: 'go', place: result.place, from })
    } catch (error) {
      failIn(slot, error)
    }
  }

  // Otherwise the item would seem to disappear.
  const tellIfHidden = (name: string) => {
    if (name.startsWith('.') && !prefs.showHidden) tell(t.nowHidden(name))
  }

  const renameEntry = async (slot: 0 | 1, entry: Entry, name: string) => {
    const [pane, dispatch] = panes[slot]
    setMessages((all) => all.filter((m) => !m.change))
    try {
      await api.renameEntry(entry.id, name)
      dispatch({ type: 'renamed', place: pane.place.id, name, id: entry.id })
      tellIfHidden(name)
      return true
    } catch (error) {
      return failIn(slot, error, true)
    }
  }

  const trashing = useRef(false)
  const trashEntries = async (slot: 0 | 1, entries: Entry[], next: string | null) => {
    // Finder can wait for the user's password for minutes.
    if (trashing.current) return fail({ code: 'busy' }, true)
    trashing.current = true
    const [pane, dispatch] = panes[slot]
    dispatch({ type: 'keep' })
    setMessages((all) => all.filter((m) => !m.change))
    try {
      const failed = await api.trashEntries(entries.map((e) => e.id))
      const kept = new Map(failed.map((f) => [f.entry, api.toError(f.error)]))
      const ids = new Set(entries.map((e) => e.id).filter((id) => !kept.has(id)))
      dispatch({ type: 'removed', place: pane.place.id, ids, next })
      // An item in an unknown place matters most.
      const lost = entries.find((e) => kept.get(e.id)?.code === 'whereUnknown')
      const first = lost ?? entries.find((e) => kept.has(e.id))
      const error = first && kept.get(first.id)
      if (!error) return tell(t.trashed(ids.size))
      // The user stopped it, so there is nothing to explain.
      if (ids.size === 0 && [...kept.values()].every((e) => e.code === 'cancelled')) return
      const reason = errorText(t, error)
      const text =
        kept.size === 1
          ? t.notTrashed(first.name, reason)
          : t.someNotTrashed(kept.size, entries.length, first.name, reason)
      setMessages((all) => [...all, { kind: 'error', text, change: true }])
    } catch (error) {
      fail(error, true)
      dispatch({ type: 'refresh' })
    } finally {
      trashing.current = false
      setMessages((all) => all.filter((m) => m.text !== t.errors.busy))
    }
  }

  const [copy, setCopy] = useState<{
    slot: 0 | 1
    folder: string
    job: api.Job
    event: api.CopyEvent | null
  } | null>(null)
  const copying = useRef(false)
  /** Counts finished copies and moves, because they change the free space. */
  const [finished, setFinished] = useState(0)
  const lists = usePlaces(finished, fail)
  const shortcuts = [...lists.favorites, ...lists.locations]
  const [target, setTarget] = useState<Target | null>(null)
  /** Runs one job that adds items to a pane or place, and says what happened. `slot` is where the keyboard was. */
  const transfer = async (
    slot: 0 | 1,
    to: 0 | 1 | Place,
    job: api.Job,
    run: (place: Place, tell: (event: api.CopyEvent) => void) => Promise<api.CopyReport>,
    onDone?: (report: api.CopyReport) => boolean,
    /** A folder in that pane, if the items go inside it. */
    inside: Entry | null = null,
  ) => {
    if (copying.current) return fail({ code: 'busy' }, true)
    copying.current = true
    const place = typeof to === 'object' ? to : places[to]
    const beside = slot ? 0 : 1
    /** The pane that shows the new items, if there is one. */
    const shown = typeof to !== 'object' ? to : places[beside].id === place.id ? beside : null
    const choices = shown === null ? 0 : panes[shown][0].choices
    const folder = inside?.name ?? place.name
    setMessages((all) => all.filter((m) => !m.change))
    setCopy({ slot, folder, job, event: null })
    try {
      const report = await run(place, (event) => copying.current && setCopy({ slot, folder, job, event }))
      const [only] = report.copied
      if (shown !== null) {
        if (only !== undefined && report.copied.length === 1 && !inside)
          panes[shown][1]({ type: 'created', place: place.id, name: only, choices })
        else panes[shown][1]({ type: 'refresh' })
      }
      const other = shown === null ? slot : shown ? 0 : 1
      if (!onDone?.(report) && (job === 'move' || report.failed.length || place.id === places[other].id))
        panes[other][1]({ type: 'refresh' })
      const text = copyText(t, report, folder, job)
      const { failed, kept, detailsLost, leftover, aside } = report
      if (failed.length || kept.length || detailsLost || leftover || aside)
        setMessages((all) => [...all, { kind: 'error', text, change: true }])
      else tell(text)
    } catch (error) {
      fail(error, true)
      for (const [, dispatch] of panes) dispatch({ type: 'refresh' })
    } finally {
      copying.current = false
      setCopy(null)
      setFinished((n) => n + 1)
    }
  }
  /** `next` is the item where the keyboard continues after the selected ones have moved away. */
  const copyEntries = (
    slot: 0 | 1,
    entries: Entry[],
    into: Into,
    moving = false,
    next: string | null = null,
  ) => {
    const ids = entries.map((e) => e.id)
    const [from, dispatch] = panes[slot]
    return transfer(
      slot,
      into.place ?? (slot ? 0 : 1),
      moving ? 'move' : 'copy',
      (to, tell) => api.copyEntries(ids, to.id, moving, tell, into.entry?.id),
      (report) => {
        const all = moving && report.copied.length === ids.length && !report.kept.length
        if (all) dispatch({ type: 'removed', place: from.place.id, ids: new Set(ids), next })
        return all
      },
      into.entry,
    )
  }
  const pasteEntries = (slot: 0 | 1, moving: boolean, into: 0 | 1 | Place = slot) =>
    transfer(slot, into, moving ? 'move' : 'copy', (to, tell) => api.pasteEntries(to.id, moving, tell))
  const duplicate = (slot: 0 | 1, entries: Entry[]) => {
    const ids = entries.map((e) => e.id)
    return transfer(slot, slot, 'duplicate', (_, tell) => api.duplicateEntries(ids, tell))
  }
  const compress = (slot: 0 | 1, entries: Entry[]) => {
    const ids = entries.map((e) => e.id)
    return transfer(slot, slot, 'compress', (_, tell) => api.compressEntries(ids, t.archiveName, tell))
  }
  const extract = (slot: 0 | 1, { id }: Entry) =>
    transfer(slot, slot, 'extract', (_, tell) => api.extractEntry(id, tell))
  /** Opens nothing yet, only finds the folder. */
  const folderOf = async (slot: 0 | 1, entry: Entry) => {
    try {
      const found = await api.openEntry(entry.id)
      return found.type === 'folder' ? found.place : null
    } catch (error) {
      failIn(slot, error)
      return null
    }
  }
  const openTab = (slot: 0 | 1, place: Place) => {
    panes[slot][3]({ type: 'new', place })
    focusList(slot)
  }
  const openAll = async (slot: 0 | 1, entries: Entry[]) => {
    const folders: Place[] = []
    const errors: unknown[] = []
    for (const entry of entries) {
      try {
        const found = await api.openEntry(entry.id)
        if (found.type === 'folder') folders.push(found.place)
      } catch (error) {
        errors.push(error)
      }
    }
    // After a pane reads a folder, the items' IDs stop working. So report errors and open the tabs last.
    for (const error of errors) failIn(slot, error)
    for (const place of folders) openTab(slot, place)
  }
  const openMenu: OpenMenu = (e, groups, at) => showMenu(e, groups, at).catch((error) => fail(error))
  const [info, setInfo] = useState<(ShownInfo & { slot: 0 | 1 }) | null>(null)
  const showInfo = async (slot: 0 | 1, entry: Entry | null, at: Point) => {
    const { place } = panes[slot][0]
    const crumbs = entry ? place.crumbs : place.crumbs.slice(0, -1)
    const where = crumbs.map((c) => c.name).join(' › ')
    try {
      const found = await (entry ? api.entryInfo(entry.id) : api.placeInfo(place.id))
      setInfo({ slot, name: (entry ?? place).name, where, at, info: found })
    } catch (error) {
      failIn(slot, error)
    }
  }
  const setFavorite = (place: Place, add: boolean) =>
    lists.change(() => (add ? api.pinFolder : api.unpinFolder)(place.id))
  const copyToClipboard = async (slot: 0 | 1, entries: Entry[]) => {
    setMessages((all) => all.filter((m) => !m.change))
    try {
      await api.copyToClipboard(entries.map((e) => e.id))
      tell(t.readyToPaste(entries.length))
    } catch (error) {
      failIn(slot, error, true)
    }
  }
  const copyPath = async (slot: 0 | 1, entries: Entry[], format: api.PathFormat) => {
    setMessages((all) => all.filter((m) => !m.change))
    try {
      await api.copyPath(
        entries.map((e) => e.id),
        places[slot].id,
        format,
      )
      tell(t.pathCopied)
    } catch (error) {
      failIn(slot, error, true)
    }
  }
  const answerCopy = (answer: api.CopyAnswer | null) => {
    if (copy?.event?.type === 'conflict') focusList(copy.slot)
    setCopy((now) => now && { ...now, event: null })
    const sent = answer ? api.answerCopy(answer) : api.cancelCopy()
    sent.catch(fail)
  }

  const clearUnfinished = async (trash: boolean) => {
    try {
      await api.clearUnfinished(trash)
      setMessages((all) => all.filter((m) => !m.unfinished))
      if (trash) tell(t.unfinishedTrashed)
    } catch (error) {
      fail(error)
    }
  }

  const openCrumb = (slot: 0 | 1, id: number, byMouse = false) => {
    const [pane, dispatch] = panes[slot]
    const at = pane.place.crumbs.findIndex((c) => c.id === id)
    const crumb = pane.place.crumbs[at]
    if (!crumb) return
    const crumbs = pane.place.crumbs.slice(0, at + 1)
    dispatch({ type: 'go', place: { ...crumb, path: parentPath(pane.place, crumbs.length), crumbs } })
    focusList(slot, byMouse)
  }

  const openPlace = (place: Place, otherPane: boolean) => {
    const slot = (active === 1) === otherPane ? 0 : 1
    panes[slot][1]({ type: 'go', place })
    focusList(slot)
  }

  const ejectDisk = async (disk: Place) => {
    setMessages((all) => all.filter((m) => !m.change))
    try {
      const { disks, home } = await api.ejectDisk(disk.id)
      const ids = new Set(disks.map((d) => d.id))
      for (const [, , , onTabs] of panes) onTabs({ type: 'ejected', disks: ids, home })
      tell(t.ejected(disks.map((d) => d.name)))
    } catch (error) {
      fail(error, true)
    }
  }

  // These work in the active pane, wherever the keyboard is.
  const tabKeys = useRef((_how: TabKey) => {})
  tabKeys.current = (how) => {
    const [, , { tabs, active: tab }, change] = panes[active ? 1 : 0]
    if (how !== 'new' && tabs.length < 2) return
    // Clicking a tab would also finish typing in a text field, such as a new name.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    if (how === 'new') change({ type: 'new' })
    else if (how === 'close') change({ type: 'close', tab })
    else change({ type: 'step', by: how === 'next' ? 1 : -1 })
    if (copy?.event?.type !== 'conflict') focusList(active)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const how = tabKey(e)
      // A drag uses all keys until it ends.
      if (!how || e.defaultPrevented) return
      // Otherwise macOS would close the window, even when ⌘W has no tab to close.
      e.preventDefault()
      if (!e.repeat) tabKeys.current(how)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const changePairs = async (change: Promise<Pair[]>) => {
    try {
      setPairs(await change)
      return true
    } catch (error) {
      fail(error)
      return false
    }
  }
  const actions: PairActions = {
    open: async (id) => {
      try {
        const next = await api.openPair(id)
        setOpened({ id, places: [next[0].id, next[1].id] })
        left[1]({ type: 'go', place: next[0] })
        right[1]({ type: 'go', place: next[1] })
        focusList(active)
      } catch (error) {
        fail(error)
      }
    },
    save: async (name, look) => {
      const before = new Set(pairs.map((p) => p.id))
      try {
        const next = await api.savePair(name, places[0].id, places[1].id, look)
        setPairs(next)
        const added = next.find((p) => !before.has(p.id))
        if (added) setOpened({ id: added.id, places: [places[0].id, places[1].id] })
        tell(t.pairSaved(added?.name ?? name.trim()))
        return true
      } catch (error) {
        fail(error)
        return false
      }
    },
    rename: (id, name) => changePairs(api.renamePair(id, name)),
    style: (id, look) => void changePairs(api.stylePair(id, look)),
    remove: (id) => void changePairs(api.deletePair(id)),
    replace: async (id) => {
      try {
        await api.replacePair(id, places[0].id, places[1].id)
        setOpened({ id, places: [places[0].id, places[1].id] })
        const name = pairs.find((p) => p.id === id)?.name ?? ''
        tell(t.pairReplaced(name, places[0].name, places[1].name))
      } catch (error) {
        fail(error)
      }
    },
    removeNow: async ({ id, name }) => {
      if (await changePairs(api.deletePair(id))) tell(t.pairRemoved(name))
    },
    move: (id, to) => void changePairs(api.movePair(id, to)),
  }
  // The highlight shows the open pair only while both panes still show its folders.
  const matches = opened?.places.every((id, i) => id === places[i]?.id)
  const current = opened && matches && pairs.some((p) => p.id === opened.id) ? opened.id : null

  const className = ['panes', active ? 'right' : '', dragging ? 'dragging' : ''].join(' ')
  return (
    <TextsProvider value={t}>
      <main className="app">
        <TitleBar
          folded={prefs.sidebarFolded}
          onFold={fold}
          paneName={active ? t.rightPane : t.leftPane}
          toolsRef={setTools}
        />
        <div className="body">
          <Sidebar
            folded={prefs.sidebarFolded}
            pairs={pairs}
            current={current}
            places={places}
            actions={actions}
            at={places[active ? 1 : 0]}
            lists={lists}
            target={target?.place?.id ?? null}
            onOpen={openPlace}
            onOpenTab={(place) => openTab(active === 1 ? 1 : 0, place)}
            onShow={(place) => api.showPlace(place.id).catch(fail)}
            onMenu={openMenu}
            onEject={ejectDisk}
          />
          <div className={className} style={{ '--split': `${split}%` } as CSSProperties}>
            {([0, 1] as const)
              .map((slot) => {
                const [pane, dispatch, tabs, onTabs] = panes[slot]
                return (
                  <PaneView
                    key={slot}
                    slot={slot}
                    active={active === slot}
                    tools={active === slot ? tools : null}
                    pane={pane}
                    tabs={tabs}
                    onTabs={onTabs}
                    showHidden={prefs.showHidden}
                    dispatch={dispatch}
                    onActive={() => setActive(slot)}
                    onOpen={(entry) => openEntry(slot, entry)}
                    onRename={(entry, name) => renameEntry(slot, entry, name)}
                    onCreated={(place, name) => {
                      // The form calls this as it was when the user confirmed the name, so this count is from then.
                      dispatch({ type: 'created', place, name, choices: pane.choices })
                      tellIfHidden(name)
                    }}
                    onTrash={(entries, next) => trashEntries(slot, entries, next)}
                    onCopy={(entries, into) => copyEntries(slot, entries, into)}
                    onMove={(entries, next, into) => copyEntries(slot, entries, into, true, next)}
                    other={panes[slot ? 0 : 1][0]}
                    shortcuts={shortcuts}
                    target={target?.slot === slot ? target : null}
                    onTarget={setTarget}
                    onOpenAll={(entries) => openAll(slot, entries)}
                    onOpenTab={async (entry) => {
                      const place = await folderOf(slot, entry)
                      if (place) openTab(slot, place)
                    }}
                    onMenu={openMenu}
                    onShow={(entries) =>
                      (entries
                        ? api.showEntries(entries.map((e) => e.id))
                        : api.showPlace(pane.place.id)
                      ).catch(fail)
                    }
                    onPasteInto={async (entry) => {
                      const place = await folderOf(slot, entry)
                      if (place) pasteEntries(slot, false, place)
                    }}
                    onInfo={(entry, at) => showInfo(slot, entry, at)}
                    onShare={(entries, at) =>
                      api
                        .shareEntries(
                          entries.map((e) => e.id),
                          at,
                        )
                        .catch(fail)
                    }
                    onOpenWith={(entry) => api.openWith(t.chooseApp(entry.name)).catch(fail)}
                    onFavorite={async (entry, add) => {
                      const place = entry ? await folderOf(slot, entry) : pane.place
                      if (place) setFavorite(place, add)
                    }}
                    onClipboard={(entries) => copyToClipboard(slot, entries)}
                    onCopyPath={(entries, format) => copyPath(slot, entries, format)}
                    onDuplicate={(entries) => duplicate(slot, entries)}
                    onCompress={(entries) => compress(slot, entries)}
                    onExtract={(entry) => extract(slot, entry)}
                    onPaste={(moving) => pasteEntries(slot, moving)}
                    copyTo={panes[slot ? 0 : 1][0].error ? null : places[slot ? 0 : 1].name}
                    onCrumb={(id, byMouse) => openCrumb(slot, id, byMouse)}
                    onSwitch={focusList}
                  />
                )
              })
              .flatMap((pane, i) =>
                i
                  ? [
                      <Divider key="divider" split={split} onChange={setSplit} onDragging={setDragging} />,
                      pane,
                    ]
                  : [pane],
              )}
          </div>
        </div>
        {copy && (
          <CopyBar
            event={copy.event}
            folder={copy.folder}
            job={copy.job}
            onAnswer={answerCopy}
            onCancel={() => answerCopy(null)}
          />
        )}
        <div className="notices" role={message?.kind === 'error' ? 'alert' : 'status'}>
          {message && (
            <div className={`notice ${message.kind}`}>
              <span className="dot" aria-hidden="true" />
              <p>{message.text}</p>
              {message.unfinished && (
                <>
                  <button type="button" className="button quiet" onClick={() => clearUnfinished(false)}>
                    {t.keep}
                  </button>
                  <button type="button" className="button" onClick={() => clearUnfinished(true)}>
                    {t.moveToTrash}
                  </button>
                </>
              )}
              <button
                type="button"
                className="tool"
                aria-label={t.closeMessage}
                title={t.closeMessage}
                onClick={() => setMessages((all) => all.slice(0, -1))}
              >
                <Icon name="close" />
              </button>
            </div>
          )}
        </div>
        {info && (
          <InfoPanel
            {...info}
            onClose={() => {
              setInfo(null)
              focusList(info.slot, true)
            }}
          />
        )}
      </main>
    </TextsProvider>
  )
}

type TabKey = 'new' | 'close' | 'next' | 'previous'
/** ⌘T, ⌘W, ⌃Tab and ⌃⇧Tab, as in Safari. */
function tabKey({ key, metaKey, ctrlKey, altKey, shiftKey }: KeyboardEvent): TabKey | null {
  if (altKey) return null
  if (key === 'Tab' && ctrlKey && !metaKey) return shiftKey ? 'previous' : 'next'
  if (!metaKey || ctrlKey || shiftKey) return null
  return key.toLowerCase() === 't' ? 'new' : key.toLowerCase() === 'w' ? 'close' : null
}

const viewOf = ({ tabs, active }: Tabs) => ({
  activeTab: tabs.findIndex((tab) => tab.id === active),
  tabs: tabs.map(({ pane }) => ({
    place: pane.place.id,
    sort: pane.sort,
    ...(pane.thumbnails && { thumbnails: true }),
    ...(pane.size !== SIZES.usual && { size: pane.size }),
  })),
})

/** The path of a parent folder, only for display. Remove one name for each level. */
function parentPath(place: Place, depth: number): string {
  let path = place.path
  for (let level = place.crumbs.length; level > depth; level--) path = path.slice(0, path.lastIndexOf('/'))
  return path || '/'
}
