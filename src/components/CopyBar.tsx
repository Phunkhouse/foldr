import { useEffect, useRef, useState } from 'react'
import type { CopyAnswer, CopyEvent } from '../api'
import { useTexts } from '../i18n'

/** Quick copies finish before this, so nothing flashes on the screen. */
const SHOW_AFTER = 300

type Props = {
  /** The latest news. Null before the first one and after an answer. */
  event: CopyEvent | null
  folder: string
  moving: boolean
  onAnswer: (answer: CopyAnswer) => void
  onCancel: () => void
}

/** Shows progress while copying or moving, and asks what to do if names are taken. */
export function CopyBar({ event, folder, moving, onAnswer, onCancel }: Props) {
  const t = useTexts()
  const first = useRef<HTMLButtonElement>(null)
  const [slow, setSlow] = useState(false)
  const asking = event?.type === 'conflict'

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SHOW_AFTER)
    return () => clearTimeout(timer)
  }, [])
  useEffect(() => {
    if (asking) first.current?.focus()
  }, [asking])

  if (event?.type === 'conflict') {
    const { name, count, items } = event
    return (
      <div
        className="notice copy"
        role="alertdialog"
        aria-label={t.namesTaken}
        aria-describedby="copy-question"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          onCancel()
        }}
      >
        <p id="copy-question">
          {count === 1 ? t.nameTakenIn(name, folder) : t.namesTakenIn(count, items, name, folder)}{' '}
          {t.nothingReplaced}
        </p>
        <button ref={first} type="button" className="button quiet" onClick={onCancel}>
          {t.cancel}
        </button>
        {/* With one item, this would do the same as Cancel. */}
        {items > 1 && (
          <button type="button" className="button" onClick={() => onAnswer('skip')}>
            {t.skip}
          </button>
        )}
        <button type="button" className="button main" onClick={() => onAnswer('keepBoth')}>
          {t.keepBoth}
        </button>
      </div>
    )
  }
  if (!slow) return null
  const percent = event?.total ? Math.floor((event.done / event.total) * 100) : 0
  const text = event
    ? t.working(event.name, event.item, event.items, event.step)
    : moving
      ? t.preparingMove
      : t.preparingCopy
  return (
    <div className="notice copy">
      <p title={event?.name}>{text}</p>
      <progress aria-label={text} max={100} value={event?.total ? percent : undefined} />
      <button type="button" className="button" onClick={onCancel}>
        {t.cancel}
      </button>
    </div>
  )
}
