import { type FormEvent, useState } from 'react'
import type { Pair, Place, Two } from '../api'
import { useTexts } from '../i18n'
import { Icon } from './icons'

export type PairActions = {
  open: (id: string) => void
  /** Returns true if the change was saved. */
  save: (name: string) => Promise<boolean>
  rename: (id: string, name: string) => Promise<boolean>
  remove: (id: string) => void
  move: (id: string, to: number) => void
  /** Points the pair at the two open folders. */
  replace: (id: string) => void
  /** Removes it without asking, and says that the folders are still there. */
  removeNow: (pair: Pair) => void
}

type PanelProps = { pairs: Pair[]; places: Two<Place>; actions: PairActions; onSaved: () => void }

export function PairsPanel({ pairs, places, actions, onSaved }: PanelProps) {
  const t = useTexts()
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (await actions.save(name)) onSaved()
  }

  return (
    <div className="stack">
      <h2>{t.savedPairs}</h2>
      <form className="stack small" onSubmit={save}>
        <div className="line">
          <input
            type="text"
            value={name}
            maxLength={80}
            aria-label={t.newPair}
            placeholder={t.newPair}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="button main" disabled={!name.trim()}>
            {t.save}
          </button>
        </div>
        <p className="note">{t.willSave(places[0].name, places[1].name)}</p>
      </form>
      {pairs.map((pair, i) => (
        <div key={pair.id} className="line">
          <input
            type="text"
            // Show the saved name after a rename. If it fails, onBlur puts the old name back.
            key={pair.name}
            defaultValue={pair.name}
            maxLength={80}
            aria-label={t.pairName(pair.name)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={async (e) => {
              const input = e.currentTarget
              if (input.value.trim() === pair.name) return
              if (!(await actions.rename(pair.id, input.value))) input.value = pair.name
            }}
          />
          <button
            type="button"
            className="tool"
            aria-label={t.moveEarlier(pair.name)}
            title={t.moveEarlier(pair.name)}
            disabled={i === 0}
            onClick={() => actions.move(pair.id, i - 1)}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            className="tool"
            aria-label={t.moveLater(pair.name)}
            title={t.moveLater(pair.name)}
            disabled={i === pairs.length - 1}
            onClick={() => actions.move(pair.id, i + 1)}
          >
            <Icon name="right" />
          </button>
          <button
            type="button"
            className="delete"
            aria-label={deleting === pair.id ? undefined : t.deleteLabel(pair.name)}
            onBlur={() => setDeleting(null)}
            onClick={() => (deleting === pair.id ? actions.remove(pair.id) : setDeleting(pair.id))}
          >
            {deleting === pair.id ? t.confirmDelete : t.delete}
          </button>
        </div>
      ))}
      {pairs.length > 0 && <p className="note">{t.deleteNote}</p>}
    </div>
  )
}
