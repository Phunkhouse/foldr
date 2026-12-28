import type { Entry, GroupKey, Sort, SortKey } from './api'
import type { Dict } from './i18n'

export const SORT_KEYS: SortKey[] = ['name', 'size', 'kind', 'modified', 'opened', 'created', 'added', 'tags']
export const GROUP_KEYS = SORT_KEYS.filter((key): key is GroupKey => key !== 'name')

/** The words for the direction depend on this. */
export const orderOf = (key: SortKey) =>
  key === 'size' ? 'size' : key === 'name' || key === 'kind' || key === 'tags' ? 'text' : 'date'

/** Start with the largest or newest first, but with A to Z for texts. */
export const usualSort = (key: SortKey) => ({ key, descending: orderOf(key) !== 'text' })

/** Name, size and modified date are always in the list. The others are read only when they are needed. */
const extra = (key: SortKey) => key !== 'name' && key !== 'size' && key !== 'modified'

/** A list read for the `from` sorting also has everything that `to` needs. */
export const covers = (from: Sort, to: Sort) =>
  (!extra(to.key) || to.key === from.key) && (!to.group || !extra(to.group) || to.group === from.group)

/** The last column shows the sorting if it has no column of its own. */
export const lastColumn = (sort: Sort): SortKey => (extra(sort.key) ? sort.key : 'modified')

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

export type Group = { id: string; title: string; entries: Entry[] }
/** Groups are ordered by their rank. A null rank comes last. */
type Rank = number | string | null

const FIRST = -Infinity

function dateGroup(ms: number | null, key: GroupKey, t: Dict, now: Date): [Rank, string] {
  const date = new Date(ms ?? Number.NaN)
  if (Number.isNaN(date.getTime())) return [null, key === 'opened' ? t.groups.neverOpened : t.groups.noDate]
  const day = (ago: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago)
  if (date >= day(-1)) return [0, t.groups.later]
  if (date >= day(0)) return [1, t.today]
  if (date >= day(1)) return [2, t.yesterday]
  if (date >= day(7)) return [3, t.groups.week]
  if (date >= day(30)) return [4, t.groups.month]
  const [year, month] = [date.getFullYear(), date.getMonth()]
  if (year === now.getFullYear()) return [20 - month, monthName(month, t)]
  // The oldest date has the highest rank.
  return [1_000_000 - year, String(year)]
}

function monthName(month: number, t: Dict) {
  const name = new Intl.DateTimeFormat(t.locale, { month: 'long' }).format(new Date(2026, month, 1))
  return name.charAt(0).toLocaleUpperCase(t.locale) + name.slice(1)
}

function groupOf(entry: Entry, key: GroupKey, t: Dict, now: Date): [Rank, string] {
  const { group } = entry
  if (key === 'kind') {
    if (entry.kind === 'folder') return [FIRST, t.groups.folders]
    const title = t.groups.kinds[group as keyof typeof t.groups.kinds]
    return title ? [title, title] : [null, t.groups.otherKinds]
  }
  if (key === 'size') {
    const { size } = entry
    if (entry.kind === 'folder') return [FIRST, t.groups.folders]
    if (size === null) return [null, t.groups.noSize]
    const rank = [100_000_000, 1_000_000, 100_000, 0].findIndex((least) => size >= least)
    return [rank, t.groups.sizes[rank] ?? '']
  }
  if (key === 'tags') {
    const name = Array.isArray(group) ? group[0]?.name : undefined
    return name === undefined ? [null, t.groups.noTags] : [name, name]
  }
  const ms = key === 'modified' ? entry.modified : group
  return dateGroup(typeof ms === 'number' ? ms : null, key, t, now)
}

/** Splits a sorted list into groups. Each item is in one group, and the items keep their order. */
export function groupEntries(sorted: readonly Entry[], sort: Sort, t: Dict, now = new Date()): Group[] {
  const { group: key } = sort
  if (!key) return []
  const groups = new Map<Rank, Group>()
  for (const entry of sorted) {
    const [rank, title] = groupOf(entry, key, t, now)
    const group = groups.get(rank)
    if (group) group.entries.push(entry)
    else groups.set(rank, { id: `${typeof rank} ${rank}`, title, entries: [entry] })
  }
  const { compare } = collator(t.locale)
  // Reversing the sorting by the same field also reverses the groups.
  const direction = sort.key === key && sort.descending !== usualSort(key).descending ? -1 : 1
  const fixed = (rank: Rank) => (rank === null ? 1 : rank === FIRST ? -1 : 0)
  return [...groups]
    .sort(([a], [b]) => {
      const place = fixed(a) - fixed(b)
      if (place) return place
      return (
        (typeof a === 'number' && typeof b === 'number' ? a - b : compare(String(a), String(b))) * direction
      )
    })
    .map(([, group]) => group)
}
