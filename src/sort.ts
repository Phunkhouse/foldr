import type { Entry, Sort } from './api'

const collators = new Map<string, Intl.Collator>()

function collator(locale: string): Intl.Collator {
  let found = collators.get(locale)
  if (!found) {
    found = new Intl.Collator(locale, { numeric: true })
    collators.set(locale, found)
  }
  return found
}

/** Folders always come first. Items with the same value are sorted by name. */
export function sortEntries(entries: readonly Entry[], sort: Sort, locale: string): Entry[] {
  const { compare } = collator(locale)
  const direction = sort.descending ? -1 : 1
  const value = (e: Entry) => (sort.key === 'size' ? e.size : e.modified) ?? Number.NEGATIVE_INFINITY
  return [...entries].sort((a, b) => {
    const folders = Number(b.kind === 'folder') - Number(a.kind === 'folder')
    if (folders) return folders
    if (sort.key !== 'name') {
      const [x, y] = [value(a), value(b)]
      if (x !== y) return (x < y ? -1 : 1) * direction
      return compare(a.name, b.name)
    }
    return compare(a.name, b.name) * direction
  })
}
