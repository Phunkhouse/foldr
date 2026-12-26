import { createRoot } from 'react-dom/client'
import { applyPrefs } from './App'
import { start } from './api'
import { keepBrowserMenuInTextFields } from './contextMenu'
import { dictionaries } from './i18n'
import { Root } from './Root'
import './styles.css'

keepBrowserMenuInTextFields()

const container = document.getElementById('root')
if (container) {
  const root = createRoot(container)
  start().then(
    (data) => {
      applyPrefs(data.prefs)
      root.render(<Root start={data} />)
    },
    () => root.render(<p className="fatal">{dictionaries.en.startFailed}</p>),
  )
}
