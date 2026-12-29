import { type FormEvent, type MouseEvent, useRef, useState } from 'react'
import * as api from '../api'
import { errorText, useTexts } from '../i18n'
import type { Pane, PaneAction } from '../pane'
import { Icon } from './icons'
import { Popover } from './Popover'

type Props = {
  pane: Pane
  dispatch: (action: PaneAction) => void
  onParent: (byMouse: boolean) => void
  creating: boolean
  setCreating: (creating: boolean) => void
  onCreated: (place: number, name: string) => void
  /** Returns the keyboard to the list. After a click, the list needs no outline. */
  onDone: (byMouse?: boolean) => void
  /** Says how the list is sorted and grouped now. */
  sortTitle: string
  /** Opens the sort menu at this point. */
  onSort: (e: MouseEvent, at: api.Point) => void
}

/** The keyboard also sends a click, but without a count. */
const clicked = (e: MouseEvent) => e.detail > 0

/** The buttons in the title bar. They belong to the active pane. */
export function PaneTools({
  pane,
  dispatch,
  onParent,
  creating,
  setCreating,
  onCreated,
  onDone,
  sortTitle,
  onSort,
}: Props) {
  const t = useTexts()
  const add = useRef<HTMLButtonElement>(null)
  const go = (type: 'back' | 'forward' | 'refresh') => (e: MouseEvent) => {
    dispatch({ type })
    onDone(clicked(e))
  }

  return (
    <>
      <button
        type="button"
        className="tool"
        aria-label={t.back}
        title={t.back}
        disabled={!pane.back.length}
        onClick={go('back')}
      >
        <Icon name="back" />
      </button>
      <button
        type="button"
        className="tool"
        aria-label={t.forward}
        title={t.forward}
        disabled={!pane.forward.length}
        onClick={go('forward')}
      >
        <Icon name="forward" />
      </button>
      <button
        type="button"
        className="tool"
        aria-label={t.parent}
        title={t.parent}
        disabled={pane.place.crumbs.length < 2}
        onClick={(e) => onParent(clicked(e))}
      >
        <Icon name="up" />
      </button>
      <span className="gap" data-tauri-drag-region />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would need its own styles */}
      <div className="views" role="group" aria-label={t.view}>
        {([true, false] as const).map((thumbnails) => {
          const name = thumbnails ? 'thumbnails' : 'list'
          return (
            <button
              key={name}
              type="button"
              className="tool"
              aria-label={t[name]}
              title={`${t[name]} (${thumbnails ? '⌘1' : '⌘2'})`}
              aria-pressed={pane.thumbnails === thumbnails}
              onClick={(e) => {
                dispatch({ type: 'view', thumbnails })
                onDone(clicked(e))
              }}
            >
              <Icon name={name} />
            </button>
          )
        })}
      </div>
      <span className="rule" aria-hidden="true" data-tauri-drag-region />
      <button
        ref={add}
        type="button"
        className="tool"
        aria-label={t.newFolder}
        title={`${t.newFolder} (⇧⌘N)`}
        aria-expanded={creating}
        disabled={!pane.entries}
        onClick={() => setCreating(!creating)}
      >
        <Icon name="newFolder" />
      </button>
      <button
        type="button"
        className={pane.sort.group ? 'tool on' : 'tool'}
        aria-label={t.sortAndGroup}
        title={sortTitle}
        aria-haspopup="menu"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          onSort(e, { x: box.left, y: box.bottom + 4 })
        }}
      >
        <Icon name="sort" />
      </button>
      <button
        type="button"
        className="tool"
        aria-label={t.refresh}
        title={`${t.refresh} (⌘R)`}
        onClick={go('refresh')}
      >
        <Icon name="refresh" />
      </button>
      {creating && (
        <Popover label={t.newFolder} anchor={add} align="right" onClose={() => setCreating(false)}>
          <FolderForm
            place={pane.place.id}
            onCreated={(name) => {
              setCreating(false)
              onCreated(pane.place.id, name)
              onDone()
            }}
          />
        </Popover>
      )}
    </>
  )
}

function FolderForm({ place, onCreated }: { place: number; onCreated: (name: string) => void }) {
  const t = useTexts()
  const [name, setName] = useState('')
  const [error, setError] = useState<api.AppError | null>(null)
  const busy = useRef(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy.current) return
    busy.current = true
    try {
      await api.createFolder(place, name)
      onCreated(name)
    } catch (reason) {
      setError(api.toError(reason))
    } finally {
      busy.current = false
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="line">
        <input
          type="text"
          value={name}
          aria-label={t.newFolderName}
          placeholder={t.newFolderName}
          aria-invalid={error !== null}
          aria-describedby={error ? 'folder-error' : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
        />
        <button type="submit" className="button" disabled={!name.trim()}>
          {t.create}
        </button>
      </div>
      {error && (
        <p className="form-error" id="folder-error" role="alert">
          {errorText(t, error)}
        </p>
      )}
    </form>
  )
}
