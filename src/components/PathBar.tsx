import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from 'react'
import type { Place } from '../api'
import * as api from '../api'
import { errorText, useTexts } from '../i18n'
import type { Pane, PaneAction } from '../pane'
import { Icon } from './icons'
import { Popover } from './Popover'

const SHOWN = 2

type Props = {
  slot: number
  pane: Pane
  dispatch: (action: PaneAction) => void
  onParent: () => void
  editing: boolean
  setEditing: (editing: boolean) => void
  creating: boolean
  setCreating: (creating: boolean) => void
  onCreated: (place: number, name: string) => void
  onCrumb: (id: number) => void
  onDone: () => void
  /** Says how the list is sorted and grouped now. */
  sortTitle: string
  /** Opens the sort menu at this point. */
  onSort: (e: MouseEvent, at: api.Point) => void
}

export function PathBar({
  slot,
  pane,
  dispatch,
  onParent,
  editing,
  setEditing,
  creating,
  setCreating,
  onCreated,
  onCrumb,
  onDone,
  sortTitle,
  onSort,
}: Props) {
  const t = useTexts()
  const disk = useRef<HTMLButtonElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const [volumes, setVolumes] = useState<Place[] | null>(null)
  const loadingVolumes = useRef(false)
  const [volume, ...folders] = pane.place.crumbs
  const shown = folders.slice(-SHOWN)

  const openVolumes = () => {
    if (volumes) return setVolumes(null)
    // A second click while the disks load must not open the list again later.
    if (loadingVolumes.current) return
    loadingVolumes.current = true
    api
      .listVolumes()
      .then(setVolumes, () => {})
      .finally(() => {
        loadingVolumes.current = false
      })
  }

  return (
    <div className="path">
      <button
        type="button"
        className="tool"
        aria-label={t.back}
        title={t.back}
        disabled={!pane.back.length}
        onClick={() => dispatch({ type: 'back' })}
      >
        <Icon name="back" />
      </button>
      <button
        type="button"
        className="tool"
        aria-label={t.forward}
        title={t.forward}
        disabled={!pane.forward.length}
        onClick={() => dispatch({ type: 'forward' })}
      >
        <Icon name="forward" />
      </button>
      <button
        type="button"
        className="tool"
        aria-label={t.parent}
        title={t.parent}
        disabled={pane.place.crumbs.length < 2}
        onClick={onParent}
      >
        <Icon name="up" />
      </button>
      {editing ? (
        <PathForm
          key={pane.place.id}
          slot={slot}
          path={pane.place.path}
          onCancel={() => {
            setEditing(false)
            onDone()
          }}
          onBlur={() => setEditing(false)}
          onGo={(place) => {
            setEditing(false)
            dispatch({ type: 'go', place })
            onDone()
          }}
        />
      ) : (
        <>
          <nav className="crumbs" title={pane.place.path}>
            <button
              ref={disk}
              type="button"
              className="crumb disk"
              title={t.chooseDisk}
              aria-label={`${volume?.name}, ${t.chooseDisk}`}
              aria-expanded={volumes !== null}
              aria-current={folders.length ? undefined : 'location'}
              onClick={openVolumes}
            >
              {volume?.name} <span aria-hidden="true">▾</span>
            </button>
            {folders.length > SHOWN && (
              <span className="sep" aria-hidden="true">
                › …
              </span>
            )}
            {shown.map((crumb, i) => {
              const current = i === shown.length - 1
              return (
                <span key={crumb.id} className={current ? 'step' : 'step earlier'}>
                  <span className="sep" aria-hidden="true">
                    ›
                  </span>
                  <button
                    type="button"
                    className="crumb"
                    aria-current={current ? 'location' : undefined}
                    onClick={() => (current ? dispatch({ type: 'refresh' }) : onCrumb(crumb.id))}
                  >
                    {crumb.name}
                  </button>
                </span>
              )
            })}
          </nav>
          <button
            type="button"
            className="tool"
            aria-label={t.editPath}
            title={`${t.editPath} (⇧⌘G)`}
            onClick={() => setEditing(true)}
          >
            <Icon name="edit" />
          </button>
        </>
      )}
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
        className={pane.sort.group ? 'tool sort on' : 'tool sort'}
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
        className="tool refresh"
        aria-label={t.refresh}
        title={`${t.refresh} (⌘R)`}
        onClick={() => dispatch({ type: 'refresh' })}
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
      {volumes && (
        <Popover label={t.chooseDisk} anchor={disk} align="left" onClose={() => setVolumes(null)}>
          {volumes.map((place) => (
            <button
              key={place.id}
              type="button"
              className="choice"
              onClick={() => {
                setVolumes(null)
                dispatch({ type: 'go', place })
                onDone()
              }}
            >
              {place.name}
            </button>
          ))}
        </Popover>
      )}
    </div>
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

type FormProps = {
  slot: number
  path: string
  onCancel: () => void
  onBlur: () => void
  onGo: (place: Place) => void
}

function PathForm({ slot, path, onCancel, onBlur, onGo }: FormProps) {
  const t = useTexts()
  const input = useRef<HTMLInputElement>(null)
  const open = useRef(true)
  const [error, setError] = useState<api.AppError | null>(null)

  useEffect(() => {
    open.current = true
    input.current?.focus()
    input.current?.select()
    return () => {
      open.current = false
    }
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      const place = await api.goToPath(input.current?.value ?? '')
      if (open.current) onGo(place)
    } catch (reason) {
      if (open.current) setError(api.toError(reason))
    }
  }

  return (
    <form className="path-form" onSubmit={submit}>
      <input
        ref={input}
        defaultValue={path}
        aria-label={t.fullPath}
        aria-invalid={error !== null}
        aria-describedby={error ? `path-error-${slot}` : undefined}
        autoComplete="off"
        spellCheck={false}
        onChange={() => setError(null)}
        // The window loses focus when the user switches apps. Keep what they typed.
        onBlur={() => document.hasFocus() && onBlur()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          onCancel()
        }}
      />
      {error && (
        <div className="field-error" id={`path-error-${slot}`} role="alert">
          {errorText(t, error)}
        </div>
      )}
    </form>
  )
}
