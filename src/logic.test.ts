import { describe, expect, it, vi } from 'vitest'
import browseRs from '../src-tauri/src/browse.rs?raw'
import libraryRs from '../src-tauri/src/library.rs?raw'
import { type Entry, type Sort, type SortKey, toError } from './api'
import { EXTENSIONS, fileType } from './fileType'
import { formatDate, formatSize } from './format'
import { dictionaries, errorText } from './i18n'
import { SIZES } from './layout'
import { newPane, type Pane, type PaneAction, paneReducer } from './pane'
import { groupEntries, sortEntries } from './sort'
import { entry, folder, place } from './testing'
import { findTyped, NOTHING, type } from './typing'

const { en, cs } = dictionaries

describe('sorting', () => {
  const items = [
    entry(1, 'file10', { size: 5, modified: 3 }),
    folder(2, 'Zoo', { modified: 1 }),
    entry(3, 'file2', { size: 50, modified: 2 }),
    entry(4, 'App.app', { kind: 'package', size: null, modified: null }),
    folder(5, 'alpha', { modified: 9 }),
  ]
  const ids = (key: 'name' | 'size' | 'modified', descending: boolean) =>
    sortEntries(items, { key, descending }, 'en-GB').map((e) => e.id)

  it('keeps folders first and sorts numbers naturally', () => {
    expect(ids('name', false)).toEqual([5, 2, 4, 3, 1])
    expect(ids('name', true)).toEqual([2, 5, 1, 3, 4])
  })

  it('sorts by size and date in both directions', () => {
    expect(ids('size', true)).toEqual([5, 2, 3, 1, 4])
    expect(ids('size', false)).toEqual([5, 2, 1, 3, 4])
    expect(ids('modified', true)).toEqual([5, 2, 1, 3, 4])
    expect(items[0]?.id).toBe(1)
  })

  it('sorts by details, with items that have none last', () => {
    const tag = (name: string) => ({ name, color: 0 })
    const found = [
      entry(1, 'b', { detail: [tag('Work')] }),
      entry(2, 'a'),
      entry(3, 'c', { detail: [tag('Home'), tag('Work')] }),
      folder(4, 'z'),
    ]
    const order = (list: typeof found, key: SortKey, descending: boolean) =>
      sortEntries(list, { key, descending }, 'en-GB').map((e) => e.id)
    expect(order(found, 'tags', false)).toEqual([4, 3, 1, 2])
    expect(order(found, 'tags', true)).toEqual([4, 1, 3, 2])
    const dates = [entry(1, 'b', { detail: 5 }), entry(2, 'a'), entry(3, 'c', { detail: 40 })]
    expect(order(dates, 'opened', true)).toEqual([3, 1, 2])
    expect(order(dates, 'opened', false)).toEqual([1, 3, 2])
  })

  it('uses Czech alphabetical order', () => {
    const names = ['chata', 'cibule', 'hora', 'čaj'].map((n, i) => entry(i, n))
    const sorted = sortEntries(names, { key: 'name', descending: false }, 'cs-CZ').map((e) => e.name)
    expect(sorted).toEqual(['cibule', 'čaj', 'hora', 'chata'])
  })

  it('sorts 10,000 items quickly', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => entry(i, `file-${(i * 7919) % 10_000}.txt`))
    const begin = performance.now()
    expect(sortEntries(many, { key: 'name', descending: false }, 'en-GB')[9]?.name).toBe('file-9.txt')
    expect(performance.now() - begin).toBeLessThan(500)
  })
})

