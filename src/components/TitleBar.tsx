import { useEffect, useRef, useState } from 'react'
import type { Language, Prefs, Theme } from '../api'
import * as api from '../api'
import { useTexts } from '../i18n'
import { Icon, Logo } from './icons'
import { Popover } from './Popover'

const THEMES: Theme[] = ['system', 'light', 'dark']
const LANGUAGES: [Language, string][] = [
  ['en', 'English'],
  ['cs', 'Čeština'],
]

type Props = {
  prefs: Prefs
  onPrefs: (prefs: Prefs) => void
  /** The pane that these buttons act on. */
  paneName: string
  /** The active pane puts its buttons in this element. */
  toolsRef: (element: HTMLElement | null) => void
}

export function TitleBar({ prefs, onPrefs, paneName, toolsRef }: Props) {
  const t = useTexts()
  const settingsButton = useRef<HTMLButtonElement>(null)
  const [settings, setSettings] = useState(false)
  const folded = prefs.sidebarFolded
  const fold = folded ? t.showSidebarNames : t.foldSidebar

  return (
    <header className="title-bar" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <Logo />
        <span data-tauri-drag-region>Foldr</span>
      </div>
      <span className="rule" aria-hidden="true" data-tauri-drag-region />
      <button
        type="button"
        className="tool"
        aria-label={fold}
        title={fold}
        onClick={() => onPrefs({ ...prefs, sidebarFolded: !folded })}
      >
        <Icon name="sidebar" />
      </button>
      <div
        ref={toolsRef}
        className="pane-tools"
        role="toolbar"
        aria-label={paneName}
        data-tauri-drag-region
      />
      <span className="rule" aria-hidden="true" data-tauri-drag-region />
      <button
        ref={settingsButton}
        type="button"
        className="tool"
        aria-label={t.settings}
        title={t.settings}
        aria-expanded={settings}
        onClick={() => setSettings(!settings)}
      >
        <Icon name="settings" />
      </button>
      {settings && (
        <Popover label={t.settings} anchor={settingsButton} align="right" onClose={() => setSettings(false)}>
          <SettingsPanel prefs={prefs} onPrefs={onPrefs} />
        </Popover>
      )}
    </header>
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
