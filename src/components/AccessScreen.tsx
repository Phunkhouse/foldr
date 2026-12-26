import { useCallback, useEffect, useState } from 'react'
import * as api from '../api'
import { errorText, useTexts } from '../i18n'
import { Logo } from './icons'

type Props = { intro: api.AccessIntro; onDone: () => void }

/** Appears before Foldr reads any folders, so it comes before macOS's folder prompts. */
export function AccessScreen({ intro, onDone }: Props) {
  const t = useTexts()
  const [message, setMessage] = useState('')
  const [openedSettings, setOpenedSettings] = useState(false)

  const check = useCallback(
    async (quiet: boolean) => {
      try {
        const access = await api.accessStatus()
        if (access === 'on') onDone()
        else if (!quiet) setMessage(access === 'off' ? t.access.stillOff : t.access.unknown)
      } catch (error) {
        if (!quiet) setMessage(errorText(t, api.toError(error)))
      }
    },
    [onDone, t],
  )

  // Check again when the user comes back from System Settings.
  useEffect(() => {
    const onFocus = () => void check(!openedSettings)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [check, openedSettings])

  const run = (action: Promise<void>) => action.catch((e) => setMessage(errorText(t, api.toError(e))))

  return (
    <main className="access" data-tauri-drag-region>
      <div className="access-content">
        <Logo />
        <h1>{intro === 'lost' ? t.access.lostTitle : t.access.title}</h1>
        <p>{intro === 'lost' ? t.access.lostLead : t.access.lead}</p>
        <ol>
          {t.access.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div className="access-risk">
          <strong>{t.access.riskTitle}</strong>
          <p>{t.access.risk}</p>
          <p>{t.access.narrow}</p>
        </div>
        <p className="access-message" role="status">
          {message}
        </p>
        <div className="actions">
          <button
            type="button"
            className="button main"
            onClick={() => {
              setOpenedSettings(true)
              void run(api.openAccessSettings())
            }}
          >
            {t.access.openSettings}
          </button>
          <button type="button" className="button" onClick={() => void run(api.showApp())}>
            {t.access.showApp}
          </button>
          <button type="button" className="button" onClick={() => void check(false)}>
            {t.access.check}
          </button>
          <button
            type="button"
            className="button quiet"
            // If the choice can't be saved, still let the user continue.
            onClick={() => api.skipAccess().then(onDone, onDone)}
          >
            {t.access.notNow}
          </button>
        </div>
      </div>
    </main>
  )
}
