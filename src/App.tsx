import { Logo } from './components/icons'

export function App() {
  return (
    <main className="app">
      <header className="title-bar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <Logo />
          <span data-tauri-drag-region>Foldr</span>
        </div>
      </header>
    </main>
  )
}
