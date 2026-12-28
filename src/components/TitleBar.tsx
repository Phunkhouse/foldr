import { useTexts } from '../i18n'
import { Icon, Logo } from './icons'

type Props = {
  /** The sidebar shows only icons. */
  folded: boolean
  onFold: (folded: boolean) => void
  /** The pane that these buttons act on. */
  paneName: string
  /** The active pane puts its buttons in this element. */
  toolsRef: (element: HTMLElement | null) => void
}

export function TitleBar({ folded, onFold, paneName, toolsRef }: Props) {
  const t = useTexts()
  const fold = folded ? t.showSidebarNames : t.foldSidebar

  return (
    <header className="title-bar" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <Logo />
        <span data-tauri-drag-region>Foldr</span>
      </div>
      <span className="rule" aria-hidden="true" data-tauri-drag-region />
      <button type="button" className="tool" aria-label={fold} title={fold} onClick={() => onFold(!folded)}>
        <Icon name="sidebar" />
      </button>
      <div
        ref={toolsRef}
        className="pane-tools"
        role="toolbar"
        aria-label={paneName}
        data-tauri-drag-region
      />
    </header>
  )
}
