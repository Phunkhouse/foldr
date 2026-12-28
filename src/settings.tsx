import { createRoot } from 'react-dom/client'
import { readPrefs } from './api'
import { Settings } from './components/Settings'
import { keepBrowserMenuInTextFields } from './contextMenu'
import { dictionaries } from './i18n'
import { applyPrefs } from './prefs'
import './styles.css'

keepBrowserMenuInTextFields()

const container = document.getElementById('root')
if (container) {
  const root = createRoot(container)
  readPrefs().then(
    (choices) => {
      applyPrefs(choices)
      root.render(<Settings start={choices} />)
    },
    () => root.render(<p className="fatal">{dictionaries.en.startFailed}</p>),
  )
}
