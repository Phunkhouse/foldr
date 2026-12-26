import { useCallback, useState } from 'react'
import { App } from './App'
import type { Start } from './api'
import { AccessScreen } from './components/AccessScreen'
import { dictionaries, TextsProvider } from './i18n'

/** Don't open any folders until the access screen is finished. */
export function Root({ start }: { start: Start }) {
  const [intro, setIntro] = useState(start.accessIntro)
  const done = useCallback(() => setIntro(null), [])
  if (!intro) return <App start={start} />
  return (
    <TextsProvider value={dictionaries[start.prefs.language]}>
      <AccessScreen intro={intro} onDone={done} />
    </TextsProvider>
  )
}
