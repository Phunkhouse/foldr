import { type FormEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Place } from '../api'
import * as api from '../api'
import { errorText, useTexts } from '../i18n'
import type { Pane, PaneAction } from '../pane'
import { Icon } from './icons'
import { Popover } from './Popover'

type Props = {
  slot: number
  pane: Pane
  dispatch: (action: PaneAction) => void
  editing: boolean
  setEditing: (editing: boolean) => void
  onCrumb: (id: number) => void
  onDone: () => void
}

export function PathBar({ slot, pane, dispatch, editing, setEditing, onCrumb, onDone }: Props) {
  const t = useTexts()
  const disk = useRef<HTMLButtonElement>(null)
  const path = useRef<HTMLElement>(null)
  const [volumes, setVolumes] = useState<Place[] | null>(null)
  const loadingVolumes = useRef(false)
  const [volume, ...folders] = pane.place.crumbs
  const fitting = useFitting(path, pane.place, editing)
  const shown = folders.slice(-fitting)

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
          <nav ref={path} className="crumbs" title={pane.place.path}>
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
            {folders.length > shown.length && (
              <span className="sep" aria-hidden="true">
                › …
              </span>
            )}
            {shown.map((crumb, i) => {
              const current = i === shown.length - 1
              return (
                <span key={crumb.id} className="step">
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

/**
 * How many of the last folders fit in the path row. The current folder always counts, and is shortened if needed.
 * The names are measured in the row itself, so the result matches its font.
 */
function useFitting(row: RefObject<HTMLElement | null>, place: Place, editing: boolean): number {
  const [found, setFound] = useState({ place, count: Number.POSITIVE_INFINITY })
  useLayoutEffect(() => {
    const nav = row.current
    if (!nav || editing) return
    const width = (text: string, className: string, current = false) => {
      const probe = document.createElement('span')
      probe.className = `${className} probe`
      probe.textContent = text
      if (current) probe.setAttribute('aria-current', 'location')
      nav.append(probe)
      const { width } = probe.getBoundingClientRect()
      probe.remove()
      return width
    }
    const [disk, ...folders] = place.crumbs
    const first = width(`${disk?.name} ▾`, 'crumb', !folders.length)
    const separator = width('›', 'sep')
    const cut = width('› …', 'sep')
    const steps = folders.map(({ name }, i) => separator + width(name, 'crumb', i === folders.length - 1))
    const { paddingLeft, paddingRight } = getComputedStyle(nav)
    const padding = (Number.parseFloat(paddingLeft) || 0) + (Number.parseFloat(paddingRight) || 0)
    const update = () => {
      // The browser rounds this width, so leave a pixel free.
      const space = nav.clientWidth - 1 - padding - first
      const count = countFitting(steps, space, cut)
      setFound((now) => (now.place === place && now.count === count ? now : { place, count }))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [row, place, editing])
  return found.place === place ? found.count : Number.POSITIVE_INFINITY
}

/** Counts from the end. `cut` is the width of the mark for the folders left out. */
export function countFitting(steps: number[], space: number, cut: number): number {
  if (steps.reduce((sum, step) => sum + step, 0) <= space) return steps.length
  let left = space - cut
  let count = 0
  for (const step of [...steps].reverse()) {
    left -= step
    if (left < 0) break
    count += 1
  }
  return Math.max(count, 1)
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
