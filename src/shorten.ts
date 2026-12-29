const letters = new Intl.Segmenter()
/** The end often says what kind of file it is, so this much of it stays if it fits. */
const TAIL = 8

/**
 * Fits a name in two lines by cutting its middle. `wide` measures a text, `room` is the width of a line, and
 * `after` is the space for marks after the name.
 */
export function shorten(name: string, room: number, after: number, wide: (text: string) => number): string[] {
  if (wide(name) + after <= room) return [name]
  // Letters with accents can be more than one character.
  const all = Array.from(letters.segment(name), (s) => s.segment)
  const text = (from: number, to?: number) => all.slice(from, to).join('')
  /** The most letters from here that fit, but at least one. */
  const most = (from: number, fits: (to: number) => boolean) => {
    let [low, high] = [from + 1, all.length]
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (fits(middle)) low = middle
      else high = middle - 1
    }
    return low
  }
  let end = most(0, (to) => wide(text(0, to)) <= room)
  // The first line ends after a word, if one fits.
  const word = end < all.length ? all.lastIndexOf(' ', end) : -1
  if (word > 0) end = word
  const first = text(0, end)
  const rest = text(end).trimStart()
  // The whole name fits, but not with the marks.
  if (!rest) return [first]
  if (wide(rest) + after <= room) return [first, rest]
  const from = all.length - Array.from(letters.segment(rest)).length
  let start = Math.max(from + 1, all.length - TAIL)
  const cut = (to: number) => `${text(from, to).trimEnd()}…${text(start).trimStart()}`
  const fits = (to: number) => wide(cut(to)) + after <= room
  // Very wide letters leave room for less of the ending.
  while (start < all.length - 1 && !fits(from + 1)) start++
  const to = most(from, (to) => to <= start && fits(to))
  return [first, cut(to)]
}
