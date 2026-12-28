import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Choices, Language, Theme } from '../api'
import * as api from '../api'
import { dictionaries, errorText, TextsProvider, useTexts } from '../i18n'
import { crossfade } from '../motion'
import { applyPrefs } from '../prefs'

const THEMES: Theme[] = ['system', 'light', 'dark']
const LANGUAGES: [Language, string][] = [
  ['en', 'English'],
  ['cs', 'Čeština'],
]

/** Everything in the settings window. A choice applies at once, in the main window too. */
export function Settings({ start }: { start: Choices }) {
  const [choices, setChoices] = useState(start)
  const [error, setError] = useState<api.AppError | null>(null)
  const t = dictionaries[choices.language]
  const page = useRef<HTMLElement>(null)
  const height = useRef(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void api.closeSettings().catch(() => {})
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The texts change with the language, the state of file access and errors.
  const fit = () => {
    const now = page.current?.offsetHeight ?? 0
    if (!now || now === height.current) return
    height.current = now
    void api.fitSettings(now).catch(() => {})
  }
  useLayoutEffect(fit)

  const change = (part: Partial<Choices>) => {
    const next = { ...choices, ...part }
    const show = () => {
      applyPrefs(next)
      setChoices(next)
    }
    // The window ignores clicks while it fades, so fade only when the whole window changes.
    if (part.showHidden === undefined) crossfade(show)
    else show()
    api.savePrefs(next).then(
      () => setError(null),
      (error) => setError(api.toError(error)),
    )
  }

  return (
    <TextsProvider value={t}>
      <main ref={page} className="settings">
        <header data-tauri-drag-region>
          <h1 data-tauri-drag-region>{t.settings}</h1>
        </header>
        <div className="settings-body">
          <Section title={t.appearance} className="themes">
            {THEMES.map((theme) => (
              <button
                key={theme}
                type="button"
                aria-pressed={choices.theme === theme}
                onClick={() => change({ theme })}
              >
                <ThemePicture theme={theme} />
                <span>
                  {choices.theme === theme && (
                    <i className="tick">
                      <Sign d={TICK} />
                    </i>
                  )}
                  {t.themes[theme]}
                </span>
              </button>
            ))}
          </Section>
          <Section title={t.general}>
            <div className="setting">
              <strong>{t.language}</strong>
              <fieldset className="segments" aria-label={t.language}>
                {LANGUAGES.map(([language, name]) => (
                  <button
                    key={language}
                    type="button"
                    lang={language}
                    aria-pressed={choices.language === language}
                    onClick={() => change({ language })}
                  >
                    {name}
                  </button>
                ))}
              </fieldset>
            </div>
            <label className="setting">
              <span className="about">
                <strong id="hidden-files">{t.showHidden}</strong>
                <small id="hidden-files-note">{t.showHiddenNote}</small>
              </span>
              <span className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  aria-labelledby="hidden-files"
                  aria-describedby="hidden-files-note"
                  aria-checked={choices.showHidden}
                  checked={choices.showHidden}
                  onChange={(e) => change({ showHidden: e.target.checked })}
                />
                <i className="track" />
              </span>
            </label>
          </Section>
          <Section title={t.access.section}>
            <FileAccess onChange={fit} />
          </Section>
        </div>
        <div role="alert">
          {error && (
            <div className="notice error">
              <span className="dot" aria-hidden="true" />
              <p>{errorText(t, error)}</p>
            </div>
          )}
        </div>
      </main>
    </TextsProvider>
  )
}

function Section({
  title,
  className = '',
  children,
}: {
  title: string
  className?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className={`card ${className}`}>{children}</div>
    </section>
  )
}

const TICK = 'M4 8.500l2.7 2.7L12 5.500'
const SIGNS: Record<api.Access, string> = {
  on: TICK,
  off: 'M8 4v5M8 11.8h.01',
  unknown: 'M6 6.2a2 2 0 1 1 2.9 1.8C8.2 8.4 8 8.8 8 9.500M8 12h.01',
}

const Sign = ({ d }: { d: string }) => (
  <svg className="icon" width="18" height="18" viewBox="0 0 16 16" aria-hidden="true">
    <path d={d} />
  </svg>
)

function FileAccess({ onChange }: { onChange: () => void }) {
  const t = useTexts()
  const [access, setAccess] = useState<api.Access | null>(null)

  // Check again when the user comes back from System Settings.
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
  // The window measures itself only when it's drawn again, and this changes only this row.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the state is what changes the height
  useLayoutEffect(onChange, [access])

  return (
    <div className="setting">
      <span className={`access-sign ${access ?? ''}`}>{access && <Sign d={SIGNS[access]} />}</span>
      <div className="about" role="status">
        {access && (
          <>
            <strong>{t.access.states[access]}</strong>
            <small>{t.access.notes[access]}</small>
          </>
        )}
      </div>
      <button
        type="button"
        className={access === 'off' ? 'button main' : 'button'}
        onClick={() => api.openAccessSettings().catch(() => setAccess('unknown'))}
      >
        {t.access.openSettings}
      </button>
    </div>
  )
}

/** Each picture always has its theme's own colors, so they don't come from the styles. */
const COLORS = {
  light: { win: '#fcfdff', chrome: '#e6ebf6', text: '#bcc7dd', sel: '#cfdffe', accent: '#2463eb' },
  dark: { win: '#161a25', chrome: '#1d2230', text: '#3a4560', sel: '#244584', accent: '#78a4ff' },
}
/** Lines of text: x, y and width. */
const LINES = [
  [8, 24, 18],
  [8, 33, 14],
  [8, 51, 18],
  [8, 60, 12],
  [42, 24, 32],
  [42, 42, 24],
  [42, 51, 34],
  [42, 60, 20],
  [91, 24, 26],
  [91, 33, 34],
  [91, 42, 20],
] as const

function ThemePicture({ theme }: { theme: Theme }) {
  return (
    <svg width="136" height="76" viewBox="0 0 136 76" aria-hidden="true">
      {theme === 'system' ? (
        <>
          <svg width="68" height="76" viewBox="0 0 68 76" aria-hidden="true">
            <SmallWindow theme="light" />
          </svg>
          <svg x="68" width="68" height="76" viewBox="68 0 68 76" aria-hidden="true">
            <SmallWindow theme="dark" />
          </svg>
        </>
      ) : (
        <SmallWindow theme={theme} />
      )}
      <circle cx="8" cy="7" r="2" fill="#ec6a5e" />
      <circle cx="14" cy="7" r="2" fill="#f4bf4f" />
      <circle cx="20" cy="7" r="2" fill="#61c554" />
    </svg>
  )
}

function SmallWindow({ theme }: { theme: 'light' | 'dark' }) {
  const { win, chrome, text, sel, accent } = COLORS[theme]
  return (
    <>
      <rect width="136" height="76" fill={win} />
      <rect width="34" height="76" fill={chrome} />
      <rect width="136" height="14" fill={chrome} />
      <rect x="38" y="31" width="44" height="8" rx="2.500" fill={sel} />
      <rect x="42" y="33" width="28" height="4" rx="2" fill={accent} />
      <rect x="8" y="42" width="20" height="4" rx="2" fill={accent} />
      <rect x="85.500" y="14" width="1" height="62" fill={text} opacity=".5" />
      {LINES.map(([x, y, width]) => (
        <rect key={`${x} ${y}`} x={x} y={y} width={width} height="4" rx="2" fill={text} />
      ))}
    </>
  )
}
