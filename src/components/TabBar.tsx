import { type KeyboardEvent, useLayoutEffect, useRef } from 'react'
import { useTexts } from '../i18n'
import type { Tab } from '../pane'
import { Icon } from './icons'

type Props = {
  tabs: Tab[]
  active: number
  onNew: () => void
  onOpen: (tab: number) => void
  onClose: (tab: number) => void
  /** Return keyboard focus to the list. */
  onDone: () => void
}

export function TabBar({ tabs, active, onNew, onOpen, onClose, onDone }: Props) {
  const t = useTexts()
  const bar = useRef<HTMLDivElement>(null)
  const current = () => bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when another tab opens or the number of tabs changes
  useLayoutEffect(() => {
    // The whole tab, with its close button.
    current()?.parentElement?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    // With the arrow keys, focus moves along the tabs.
    if (bar.current?.contains(document.activeElement)) current()?.focus()
  }, [active, tabs.length])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    const at = tabs.findIndex((tab) => tab.id === active)
    const next = e.key === 'ArrowLeft' ? tabs[at - 1] : e.key === 'ArrowRight' ? tabs[at + 1] : undefined
    if (!next) return
    e.preventDefault()
    onOpen(next.id)
  }

  return (
    <div className="tab-bar">
      <div ref={bar} className="tabs" role="tablist" aria-label={t.tabs} onKeyDown={onKeyDown}>
        {tabs.map(({ id, pane }) => (
          <div key={id} className={id === active ? 'tab open' : 'tab'} role="presentation">
            <button
              type="button"
              role="tab"
              aria-selected={id === active}
              tabIndex={id === active ? 0 : -1}
              title={pane.place.path}
              onClick={() => {
                onOpen(id)
                onDone()
              }}
            >
              {pane.place.name}
            </button>
            {tabs.length > 1 && (
              // For the mouse only. With the keyboard, ⌘W closes the open tab.
              <button
                type="button"
                className="close-tab"
                tabIndex={-1}
                aria-hidden="true"
                title={id === active ? `${t.closeTab} (⌘W)` : t.closeTab}
                onClick={() => {
                  onClose(id)
                  onDone()
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="tool"
        aria-label={t.newTab}
        title={`${t.newTab} (⌘T)`}
        onClick={() => {
          onNew()
          onDone()
        }}
      >
        <Icon name="add" />
      </button>
    </div>
  )
}
