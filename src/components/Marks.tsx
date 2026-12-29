import type { Entry } from '../api'
import { useTexts } from '../i18n'
import { Icon } from './icons'

/** After the name: an arrow for a link, and a cloud for a file that isn't on this Mac. */
export function Marks({ entry }: { entry: Entry }) {
  const t = useTexts()
  return (
    <>
      {entry.link && <small aria-hidden="true">↗</small>}
      {entry.away && (
        <small className="away" title={t.awayHint} aria-hidden="true">
          <Icon name="away" />
        </small>
      )}
    </>
  )
}
