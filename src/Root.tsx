import { useState } from 'react'
import { App } from './App'
import type { AccessIntro, Prefs, Start } from './api'
import { AccessScreen } from './components/AccessScreen'
import { dictionaries, TextsProvider } from './i18n'
import { usePrefs } from './prefs'

/** Don't open any folders until the access screen is finished. */
export function Root({ start: first }: { start: Start }) {
  const [start, setStart] = useState(first)
  if (!start.accessIntro) return <App start={start} />
  return (
    <Intro
      intro={start.accessIntro}
      start={start.prefs}
      onDone={(prefs) => setStart({ ...start, prefs, accessIntro: null })}
    />
  )
}

/** The settings can already change here. */
function Intro(props: { intro: AccessIntro; start: Prefs; onDone: (prefs: Prefs) => void }) {
  const [prefs] = usePrefs(props.start)
  return (
    <TextsProvider value={dictionaries[prefs.language]}>
      <AccessScreen intro={props.intro} onDone={() => props.onDone(prefs)} />
    </TextsProvider>
  )
}