describe('grouping', () => {
  const now = new Date(2026, 11, 28, 12)
  const groups = (list: Entry[], sort: Sort, t = en) =>
    groupEntries(sortEntries(list, sort, t.locale), sort, t, now).map((g) => [
      g.title,
      ...g.entries.map((e) => e.id),
    ])
  const byName = { key: 'name', descending: false } as const
  const at = (...date: [number, number, number, number?]) => new Date(...date).getTime()

  it('has no groups without a grouping', () => {
    expect(groups([entry(1, 'a')], byName)).toEqual([])
  })

  it('groups by date, with the newest first and items without a date last', () => {
    const dates = [
      at(2026, 11, 28, 0),
      at(2026, 11, 27, 23),
      at(2026, 11, 21),
      at(2026, 11, 20),
      at(2026, 10, 28),
      at(2026, 10, 27),
      at(2026, 0, 5),
      at(2025, 11, 31),
      at(2019, 5, 1),
      at(2026, 11, 29, 0),
    ]
    const list = [
      entry(99, 'none', { modified: null }),
      ...dates.map((d, i) => entry(i, `f${i}`, { modified: d })),
    ]
    const newest = [
      ['Later', 9],
      ['Today', 0],
      ['Yesterday', 1],
      ['Previous 7 days', 2],
      ['Previous 30 days', 3, 4],
      ['November', 5],
      ['January', 6],
      ['2025', 7],
      ['2019', 8],
    ]
    const none = ['No date', 99]
    expect(groups(list, { ...byName, group: 'modified' })).toEqual([...newest, none])
    // The same field turns the groups around too, but another one doesn't.
    const oldest = groups(list, { key: 'modified', descending: false, group: 'modified' })
    expect(oldest.map(([title]) => title)).toEqual([...newest.map(([title]) => title).reverse(), 'No date'])
    expect(groups(list, { key: 'name', descending: true, group: 'modified' })[0]?.[0]).toBe('Later')
    expect(groups(list, { ...byName, group: 'modified' }, cs)[5]?.[0]).toBe('Listopad')
    expect(groups([entry(1, 'a')], { ...byName, group: 'opened' })).toEqual([['Never opened', 1]])
  })

  it('puts folders in their own first group by size and kind', () => {
    const list = [
      folder(1, 'f'),
      entry(2, 'big', { size: 100_000_000, group: 'movie' }),
      entry(3, 'mid', { size: 99_999_999, group: 'image' }),
      entry(4, 'small', { size: 99_999 }),
      entry(5, 'Tool.app', { kind: 'package', size: null, group: 'app' }),
    ]
    const sizes = [
      ['Folders', 1],
      ['Over 100 MB', 2],
      ['1 MB to 100 MB', 3],
      ['Under 100 kB', 4],
      ['No size', 5],
    ]
    expect(groups(list, { ...byName, group: 'size' })).toEqual(sizes)
    expect(groups(list, { key: 'size', descending: false, group: 'size' }).map((g) => g[0])).toEqual([
      'Folders',
      'Under 100 kB',
      '1 MB to 100 MB',
      'Over 100 MB',
      'No size',
    ])
    const kinds = (sort: Sort) => groups(list, sort).map((g) => g[0])
    expect(kinds({ ...byName, group: 'kind' })).toEqual(['Folders', 'Apps', 'Images', 'Movies', 'Other'])
    expect(kinds({ key: 'kind', descending: true, group: 'kind' })).toEqual([
      'Folders',
      'Movies',
      'Images',
      'Apps',
      'Other',
    ])
  })

  it('shows an item with several tags once, under its first tag', () => {
    const tag = (name: string) => ({ name, color: 0 })
    const list = [
      entry(1, 'b', { group: [tag('Work'), tag('Home')] }),
      entry(2, 'a'),
      entry(3, 'c', { group: [tag('Home')] }),
      folder(4, 'z', { group: [tag('Work')] }),
    ]
    expect(groups(list, { ...byName, group: 'tags' })).toEqual([
      ['Home', 3],
      ['Work', 4, 1],
      ['No tags', 2],
    ])
  })

  it('groups 10,000 items quickly', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => entry(i, `f${i}`, { modified: i * 170_000_000 }))
    const begin = performance.now()
    groups(many, { ...byName, group: 'modified' })
    expect(performance.now() - begin).toBeLessThan(500)
  })
})

/** Here and not in Rust, because a pull request that changes only the interface skips the Rust tests. */
describe('rules that Rust repeats', () => {
  it('makes previews of the same file types', () => {
    const list = browseRs.match(/const PREVIEWS: &str = "([^"]+)"/)?.[1] ?? ''
    // A backslash continues the text on the next line.
    const inRust = list.split(/[\s\\]+/)
    const here = [EXTENSIONS.pdf, EXTENSIONS.image, EXTENSIONS.video].join(' ').split(' ')
    expect(inRust.sort()).toEqual(here.sort())
  })

  it('saves the same thumbnail sizes', () => {
    const inRust = (name: string) => Number(libraryRs.match(`pub const ${name}: u32 = (\\d+);`)?.[1])
    const { min, max, step, usual } = SIZES
    expect([inRust('MIN'), inRust('MAX'), inRust('STEP'), inRust('USUAL')]).toEqual([min, max, step, usual])
  })
})

