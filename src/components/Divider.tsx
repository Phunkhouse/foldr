import { useRef } from 'react'
import { useTexts } from '../i18n'

export const MIN = 25
export const MAX = 75
export const clampSplit = (value: number) => Math.min(MAX, Math.max(MIN, value))

type Props = { split: number; onChange: (split: number) => void; onDragging: (dragging: boolean) => void }

export function Divider({ split, onChange, onDragging }: Props) {
  const t = useTexts()
  const el = useRef<HTMLDivElement>(null)
  return (
    // biome-ignore lint/a11y/useSemanticElements: <hr> can't be dragged or focused as a divider
    <div
      ref={el}
      className="divider"
      role="separator"
      tabIndex={0}
      aria-label={t.paneWidth}
      aria-orientation="vertical"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={Math.round(split)}
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        onDragging(true)
      }}
      onPointerMove={(e) => {
        const area = el.current?.parentElement?.getBoundingClientRect()
        if (!area || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        onChange(clampSplit(((e.clientX - area.left) / area.width) * 100))
      }}
      onLostPointerCapture={() => onDragging(false)}
      onDoubleClick={() => onChange(50)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' ? -2 : e.key === 'ArrowRight' ? 2 : 0
        if (!step) return
        e.preventDefault()
        onChange(clampSplit(split + step))
      }}
    />
  )
}
