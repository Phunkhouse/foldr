import { describe, expect, it } from 'vitest'
import { atEdge, drawnPart, itemAt, layOut, moveRows, positionOf } from './layout'
import { shorten } from './shorten'
import { entry } from './testing'

const items = (n: number, from = 0) => Array.from({ length: n }, (_, i) => entry(from + i, `file${i}`))
/** Room for three thumbnails next to each other. */
const tiles = { room: 3 * 132, size: 112, detail: false }

describe('layout', () => {
  const groups = [
    { id: 'a', title: 'A', entries: items(5) },
    { id: 'b', title: 'B', entries: items(2, 5) },
    { id: 'c', title: 'C', entries: items(4, 7) },
  ]
  const all = groups.flatMap((g) => g.entries)
  // 0 1 2 | 3 4 / 5 6 / 7 8 9 | 10
  const grouped = layOut(all, groups, tiles)

  it('gives the list one row for each item and heading', () => {
    const list = layOut(all, groups, null)
    expect([list.total, positionOf(list, 0).top, positionOf(list, 5)]).toEqual([
      14 * 30,
      30,
      { top: 7 * 30, left: 0, from: 6 * 30 },
    ])
    expect([moveRows(list, 4, 1), moveRows(list, 5, -1), moveRows(list, 10, 3)]).toEqual([5, 4, 10])
  })

  it('puts thumbnails in rows without overlapping', () => {
    expect(grouped.columns).toBe(3)
    const spots = all.map((_, i) => positionOf(grouped, i))
    expect(new Set(spots.map((s) => `${s.top} ${s.left}`)).size).toBe(all.length)
    expect((spots[2]?.left ?? 0) + (grouped.width ?? 0)).toBeLessThanOrEqual(tiles.room)
    expect((spots.at(-1)?.top ?? 0) + grouped.height).toBeLessThanOrEqual(grouped.total)
    // Even a very narrow pane has one column.
    expect(layOut(all, [], { ...tiles, room: 0 }).columns).toBe(1)
  })

  it('moves between rows, also to another group, and keeps the column', () => {
    expect([0, 2, 4, 6, 8, 10].map((i) => moveRows(grouped, i, 1))).toEqual([3, 4, 6, 8, 10, 10])
    expect([1, 3, 5, 6, 9, 10].map((i) => moveRows(grouped, i, -1))).toEqual([1, 0, 3, 4, 6, 7])
    expect([moveRows(grouped, 0, 20), moveRows(grouped, 10, -20)]).toEqual([10, 0])
  })

  it('knows the ends of a row', () => {
    const at = (side: 'left' | 'right') => all.map((_, i) => i).filter((i) => atEdge(grouped, i, side))
    expect(at('left')).toEqual([0, 3, 5, 7, 10])
    expect(at('right')).toEqual([2, 4, 6, 9, 10])
  })

  it('draws every item that can be seen, and only a few others', () => {
    const many = items(3000)
    const layout = layOut(many, [], tiles)
    const block = layout.blocks[0]
    if (!block) throw new Error('no items')
    const from = positionOf(layout, 1500).top
    const { start, entries } = drawnPart(layout, block, from, from + 600)
    expect(start).toBe(1500)
    expect(entries.length).toBeLessThan(15)
    expect(positionOf(layout, start + entries.length).top).toBeGreaterThanOrEqual(from + 600)
    expect([itemAt(layout, from), itemAt(layout, 0), itemAt(layOut([], [], tiles), 50)]).toEqual([1500, 0, 0])
  })
})

describe('shortening a name', () => {
  // Every letter is one wide.
  const cut = (name: string, after = 0) => shorten(name, 10, after, (text) => [...text].length)

  it('uses two lines, and breaks after a word where it can', () => {
    expect(cut('notes.txt')).toEqual(['notes.txt'])
    expect(cut('summer photos')).toEqual(['summer', 'photos'])
    expect(cut('abcdefghijklmno')).toEqual(['abcdefghij', 'klmno'])
  })

  it('cuts the middle, so the ending stays', () => {
    const name = 'holiday in the mountains 2026.jpeg'
    const lines = cut(name)
    expect(lines).toEqual(['holiday in', 't…026.jpeg'])
    // Marks after the name leave less room.
    expect(cut(name, 2).at(-1)).toBe('t…6.jpeg')
  })

  it('never repeats a letter, even when the ending does not fit', () => {
    expect(cut('abcdefghijklmnopqr', 4)).toEqual(['abcdefghij', 'k…opqr'])
    expect(cut('abcdefghijklmnopqrs')).toEqual(['abcdefghij', 'klmnopqrs'])
  })

  it('leaves room for marks after the name', () => {
    expect(cut('abcdefghij', 2)).toEqual(['abcdefghij'])
    expect(cut('abcdefghi', 2)).toEqual(['abcdefghi'])
  })
})
