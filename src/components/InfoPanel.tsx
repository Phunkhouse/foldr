import type { Info, Point } from '../api'
import { formatDate, formatSize } from '../format'
import { useTexts } from '../i18n'
import { Icon } from './icons'
import { Popover } from './Popover'

export type ShownInfo = { name: string; where: string; at: Point; info: Info }
type Props = ShownInfo & { onClose: () => void }

export function InfoPanel({ name, where, at, info, onClose }: Props) {
  const t = useTexts()
  const { kind, typeName, size, modified, items } = info
  const dot = name.lastIndexOf('.')
  const about = [
    [t.kind, t.kindOf(kind, typeName, dot > 0 ? name.slice(dot + 1).toUpperCase() : '')],
    [t.size, items !== null ? t.items(items) : size !== null ? formatSize(size, t) : '–'],
    [t.where, where || '–'],
    [t.modified, modified === null ? '–' : formatDate(modified, t)],
  ]
  return (
    <Popover label={t.infoAbout(name)} anchor={at} align="left" onClose={onClose}>
      <div className="info-panel">
        <h2>{name}</h2>
        <button type="button" className="tool" aria-label={t.closeInfo} title={t.closeInfo} onClick={onClose}>
          <Icon name="close" />
        </button>
        <dl>
          {about.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Popover>
  )
}
