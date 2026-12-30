import type { Entry } from './api'
import type { Group } from './sort'

export const ROW = 30
/** How wide a thumbnail can be, in points. Rust saves only these sizes (`ThumbnailSize`). A test compares them. */
export const SIZES = { min: 64, max: 224, step: 16, usual: 112 }
export const clampSize = (size: number) => Math.min(SIZES.max, Math.max(SIZES.min, size))

export const shotHeight = (size: number) => Math.round(size * 0.8)

/** Items in one group, or the whole folder. */
type Block = {
  group: Group | null
  entries: Entry[]
  /** The position of its first item among all items. */
  first: number
  /** Where the block starts, with its heading. */
  top: number
  /** Where its items start. */
  body: number
}

/** Where every item goes. All rows are equally tall, so only the visible ones have to be drawn. */
export type Layout = {
  blocks: Block[]
  /** Items next to each other. The list has one. */
  columns: number
  /** From one row to the next. */
  pitch: number
  /** One item. Without a width, it takes the whole row. */
  height: number
  width: number | null
  /** How far the first item is from the left, and from one item to the next. */
  left: number
  across: number
  total: number
}

type Tiles = {
  /** The width of the pane. */
  room: number
  size: number
  /** A line under the name, for the value the folder is sorted by. */
  detail: boolean
}

export function layOut(rows: Entry[], groups: Group[], tiles: Tiles | null): Layout {
  const blocks: Block[] = []
  const place = (columns: number, pitch: number, start: number, heading: number, after: number) => {
    let top = start
    let first = 0
    for (const group of groups.length ? groups : [null]) {
      const entries = group?.entries ?? rows
      const body = group ? top + heading : top
      blocks.push({ group, entries, first, top, body })
      top = body + Math.ceil(entries.length / columns) * pitch + (group ? after : 0)
      first += entries.length
    }
    return top
  }
  if (!tiles) {
    const total = place(1, ROW, 0, ROW, 0)
    return { blocks, columns: 1, pitch: ROW, height: ROW, width: null, left: 0, across: 0, total }
  }
  const width = tiles.size + 16
  // The space above and below the picture, two lines of the name, and the space below them.
  const height = 8 + shotHeight(tiles.size) + 7 + 32 + (tiles.detail ? 16 : 0) + 6
  const columns = Math.max(1, Math.floor((tiles.room + 4) / (width + 4)))
  const cell = (tiles.room - (columns - 1) * 4) / columns
  const left = Math.max(0, (cell - width) / 2)
  const total = place(columns, height + 8, 3, ROW + 4, 2)
  return { blocks, columns, pitch: height + 8, height, width, left, across: cell + 4, total }
}

const blockOf = ({ blocks }: Layout, i: number) =>
  blocks.find((b) => i >= b.first && i < b.first + b.entries.length)

export function positionOf(layout: Layout, i: number) {
  const block = blockOf(layout, i)
  if (!block) return { top: 0, left: 0, from: 0 }
  const row = Math.floor((i - block.first) / layout.columns)
  const top = block.body + row * layout.pitch
  return {
    top,
    left: layout.left + ((i - block.first) % layout.columns) * layout.across,
    /** Where to scroll to show it. The first row of a group also shows the heading. */
    from: row ? top : block.group ? block.top : top - (layout.width === null ? 0 : 3),
  }
}

/** The first item that is at least partly below this height. */
export function itemAt(layout: Layout, y: number): number {
  for (const { entries, first, body } of layout.blocks) {
    const row = Math.max(0, Math.ceil((y - body - layout.height + 1) / layout.pitch))
    if (row * layout.columns < entries.length) return first + row * layout.columns
  }
  return 0
}

/** The item this many rows down, or up with a negative number. Stays in the same column where it can. */
export function moveRows(layout: Layout, i: number, rows: number): number {
  let at = i
  for (let left = Math.abs(rows); left > 0; left--) {
    const block = blockOf(layout, at)
    if (!block) return at
    const column = (at - block.first) % layout.columns
    const end = block.first + block.entries.length
    const row = at - column
    if (rows > 0) {
      const next = row + layout.columns
      if (next < end) at = Math.min(next + column, end - 1)
      else {
        const after = blockOf(layout, end)
        if (!after || after === block) return at
        at = Math.min(end + column, end + after.entries.length - 1)
      }
    } else if (row > block.first) at -= layout.columns
    else {
      const before = row > 0 ? blockOf(layout, row - 1) : undefined
      if (!before) return at
      const last = before.entries.length - 1
      at = before.first + Math.min(last, last - (last % layout.columns) + column)
    }
  }
  return at
}

/** Whether the item is the first or the last one in its row. */
export function atEdge(layout: Layout, i: number, side: 'left' | 'right'): boolean {
  const block = blockOf(layout, i)
  if (!block) return true
  const at = i - block.first
  const column = at % layout.columns
  return side === 'left' ? column === 0 : column === layout.columns - 1 || at === block.entries.length - 1
}

/** The part of a block's items that has to be drawn between these heights. */
export function drawnPart(layout: Layout, { entries, body }: Block, from: number, to: number) {
  const row = (y: number) => Math.max(0, (y - body) / layout.pitch)
  const start = Math.floor(row(from)) * layout.columns
  return { start, entries: entries.slice(start, Math.ceil(row(to)) * layout.columns) }
}
