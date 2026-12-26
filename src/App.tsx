import { type CSSProperties, useRef, useState } from 'react'
import type { Entry, Place, Prefs, Start } from './api'
import * as api from './api'
import { Divider } from './components/Divider'
import { Icon, Logo } from './components/icons'
import { focusList, PaneView } from './components/PaneView'
import { dictionaries, errorText, TextsProvider } from './i18n'
import { usePane } from './pane'

/** Follow the saved theme and language. */
export function applyPrefs({ theme, language }: Prefs) {
  const root = document.documentElement
  root.lang = language
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
}

export function App({ start }: { start: Start }) {
  const { prefs } = start
  const [active, setActive] = useState(start.activePane)
  const [split, setSplit] = useState(start.split)
  const [dragging, setDragging] = useState(false)
  const t = dictionaries[prefs.language]
  const [errors, setErrors] = useState<string[]>([])
  const left = usePane(0, start.panes[0])
  const right = usePane(1, start.panes[1])
  const panes = [left, right] as const

  /** Show an error until the user closes it. The same error is shown only once. */
  const fail = (error: unknown) => {
    const text = errorText(t, api.toError(error))
    setErrors((all) => [...all.filter((other) => other !== text), text])
  }
  const message = errors.at(-1)

  const latest = useRef([0, 0])
  latest.current = [left[0].place.id, right[0].place.id]

  const openEntry = async (slot: 0 | 1, entry: Entry) => {
    const [pane, dispatch] = panes[slot]
    const from = pane.place.id
    try {
      const result = await api.openEntry(entry.id)
      // Ignore the result if the user has already gone somewhere else.
      if (result.type === 'folder' && latest.current[slot] === from)
        dispatch({ type: 'go', place: result.place })
    } catch (error) {
      fail(error)
      if (api.toError(error).code === 'changed') dispatch({ type: 'refresh' })
    }
  }

  const openCrumb = (slot: 0 | 1, id: number) => {
    const [pane, dispatch] = panes[slot]
    const at = pane.place.crumbs.findIndex((c) => c.id === id)
    const crumb = pane.place.crumbs[at]
    if (!crumb) return
    const crumbs = pane.place.crumbs.slice(0, at + 1)
    dispatch({ type: 'go', place: { ...crumb, path: parentPath(pane.place, crumbs.length), crumbs } })
    focusList(slot)
  }

  const className = ['panes', active ? 'right' : '', dragging ? 'dragging' : ''].join(' ')
  return (
    <TextsProvider value={t}>
      <main className="app">
        <header className="title-bar" data-tauri-drag-region>
          <div className="brand" data-tauri-drag-region>
            <Logo />
            <span data-tauri-drag-region>Foldr</span>
          </div>
        </header>
        <div className={className} style={{ '--split': `${split}%` } as CSSProperties}>
          {([0, 1] as const)
            .map((slot) => {
              const [pane, dispatch] = panes[slot]
              return (
                <PaneView
                  key={slot}
                  slot={slot}
                  active={active === slot}
                  pane={pane}
                  showHidden={prefs.showHidden}
                  dispatch={dispatch}
                  onActive={() => setActive(slot)}
                  onOpen={(entry) => openEntry(slot, entry)}
                  onCrumb={(id) => openCrumb(slot, id)}
                  onSwitch={focusList}
                />
              )
            })
            .flatMap((pane, i) =>
              i
                ? [<Divider key="divider" split={split} onChange={setSplit} onDragging={setDragging} />, pane]
                : [pane],
            )}
        </div>
        <div role="alert">
          {message && (
            <div className="notice error">
              <span className="dot" aria-hidden="true" />
              <p>{message}</p>
              <button
                type="button"
                className="tool"
                aria-label={t.closeMessage}
                title={t.closeMessage}
                onClick={() => setErrors((all) => all.slice(0, -1))}
              >
                <Icon name="close" />
              </button>
            </div>
          )}
        </div>
      </main>
    </TextsProvider>
  )
}

/** The path of a parent folder, only for display. Remove one name for each level. */
function parentPath(place: Place, depth: number): string {
  let path = place.path
  for (let level = place.crumbs.length; level > depth; level--) path = path.slice(0, path.lastIndexOf('/'))
  return path || '/'
}
