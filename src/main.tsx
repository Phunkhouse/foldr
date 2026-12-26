import { createRoot } from 'react-dom/client'
import { App, applyPrefs } from './App'
import { start } from './api'
import { keepBrowserMenuInTextFields } from './contextMenu'
import { dictionaries } from './i18n'
import './styles.css'

keepBrowserMenuInTextFields()

const container = document.getElementById('root')
if (container) {
  const root = createRoot(container)
  start().then(
    (data) => {
      applyPrefs(data.prefs)
      root.render(<App start={data} />)
    },
    () => root.render(<p className="fatal">{dictionaries.en.startFailed}</p>),
  )
}
