import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Language, Pair, Place, Prefs, Theme, Two } from '../api'
import * as api from '../api'
import { useTexts } from '../i18n'
import { Icon, Logo } from './icons'
import { Popover } from './Popover'

const THEMES: Theme[] = ['system', 'light', 'dark']
const LANGUAGES: [Language, string][] = [
  ['en', 'English'],
  ['cs', 'Čeština'],
]

export type PairActions = {
  open: (id: string) => void
  /** Returns true if the change was saved. */
  save: (name: string) => Promise<boolean>
  rename: (id: string, name: string) => Promise<boolean>
  remove: (id: string) => void
  move: (id: string, to: number) => void
}

type Props = {
  pairs: Pair[]
  current: string | null
  places: Two<Place>
  actions: PairActions
  prefs: Prefs
  onPrefs: (prefs: Prefs) => void
}

export function TitleBar({ pairs, current, places, actions, prefs, onPrefs }: Props) {
  const t = useTexts()
  const pairsButton = useRef<HTMLButtonElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const [panel, setPanel] = useState<'pairs' | 'settings' | null>(null)
  const toggle = (next: 'pairs' | 'settings') => setPanel(panel === next ? null : next)

  return (
    <header className="title-bar" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <Logo />
        <span data-tauri-drag-region>Foldr</span>
      </div>
      <PairTabs pairs={pairs} current={current} onOpen={actions.open} />
      <div className="tools" data-tauri-drag-region>
        <button
          ref={pairsButton}
          type="button"
          className="tool"
          aria-label={t.managePairs}
          title={t.managePairs}
          aria-expanded={panel === 'pairs'}
          onClick={() => toggle('pairs')}
        >
          <Icon name="star" />
        </button>
        <button
          ref={settingsButton}
          type="button"
          className="tool"
          aria-label={t.settings}
          title={t.settings}
          aria-expanded={panel === 'settings'}
          onClick={() => toggle('settings')}
        >
          <Icon name="settings" />
        </button>
      </div>
      {panel === 'pairs' && (
        <Popover label={t.savedPairs} anchor={pairsButton} align="right" onClose={() => setPanel(null)}>
          <PairsPanel pairs={pairs} places={places} actions={actions} onSaved={() => setPanel(null)} />
        </Popover>
      )}
      {panel === 'settings' && (
        <Popover label={t.settings} anchor={settingsButton} align="right" onClose={() => setPanel(null)}>
          <SettingsPanel prefs={prefs} onPrefs={onPrefs} />
        </Popover>
      )}
    </header>
  )
}

function PairTabs({
  pairs,
  current,
  onOpen,
}: {
  pairs: Pair[]
  current: string | null
  onOpen: (id: string) => void
}) {
  const t = useTexts()
  const pill = useRef<HTMLSpanElement>(null)
  const active = useRef<HTMLButtonElement>(null)

  // Move one highlight between pairs.
  useLayoutEffect(() => {
    const el = pill.current
    if (!el) return
    const button = active.current
    el.classList.toggle('on', button !== null)
    if (!button) return
    el.style.transform = `translateX(${button.offsetLeft}px)`
    el.style.width = `${button.offsetWidth}px`
  })

  // Show the open pair, but don't undo the user's own scrolling later.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run only when another pair opens
  useLayoutEffect(() => active.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }), [current])

  return (
    <nav className="pairs" aria-label={t.savedPairs}>
      <span ref={pill} className="pill" aria-hidden="true" />
      {pairs.map((pair) => (
        <button
          key={pair.id}
          ref={pair.id === current ? active : undefined}
          type="button"
          className="pair"
          aria-pressed={pair.id === current}
          onClick={() => onOpen(pair.id)}
        >
          {pair.name}
        </button>
      ))}
    </nav>
  )
}

type PanelProps = { pairs: Pair[]; places: Two<Place>; actions: PairActions; onSaved: () => void }

