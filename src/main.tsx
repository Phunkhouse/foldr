import { createRoot } from 'react-dom/client'
import { App } from './App'
import { keepBrowserMenuInTextFields } from './contextMenu'
import './styles.css'

keepBrowserMenuInTextFields()

const container = document.getElementById('root')
if (container) createRoot(container).render(<App />)
