/** After this many milliseconds without a key, typing starts a new name. */
const PAUSE = 1000

const marks = /\p{M}/gu
/** Capitals and accents don't matter, and macOS can store an accent as a separate character. */
const plain = (text: string) => text.normalize('NFD').replace(marks, '').toLowerCase()

/** What the user typed so far, and when. */
export type Typed = { text: string; time: number }
export const NOTHING: Typed = { text: '', time: 0 }

/** Adds a typed character, or starts again after a pause. A name can't start with a typed space. */
export function type({ text, time }: Typed, key: string, now: number): Typed {
  const before = now - time < PAUSE ? text : ''
  return { text: before || key !== ' ' ? before + plain(key) : '', time: now }
}

/**
 * The first item whose name starts with the typed text, or -1. If there is none and the same letter was typed again,
 * the next item after `at` that starts with this letter.
 */
export function findTyped(rows: readonly { name: string }[], text: string, at: number): number {
  if (!text) return -1
  const starts = (start: string) => (row: { name: string }) => plain(row.name).startsWith(start)
  const first = rows.findIndex(starts(text))
  const [letter = ''] = text
  if (first >= 0 || text !== letter.repeat(text.length)) return first
  const next = rows.slice(at + 1).findIndex(starts(letter))
  return next >= 0 ? at + 1 + next : rows.findIndex(starts(letter))
}