function PairsPanel({ pairs, places, actions, onSaved }: PanelProps) {
  const t = useTexts()
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (await actions.save(name)) onSaved()
  }

  return (
    <div className="stack">
      <h2>{t.savedPairs}</h2>
      <form className="stack small" onSubmit={save}>
        <div className="line">
          <input
            type="text"
            value={name}
            maxLength={80}
            aria-label={t.newPair}
            placeholder={t.newPair}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="button main" disabled={!name.trim()}>
            {t.save}
          </button>
        </div>
        <p className="note">{t.willSave(places[0].name, places[1].name)}</p>
      </form>
      {pairs.map((pair, i) => (
        <div key={pair.id} className="line">
          <input
            type="text"
            // Show the saved name after a rename. If it fails, onBlur puts the old name back.
            key={pair.name}
            defaultValue={pair.name}
            maxLength={80}
            aria-label={t.pairName(pair.name)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={async (e) => {
              const input = e.currentTarget
              if (input.value.trim() === pair.name) return
              if (!(await actions.rename(pair.id, input.value))) input.value = pair.name
            }}
          />
          <button
            type="button"
            className="tool"
            aria-label={t.moveEarlier(pair.name)}
            title={t.moveEarlier(pair.name)}
            disabled={i === 0}
            onClick={() => actions.move(pair.id, i - 1)}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            className="tool"
            aria-label={t.moveLater(pair.name)}
            title={t.moveLater(pair.name)}
            disabled={i === pairs.length - 1}
            onClick={() => actions.move(pair.id, i + 1)}
          >
            <Icon name="right" />
          </button>
          <button
            type="button"
            className="delete"
            aria-label={deleting === pair.id ? undefined : t.deleteLabel(pair.name)}
            onBlur={() => setDeleting(null)}
            onClick={() => (deleting === pair.id ? actions.remove(pair.id) : setDeleting(pair.id))}
          >
            {deleting === pair.id ? t.confirmDelete : t.delete}
          </button>
        </div>
      ))}
      {pairs.length > 0 && <p className="note">{t.deleteNote}</p>}
    </div>
  )
}

function SettingsPanel({ prefs, onPrefs }: { prefs: Prefs; onPrefs: (prefs: Prefs) => void }) {
  const t = useTexts()
  return (
    <div className="stack">
      <h2>{t.settings}</h2>
      <fieldset>
        <legend>{t.appearance}</legend>
        <div className="segments">
          {THEMES.map((theme) => (
            <button
              key={theme}
              type="button"
              aria-pressed={prefs.theme === theme}
              onClick={() => onPrefs({ ...prefs, theme })}
            >
              {t.themes[theme]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t.language}</legend>
        <div className="segments">
          {LANGUAGES.map(([language, name]) => (
            <button
              key={language}
              type="button"
              lang={language}
              aria-pressed={prefs.language === language}
              onClick={() => onPrefs({ ...prefs, language })}
            >
              {name}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="line">
        <input
          type="checkbox"
          checked={prefs.showHidden}
          onChange={(e) => onPrefs({ ...prefs, showHidden: e.target.checked })}
        />
        {t.showHidden}
      </label>
      <FileAccess />
    </div>
  )
}

function FileAccess() {
  const t = useTexts()
  const [access, setAccess] = useState<api.Access | null>(null)

  useEffect(() => {
    let current = true
    const check = () =>
      api.accessStatus().then(
        (found) => current && setAccess(found),
        () => current && setAccess('unknown'),
      )
    void check()
    window.addEventListener('focus', check)
    return () => {
      current = false
      window.removeEventListener('focus', check)
    }
  }, [])

  return (
    <fieldset>
      <legend>{t.access.section}</legend>
      <div className="line">
        <p className="access-state" role="status">
          {access && t.access.states[access]}
        </p>
        <button
          type="button"
          className="button"
          onClick={() => api.openAccessSettings().catch(() => setAccess('unknown'))}
        >
          {t.access.openSettings}
        </button>
      </div>
    </fieldset>
  )
}
