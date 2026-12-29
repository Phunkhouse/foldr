import { useMemo } from 'react'
import type { Entry } from '../api'
import { shorten } from '../shorten'
import { Marks } from './Marks'

let pen: CanvasRenderingContext2D | null | undefined

function wide(text: string): number {
  if (pen === undefined) {
    pen = document.createElement('canvas').getContext('2d')
    // The same as `.tile-name` in the styles.
    if (pen) pen.font = `12px ${getComputedStyle(document.body).fontFamily}`
  }
  return pen?.measureText(text).width ?? 0
}

/** The name under a thumbnail, in at most two lines. */
export function TileName({ entry, width }: { entry: Entry; width: number }) {
  const { name, link, away } = entry
  const marks = (link ? 16 : 0) + (away ? 18 : 0)
  const lines = useMemo(() => shorten(name, width * 0.97, marks, wide), [name, width, marks])
  return (
    <span className="tile-name">
      <span>{lines.join('\n')}</span>
      <Marks entry={entry} />
    </span>
  )
}
