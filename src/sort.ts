import type { Entry, Sort, SortKey } from './api'

export const SORT_KEYS: SortKey[] = ['name', 'size', 'kind', 'modified', 'opened', 'created', 'added', 'tags']

/** The words for the direction depend on this. */
export const orderOf = (key: SortKey) =>
  key === 'size' ? 'size' : key === 'name' || key === 'kind' || key === 'tags' ? 'text' : 'date'

/** Start with the largest or newest first, but with A to Z for texts. */
export const usualSort = (key: SortKey): Sort => ({ key, descending: orderOf(key) !== 'text' })

/** Name, size and modified date are always in the list. The others are read only when they are needed. */
export const needsDetail = ({ key }: Sort) => key !== 'name' && key !== 'size' && key !== 'modified'

/** The last column shows the sorting if it has no column of its own. */
export const lastColumn = (sort: Sort): SortKey => (needsDetail(sort) ? sort.key : 'modified')

const collators = new Map<string, Intl.Collator>()

function collator(locale: string): Intl.Collator {
  let found = collators.get(locale)
  if (!found) {
    found = new Intl.Collator(locale, { numeric: true })
    collators.set(locale, found)
  }
  return found
}

function sortValue(entry: Entry, sort: Sort): number | string | null {
  if (sort.key === 'name') return entry.name
  if (sort.key === 'size') return entry.size
  if (sort.key === 'modified') return entry.modified
  const { detail } = entry
  return Array.isArray(detail) ? detail.map((tag) => tag.name).join(', ') : detail
}

/** Folders always come first, and items without a value last. Items with the same value are sorted by name. */
export function sortEntries(entries: readonly Entry[], sort: Sort, locale: string): Entry[] {
  const { compare } = collator(locale)
  const direction = sort.descending ? -1 : 1
  return entries
    .map((entry) => ({ entry, value: sortValue(entry, sort) }))
    .sort((a, b) => {
      const folders = Number(b.entry.kind === 'folder') - Number(a.entry.kind === 'folder')
      if (folders) return folders
      const [x, y] = [a.value, b.value]
      const byName = () => compare(a.entry.name, b.entry.name)
      if (x === null || y === null) return Number(x === null) - Number(y === null) || byName()
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : compare(String(x), String(y))
      return order * direction || byName()
    })
    .map(({ entry }) => entry)
}