describe('file types', () => {
  const type = (name: string, kind: Entry['kind'] = 'file') => fileType({ name, kind, icon: null })

  it.each([
    ['Trip plan.pdf', 'pdf'],
    ['Talk.key', 'slides'],
    ['Budget.XLSX', 'sheet'],
    ['Lake.heic', 'image'],
    ['Sunrise.mov', 'video'],
    ['Interview.mp3', 'audio'],
    ['Notes.v2.txt', 'text'],
    ['Old files.tar.gz', 'archive'],
    ['index.html', 'code'],
    ['data.unknown', 'unknown'],
    ['zip', 'unknown'],
    ['.zip', 'unknown'],
    ['constructor.toString', 'unknown'],
  ])('%s is %s', (name, expected) => expect(type(name)).toBe(expected))

  it('knows apps and folders from their kind, not only the name', () => {
    expect(fileType(entry(1, 'Player.app', { kind: 'package', icon: '1' }))).toBe('app')
    expect(fileType(entry(1, 'My player', { kind: 'package', icon: '1' }))).toBe('app')
    expect(type('Player.app')).toBe('unknown')
    expect(type('Talk.key', 'package')).toBe('slides')
    expect(type('Photos.zip', 'folder')).toBe('folder')
  })
})

describe('formatting', () => {
  it('uses units of 1,000 and never shows 1,000 of a unit', () => {
    expect([0, 999, 1000, 1234, 999_499, 999_500, 2_400_000_000].map((n) => formatSize(n, en))).toEqual([
      '0 B',
      '999 B',
      '1 kB',
      '1.2 kB',
      '999 kB',
      '1 MB',
      '2.4 GB',
    ])
    expect(formatSize(4_800_000, cs)).toBe('4,8 MB')
  })

  it('names today and yesterday, including across a new year', () => {
    const now = new Date(2027, 0, 1, 12, 0)
    expect(formatDate(new Date(2027, 0, 1, 9, 5).getTime(), en, now)).toMatch(/^Today 0?9:05$/)
    expect(formatDate(new Date(2026, 11, 31, 23, 0).getTime(), cs, now)).toBe('Včera 23:00')
    expect(formatDate(new Date(2026, 11, 30).getTime(), en, now)).toBe('30 Dec 2026')
    expect(formatDate(Number.MAX_SAFE_INTEGER, en, now)).toBe('–')
  })

  it('gives the same text as the built-in functions, in any time zone', () => {
    // The Mac's time zone can change while Foldr is open. The offsets are minutes behind UTC in winter.
    const zones = [
      {
        zone: 'Europe/Prague',
        offset: -60,
        clockChanges: [
          [2025, 9, 26],
          [2026, 2, 29],
        ] as const,
      },
      {
        zone: 'America/New_York',
        offset: 300,
        clockChanges: [
          [2025, 10, 2],
          [2026, 2, 8],
        ] as const,
      },
      { zone: 'Asia/Kathmandu', offset: -345, clockChanges: [] },
    ]
    try {
      for (const { zone, offset, clockChanges } of zones) {
        vi.stubEnv('TZ', zone)
        expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(offset)
        const now = new Date(2026, 6, 15, 12, 0)
        const hoursAgo = Array.from({ length: 48 }, (_, i) => i)
        // Every other day, each time an hour earlier, so all hours of the day are included.
        for (let hours = 48; hours < 24 * 400; hours += 49) hoursAgo.push(hours)
        for (const [year, month, day] of clockChanges) {
          const midnight = new Date(year, month, day)
          const start = Math.round((now.getTime() - midnight.getTime()) / 3_600_000)
          for (let i = -1; i <= 25; i++) hoursAgo.push(start - i)
        }
        for (const t of [en, cs]) {
          for (const hours of hoursAgo) {
            const date = new Date(now.getTime() - hours * 3_600_000)
            const time = date.toLocaleTimeString(t.locale, { hour: 'numeric', minute: '2-digit' })
            const day = date.toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' })
            // It's noon now, so today is the last 12 hours and yesterday the 24 before that.
            const wanted = hours <= 12 ? `${t.today} ${time}` : hours <= 36 ? `${t.yesterday} ${time}` : day
            expect(formatDate(date.getTime(), t, now)).toBe(wanted)
          }
        }
      }
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('prepares each language only once', () => {
    const now = new Date(2026, 6, 15, 12, 0)
    const show = () =>
      [en, cs].flatMap((t) => [
        formatSize(1234, t),
        formatSize(123_456, t),
        formatDate(now.getTime(), t, now),
        formatDate(0, t, now),
      ])
    const before = show()
    const slow = [
      vi.spyOn(Intl, 'DateTimeFormat'),
      vi.spyOn(Intl, 'NumberFormat'),
      vi.spyOn(Number.prototype, 'toLocaleString'),
      vi.spyOn(Date.prototype, 'toLocaleTimeString'),
      vi.spyOn(Date.prototype, 'toLocaleDateString'),
    ]
    expect(show()).toEqual(before)
    for (const used of slow) expect(used).not.toHaveBeenCalled()
  })
})

describe('languages', () => {
  it('has text for every error in both languages', () => {
    for (const t of [en, cs]) {
      for (const code of Object.keys(t.errors) as (keyof typeof t.errors)[]) {
        expect(errorText(t, { code, detail: 'USB' }).length).toBeGreaterThan(5)
      }
      expect(errorText(t, { code: 'diskOff', detail: 'USB' })).toContain('USB')
    }
  })

  it('uses the right plural forms', () => {
    expect([0, 1, 2].map(en.items)).toEqual(['0 items', '1 item', '2 items'])
    expect([0, 1, 4, 5].map(cs.items)).toEqual(['0 položek', '1 položka', '4 položky', '5 položek'])
    expect(en.items(10_000)).toBe('10,000 items')
    expect(cs.items(10_000)).toMatch(/^10\s000 položek$/)
  })

  it('treats unknown errors as unexpected', () => {
    expect(toError({ code: 'noAccess' })).toEqual({ code: 'noAccess' })
    expect(toError({ code: 'surprise' }).code).toBe('internal')
    expect(toError(null).code).toBe('internal')
  })
})

describe('pane', () => {
  const disk = place([1, 'Macintosh HD'])
  const home = place([1, 'Macintosh HD'], [2, 'me'])
  const work = place([1, 'Macintosh HD'], [2, 'me'], [3, 'Work'])
  const run = (pane: Pane, ...actions: PaneAction[]) => actions.reduce(paneReducer, pane)

  it('waits for a list that has the new item', () => {
    const start = newPane({ place: place([1, 'Disk']), sort: { key: 'name', descending: false } })
    const list = (request: number, ...names: string[]): PaneAction => ({
      type: 'loaded',
      place: 1,
      request,
      entries: names.map((name, i) => entry(request * 10 + i, name)),
    })
    // The folder was already being read when the new folder was created.
    let pane = run(
      start,
      list(0, 'a'),
      { type: 'refresh' },
      { type: 'created', place: 1, name: 'caf\u00e9', choices: 0 },
    )
    pane = run(pane, list(1, 'a'))
    expect(pane.selected.size).toBe(0)
    pane = run(pane, list(2, 'a', 'cafe\u0301'))
    expect([[...pane.selected], pane.focus, pane.reveal]).toEqual([[21], 21, 1])
    // It's selected only once.
    pane = run(pane, { type: 'select', selected: new Set(), focus: null, anchor: null }, { type: 'refresh' })
    pane = run(pane, list(3, 'a', 'cafe\u0301'))
    expect(pane.selected.size).toBe(0)
    // A change in a folder the user has left is ignored.
    expect(run(pane, { type: 'created', place: 9, name: 'x', choices: pane.choices })).toBe(pane)
  })
  const opened = (at = home) => newPane({ place: at, sort: { key: 'name', descending: false } })
  const loaded = (pane: Pane, entries = [entry(10, 'a'), entry(11, 'b')]): PaneAction => ({
    type: 'loaded',
    place: pane.place.id,
    request: pane.request,
    entries,
  })

  it('goes back and forward, even when pressed quickly', () => {
    let pane = run(opened(disk), { type: 'go', place: home }, { type: 'go', place: work })
    expect([pane.place.id, pane.direction, pane.back.length]).toEqual([3, 1, 2])
    pane = run(pane, { type: 'back' }, { type: 'back' }, { type: 'back' })
    expect([pane.place.id, pane.direction, pane.forward.length]).toEqual([1, -1, 2])
    pane = run(pane, { type: 'forward' })
    expect([pane.place.id, pane.direction]).toEqual([2, 1])
    pane = run(pane, { type: 'go', place: disk })
    expect([pane.forward.length, pane.direction]).toEqual([0, -1])
  })

  it('selects the folder the user came from after going up', () => {
    const up = run(opened(work), { type: 'go', place: home })
    const pane = run(up, loaded(up, [folder(20, 'Other'), folder(21, 'Work')]))
    expect([[...pane.selected], pane.focus]).toEqual([[21], 21])
  })

  it('ignores results from an earlier folder', () => {
    const before = opened(home)
    const old = loaded(before)
    const pane = run(before, { type: 'go', place: work }, old)
    expect([pane.place.id, pane.entries]).toEqual([3, null])
    const failed: PaneAction = { type: 'failed', place: 2, request: 0, error: { code: 'notFound' } }
    expect(run(pane, failed).error).toBeNull()
  })

  it('finishes the current read, then reads once more if something changed', () => {
    const first = opened()
    let pane = run(first, { type: 'refresh' }, { type: 'refresh' }, { type: 'refresh' })
    expect(pane.request).toBe(first.request)
    pane = run(pane, loaded(pane))
    expect([pane.entries?.length, pane.request]).toEqual([2, first.request + 1])
    pane = run(pane, loaded(pane))
    expect(pane.request).toBe(pane.finished)
  })

  it('keeps the selection after a refresh, but never guesses', () => {
    let pane = opened()
    pane = run(pane, loaded(pane, [entry(10, 'a'), entry(11, 'b'), entry(12, 'same')]))
    pane = run(
      pane,
      { type: 'select', selected: new Set([11, 12]), focus: 11, anchor: 12 },
      { type: 'refresh' },
    )
    pane = run(pane, loaded(pane, [entry(30, 'b'), entry(31, 'same'), entry(32, 'same')]))
    expect([[...pane.selected], pane.focus, pane.anchor]).toEqual([[30], 30, null])
  })

  it('selects a new item only if the user chose nothing since', () => {
    const first = opened()
    const start = run(first, loaded(first))
    const created: PaneAction = { type: 'created', place: 2, name: 'new', choices: start.choices }
    const selectedAfter = (...actions: PaneAction[]) => {
      const pane = run(start, ...actions)
      return [...run(pane, loaded(pane, [entry(20, 'a'), entry(21, 'b'), entry(22, 'new')])).selected]
    }
    const select = (...ids: number[]): PaneAction => {
      const at = ids[0] ?? null
      return { type: 'select', selected: new Set(ids), focus: at, anchor: at }
    }
    expect(selectedAfter(created)).toEqual([22])
    expect(selectedAfter(select(), created)).toEqual([22])
    expect(selectedAfter(select(11), created)).toEqual([21])
    // The user is faster than the disk: the new item isn't listed yet.
    expect(selectedAfter(created, select(11))).toEqual([21])
    // They cleared the selection.
    expect(selectedAfter(select(11), select(), created)).toEqual([])
    expect(selectedAfter({ type: 'keep' }, created)).toEqual([])
    // They renamed something, even if they've already finished.
    expect(selectedAfter({ type: 'rename', id: 11 }, { type: 'rename', id: null }, created)).toEqual([])
    // A name was already being typed when the job started.
    const typing = run(start, { type: 'rename', id: 11 })
    const after = run(typing, { ...created, choices: typing.choices })
    const listed = run(after, loaded(after, [entry(20, 'a'), entry(21, 'b'), entry(22, 'new')]))
    expect([listed.renaming, listed.selected.size]).toEqual([21, 0])
    // They went away and came back.
    expect(selectedAfter({ type: 'go', place: work }, { type: 'back' }, created)).toEqual([])
  })

  it('can recover after its folder becomes unavailable', () => {
    let pane = opened()
    pane = run(pane, { type: 'failed', place: 2, request: 0, error: { code: 'diskOff', detail: 'USB' } })
    expect([pane.error?.code, pane.place.id]).toEqual(['diskOff', 2])
    pane = run(pane, { type: 'refresh' })
    pane = run(pane, loaded(pane))
    expect([pane.error, pane.entries?.length]).toEqual([null, 2])
  })

  it('keeps the list as it is until the details for a new sorting are read', () => {
    const [name, kind] = [
      { key: 'name', descending: false },
      { key: 'kind', descending: false },
    ] as const
    const first = run(opened(), { type: 'loaded', place: home.id, request: 0, entries: [entry(1, 'a')] })
    const waiting = run(first, { type: 'sort', sort: kind })
    expect([waiting.sort, waiting.shown, waiting.request]).toEqual([kind, name, first.request + 1])
    // A read from before the change doesn't have the details.
    const late: PaneAction = { type: 'loaded', place: home.id, request: first.request, entries: [] }
    expect(run(waiting, late)).toBe(waiting)
    const reversed = run(waiting, { type: 'sort', sort: { ...kind, descending: true } })
    expect([reversed.shown, reversed.request]).toEqual([name, waiting.request])
    const { request } = reversed
    const done = run(reversed, { type: 'loaded', place: home.id, request, entries: [entry(2, 'a')] })
    expect(done.shown).toEqual({ key: 'kind', descending: true })
    // The list already has names, so this doesn't wait.
    expect(run(done, { type: 'sort', sort: name }).shown).toEqual(name)
  })

  it('reads the folder again only for details it does not have', () => {
    const name = { key: 'name', descending: false } as const
    const first = run(opened(), { type: 'loaded', place: home.id, request: 0, entries: [entry(1, 'a')] })
    const bySize = run(first, { type: 'sort', sort: { ...name, group: 'size' } })
    expect([bySize.shown.group, bySize.request]).toEqual(['size', first.request])
    const byTags = run(bySize, { type: 'sort', sort: { ...name, group: 'tags' } })
    expect([byTags.shown.group, byTags.request]).toEqual(['size', first.request + 1])
    const { request } = byTags
    const done = run(byTags, { type: 'loaded', place: home.id, request, entries: [entry(2, 'a')] })
    const none = run(done, { type: 'sort', sort: name })
    expect([done.shown.group, none.shown, none.request]).toEqual(['tags', name, done.request])
    // The list forgot the details, so this must read them again.
    expect(run(none, { type: 'sort', sort: { ...name, group: 'tags' } }).request).toBe(request + 1)
  })

  it('keeps the sort order when moving to another folder', () => {
    const sort = { key: 'size', descending: true } as const
    expect(run(opened(), { type: 'sort', sort }, { type: 'go', place: work }).sort).toEqual(sort)
  })

  it('keeps the thumbnail size, within limits', () => {
    const size = (size: number) => run(opened(), { type: 'resize', size }, { type: 'go', place: work }).size
    expect([opened().size, size(160), size(48), size(240)]).toEqual([112, 160, 64, 224])
  })

  it('keeps the thumbnails when moving to another folder', () => {
    expect(opened().thumbnails).toBe(false)
    const view = { type: 'view', thumbnails: true } as const
    expect(run(opened(), view, { type: 'go', place: work }).thumbnails).toBe(true)
  })
})

describe('typing a name', () => {
  const rows = ['Archive', 'aardvark.txt', 'apple.txt', 'Šárka.md', 'S\u030Cla.md', '100 % sure.txt'].map(
    (name) => ({ name }),
  )
  const find = (text: string, at = -1) => findTyped(rows, text, at)

  it('finds the first name that starts with it, without capitals and accents', () => {
    expect([find('a'), find('ap'), find('sa'), find('sl'), find('100 '), find('pple'), find('')]).toEqual([
      0, 2, 3, 4, 5, -1, -1,
    ])
  })

  it('goes through the names that start with a repeated letter', () => {
    // “aa” is the start of a name, but “aaa” isn't.
    expect([find('aa', 0), find('aaa', 1), find('aaaa', 2), find('ss', 3)]).toEqual([1, 2, 0, 4])
  })

  it('starts again after a pause, and never with a space', () => {
    const one = type(NOTHING, 'Š', 5000)
    expect([
      one.text,
      type(one, ' ', 5900).text,
      type(one, 'x', 6000).text,
      type(one, ' ', 6000).text,
    ]).toEqual(['s', 's ', 'x', ''])
  })
})
