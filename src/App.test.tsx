import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import * as api from './api'
import { keepBrowserMenuInTextFields } from './contextMenu'
import { entry, folder, place } from './testing'

vi.mock('./api', async (original) => ({
  ...(await original<typeof api>()),
  listFolder: vi.fn(),
  openEntry: vi.fn(),
  goToPath: vi.fn(),
  listVolumes: vi.fn(),
  createFolder: vi.fn(),
  renameEntry: vi.fn(),
  trashEntries: vi.fn(),
  copyEntries: vi.fn(),
  duplicateEntries: vi.fn(),
  compressEntries: vi.fn(),
  extractEntry: vi.fn(),
  copyToClipboard: vi.fn(),
  copyPath: vi.fn(),
  pasteEntries: vi.fn(),
  answerCopy: vi.fn(),
  cancelCopy: vi.fn(),
  clearUnfinished: vi.fn(),
  openPair: vi.fn(),
  savePair: vi.fn(),
  renamePair: vi.fn(),
  stylePair: vi.fn(),
  deletePair: vi.fn(),
  movePair: vi.fn(),
  foldSidebar: vi.fn(),
  watchPrefs: vi.fn(),
  saveSession: vi.fn(),
  accessStatus: vi.fn(),
  openAccessSettings: vi.fn(),
  watchFolder: vi.fn(),
  listPlaces: vi.fn(),
  watchDisks: vi.fn(),
  pinFolder: vi.fn(),
  unpinFolder: vi.fn(),
  ejectDisk: vi.fn(),
  showMenu: vi.fn(),
  showEntries: vi.fn(),
  showPlace: vi.fn(),
  replacePair: vi.fn(),
  openWith: vi.fn(),
  shareEntries: vi.fn(),
  entryInfo: vi.fn(),
  placeInfo: vi.fn(),
}))
const mock = vi.mocked(api)

const home = place([1, 'Macintosh HD'], [2, 'me'])
const work = place([1, 'Macintosh HD'], [2, 'me'], [3, 'Work'])
const photos = place([1, 'Macintosh HD'], [4, 'Photos'])
const missing = place([1, 'Macintosh HD'], [8, 'Volumes'], [9, 'USB'])
const sort: api.Sort = { key: 'name', descending: false }
const oneTab = (place: api.Place): api.PaneStart => ({ activeTab: 0, tabs: [{ place, sort }] })

const start = (more: Partial<api.Start> = {}): api.Start => ({
  pairs: [
    { id: 'p1', name: 'Daily' },
    { id: 'p2', name: 'Backup' },
  ],
  prefs: { theme: 'system', language: 'en', showHidden: false, sidebarFolded: false },
  activePane: 0,
  split: 50,
  panes: [oneTab(home), oneTab(photos)],
  notices: [],
  accessIntro: null,
  unfinished: [],
  originals: [],
  ...more,
})

const folders: Record<number, api.Entry[]> = {
  1: [folder(100, 'me')],
  2: [folder(20, 'Work'), entry(21, 'notes.txt'), entry(22, '.secret', { hidden: true })],
  3: [entry(30, 'plan.pdf', { size: 2_000_000 })],
  4: [entry(40, 'hill.jpg'), entry(41, 'lake.jpg')],
}

const pane = (name: string) => within(screen.getByRole('region', { name }))
const left = () => pane('Left pane')
const right = () => pane('Right pane')
/** The title bar's buttons, for the active pane. */
const tools = () => within(screen.getByRole('toolbar'))
const list = (side: ReturnType<typeof pane>) => side.getByRole('listbox')
const activate = (side: ReturnType<typeof pane>) => act(() => list(side).focus())
const row = (side: ReturnType<typeof pane>, name: RegExp) => side.findByRole('option', { name })
const selected = (side: ReturnType<typeof pane>) =>
  side.queryAllByRole('option', { selected: true }).map((o) => o.getAttribute('aria-label')?.split(',')[0])

async function open(more?: Partial<api.Start>) {
  render(<App start={start(more)} />)
  await row(left(), /notes\.txt/)
  await row(right(), /hill\.jpg/)
}

beforeEach(() => {
  // jsdom can't measure text.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  mock.listFolder.mockImplementation(async (_slot, id) => {
    const found = folders[id]
    if (!found) throw { code: 'diskOff', detail: 'USB' }
    return found
  })
  mock.watchFolder.mockResolvedValue(undefined)
  mock.listPlaces.mockResolvedValue({ favorites: [], locations: [] })
  mock.watchDisks.mockResolvedValue(undefined)
  mock.saveSession.mockResolvedValue(undefined)
  mock.foldSidebar.mockResolvedValue(undefined)
  mock.watchPrefs.mockResolvedValue(undefined)
  mock.accessStatus.mockResolvedValue('off')
  mock.openAccessSettings.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  delete document.documentElement.dataset.theme
  document.documentElement.lang = 'en'
  vi.unstubAllGlobals()
})

describe('two panes', () => {
  it('marks files that are only in the cloud', async () => {
    mock.listFolder.mockResolvedValue([entry(21, 'notes.txt'), entry(40, 'hill.jpg', { away: true })])
    await open()
    const away = await row(left(), /^hill\.jpg, file, only in the cloud,/)
    expect(within(away).getByTitle(/doesn’t download it/)).toBeTruthy()
    expect((await row(left(), /^notes\.txt, file, 100/)).querySelector('.away')).toBeNull()
  })

  it('keeps navigation and selection separate', async () => {
    mock.openEntry.mockResolvedValue({ type: 'folder', place: work })
    await open()
    fireEvent.click(await row(right(), /lake/))
    fireEvent.doubleClick(await row(left(), /^Work/))
    await row(left(), /plan\.pdf/)
    expect(mock.openEntry).toHaveBeenCalledWith(20)
    expect(selected(right())).toEqual(['lake.jpg'])
    expect(right().getByRole('button', { name: 'Photos' }).getAttribute('aria-current')).toBe('location')

    fireEvent.click(tools().getByRole('button', { name: 'Back' }))
    await row(left(), /notes\.txt/)
    expect(selected(right())).toEqual(['lake.jpg'])
  })

  it('switches panes with the keyboard and shows which one is active', async () => {
    await open()
    list(left()).focus()
    fireEvent.keyDown(list(left()), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(list(right()))
    expect(screen.getByRole('region', { name: 'Right pane' }).className).toContain('active')
    fireEvent.keyDown(list(right()), { key: 'ArrowDown' })
    fireEvent.keyDown(list(right()), { key: 'ArrowDown', shiftKey: true })
    expect(selected(right())).toEqual(['hill.jpg', 'lake.jpg'])
    expect(selected(left())).toEqual([])
    fireEvent.keyDown(list(right()), { key: 'Escape' })
    fireEvent.keyDown(list(right()), { key: 'A', metaKey: true })
    expect(selected(right())).toEqual(['hill.jpg', 'lake.jpg'])
    fireEvent.keyDown(list(right()), { key: 'End' })
    const active = list(right()).getAttribute('aria-activedescendant')
    expect(document.getElementById(active ?? '')?.getAttribute('aria-label')).toContain('lake.jpg')
  })

  it('resizes panes with the keyboard, but only within limits', async () => {
    await open({ split: 74 })
    const divider = screen.getByRole('separator', { name: 'Pane width' })
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    expect(divider.getAttribute('aria-valuenow')).toBe('75')
    fireEvent.doubleClick(divider)
    expect(divider.getAttribute('aria-valuenow')).toBe('50')
  })
})

describe('thumbnails', () => {
  const button = (name: string) => tools().getByRole('button', { name })
  const pressed = () =>
    ['Thumbnails', 'List'].filter((n) => button(n).getAttribute('aria-pressed') === 'true')
  const header = (side: ReturnType<typeof pane>) =>
    side.getByRole('button', { name: /^Sort by Name/, hidden: true }).closest<HTMLElement>('.columns')
  const key = (side: ReturnType<typeof pane>, key: string, more = {}) =>
    fireEvent.keyDown(list(side), { key, ...more })
  // Without a real window, a pane is 600 px wide, which is enough for four thumbnails in a row.
  const nine = Array.from({ length: 9 }, (_, i) => entry(50 + i, `${i + 1}.jpg`, { size: (i + 1) * 1000 }))

  it('are selected by typing a name, like the list', async () => {
    const names = ['Fotky', 'finance.txt', 'Finicky.app', 'foto 1.jpg', 'Čaj.md']
    const items = names.map((name, i) => entry(50 + i, name, i ? {} : { kind: 'folder', size: null }))
    mock.listFolder.mockResolvedValue(items)
    render(<App start={start()} />)
    await row(left(), /Fotky/)
    activate(left())
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000)
    const type = (text: string) => [...text].map((letter) => key(left(), letter))
    try {
      type('FINI')
      expect(selected(left())).toEqual(['Finicky.app'])
      // Another key starts a new name, and so does a pause.
      key(left(), 'Home')
      type('c')
      expect(selected(left())).toEqual(['Čaj.md'])
      clock.mockReturnValue(102_000)
      type('foto 1')
      expect(selected(left())).toEqual(['foto 1.jpg'])
      // Nothing has this name.
      type('x')
      expect(selected(left())).toEqual(['foto 1.jpg'])
      // Shortcuts, and a letter that is held, aren't typing.
      clock.mockReturnValue(104_000)
      key(left(), 'f', { ctrlKey: true })
      key(left(), 'c', { repeat: true })
      expect(selected(left())).toEqual(['foto 1.jpg'])
      fireEvent.click(button('Thumbnails'))
      activate(left())
      type('fin')
      expect(selected(left())).toEqual(['finance.txt'])
    } finally {
      clock.mockRestore()
    }
  })

  it('are for one pane, with a button or ⌘1 and ⌘2', async () => {
    await open()
    activate(left())
    expect([pressed(), header(left())?.hidden]).toEqual([['List'], false])
    fireEvent.click(button('Thumbnails'))
    expect([pressed(), header(left())?.hidden, header(right())?.hidden]).toEqual([
      ['Thumbnails'],
      true,
      false,
    ])
    expect(document.activeElement).toBe(list(left()))
    // Czech keyboards have other characters on the number keys.
    key(left(), 'ě', { code: 'Digit2', metaKey: true })
    expect(pressed()).toEqual(['List'])
    key(left(), '+', { code: 'Digit1', metaKey: true })
    expect(pressed()).toEqual(['Thumbnails'])
    activate(right())
    expect(pressed()).toEqual(['List'])
  })

  it('change size with the slider or ⌘+ and ⌘−', async () => {
    await open()
    activate(left())
    expect(left().queryByRole('slider')).toBeNull()
    // The list has nothing to resize.
    key(left(), '+', { code: 'Equal', metaKey: true })
    fireEvent.click(button('Thumbnails'))
    expect(right().queryByRole('slider')).toBeNull()
    const slider = left().getByRole<HTMLInputElement>('slider', { name: 'Thumbnail size' })
    const size = () => slider.valueAsNumber
    expect(size()).toBe(112)
    key(left(), '=', { code: 'Equal', metaKey: true })
    key(left(), '=', { code: 'Equal', metaKey: true, repeat: true })
    expect(size()).toBe(144)
    key(left(), '-', { code: 'Minus', metaKey: true })
    expect(size()).toBe(128)
    // Czech keyboards: these keys have an accent and an equals sign.
    key(left(), '´', { code: 'Equal', metaKey: true })
    key(left(), '=', { code: 'Minus', metaKey: true })
    expect(size()).toBe(160)
    fireEvent.change(slider, { target: { value: '224' } })
    key(left(), '+', { code: 'NumpadAdd', metaKey: true })
    expect(size()).toBe(224)
    fireEvent.pointerUp(slider)
    expect(document.activeElement).toBe(list(left()))
    await waitFor(() =>
      expect(mock.saveSession.mock.lastCall?.[0].panes[0].tabs).toEqual([
        { place: home.id, sort, thumbnails: true, size: 224 },
      ]),
    )
  })

  it('are remembered for each tab', async () => {
    const tabs = [
      { place: home, sort, thumbnails: true },
      { place: work, sort },
    ]
    await open({ panes: [{ activeTab: 0, tabs }, oneTab(photos)] })
    activate(left())
    expect(pressed()).toEqual(['Thumbnails'])
    fireEvent.click(left().getByRole('tab', { name: 'Work' }))
    expect(pressed()).toEqual(['List'])
    await waitFor(() =>
      expect(mock.saveSession).toHaveBeenLastCalledWith(
        expect.objectContaining({
          panes: [
            {
              activeTab: 1,
              tabs: [
                { place: home.id, sort, thumbnails: true },
                { place: work.id, sort },
              ],
            },
            { activeTab: 0, tabs: [{ place: photos.id, sort }] },
          ],
        }),
      ),
    )
  })

  it('move with the arrow keys, and go to the other pane only from its side', async () => {
    mock.listFolder.mockResolvedValue(nine)
    render(<App start={start({ panes: [oneTab(home), oneTab(photos)] })} />)
    await row(left(), /^9\.jpg/)
    activate(left())
    fireEvent.click(button('Thumbnails'))
    key(left(), 'ArrowRight')
    expect(selected(left())).toEqual(['1.jpg'])
    key(left(), 'ArrowDown')
    key(left(), 'ArrowRight')
    expect(selected(left())).toEqual(['6.jpg'])
    key(left(), 'ArrowDown')
    key(left(), 'ArrowUp')
    expect(selected(left())).toEqual(['5.jpg'])
    // The left side has no pane next to it, so this goes to the row above.
    key(left(), 'ArrowLeft')
    expect(selected(left())).toEqual(['4.jpg'])
    key(left(), 'ArrowRight', { shiftKey: true })
    expect(selected(left())).toEqual(['4.jpg', '5.jpg'])
    key(left(), 'ArrowUp')
    key(left(), 'End')
    key(left(), 'ArrowUp')
    key(left(), 'ArrowUp')
    for (const _ of [1, 2, 3, 4]) key(left(), 'ArrowRight', { repeat: _ > 1 })
    expect(selected(left())).toEqual(['4.jpg'])
    expect(document.activeElement).toBe(list(left()))
    key(left(), 'ArrowRight')
    expect(document.activeElement).toBe(list(right()))
    expect(selected(left())).toEqual(['4.jpg'])
  })

  it('do not move in the other pane while the key is still held', async () => {
    await open({ panes: [oneTab(home), { activeTab: 0, tabs: [{ place: photos, sort, thumbnails: true }] }] })
    activate(right())
    key(right(), 'ArrowRight')
    activate(left())
    key(left(), 'ArrowRight')
    key(right(), 'ArrowRight', { repeat: true })
    expect(selected(right())).toEqual(['hill.jpg'])
    key(right(), 'ArrowRight')
    expect(selected(right())).toEqual(['lake.jpg'])
  })

  it('show the value they are sorted by, and the name can be changed', async () => {
    mock.renameEntry.mockResolvedValue(undefined)
    const bySize = { place: photos, sort: { key: 'size', descending: true } as const, thumbnails: true }
    await open({ panes: [oneTab(home), { activeTab: 0, tabs: [bySize] }] })
    const hill = await row(right(), /^hill/)
    expect(hill.textContent).toContain('100')
    fireEvent.click(hill)
    key(right(), 'Enter')
    const name = right().getByRole('textbox', { name: /name/i })
    fireEvent.change(name, { target: { value: 'peak.jpg' } })
    fireEvent.keyDown(name, { key: 'Enter' })
    await waitFor(() => expect(mock.renameEntry).toHaveBeenCalledWith(40, 'peak.jpg'))
  })
})

describe('browsing', () => {
  it('hides or shows hidden items, as saved', async () => {
    await open()
    expect(left().queryByRole('option', { name: /\.secret/ })).toBeNull()
    cleanup()
    await open({ prefs: { theme: 'system', language: 'en', showHidden: true, sidebarFolded: false } })
    await row(left(), /\.secret/)
  })

  it('sorts items', async () => {
    await open()
    const names = () =>
      right()
        .getAllByRole('option')
        .map((o) => o.getAttribute('aria-label')?.split(',')[0])
    fireEvent.click(right().getByRole('button', { name: /^Sort by Name/ }))
    expect(names()).toEqual(['lake.jpg', 'hill.jpg'])
    expect(right().getByRole('button', { name: 'Sort by Name, descending' })).toBeTruthy()
  })

  it('uses the title bar buttons for the active pane', async () => {
    mock.createFolder.mockResolvedValue(undefined)
    mock.openEntry.mockResolvedValue({ type: 'folder', place: work })
    await open()
    const button = (name: string) => tools().getByRole<HTMLButtonElement>('button', { name })
    fireEvent.doubleClick(await row(left(), /^Work/))
    await row(left(), /plan\.pdf/)
    activate(left())
    expect(screen.getByRole('toolbar').getAttribute('aria-label')).toBe('Left pane')
    expect(button('Back').disabled).toBe(false)

    activate(right())
    expect(screen.getByRole('toolbar').getAttribute('aria-label')).toBe('Right pane')
    expect(screen.getAllByRole('button', { name: 'Back' })).toHaveLength(1)
    expect(button('Back').disabled).toBe(true)
    button('Refresh').focus()
    fireEvent.click(button('Refresh'))
    // The keyboard continues in the same pane.
    expect(document.activeElement).toBe(list(right()))
    expect(mock.listFolder.mock.lastCall?.slice(0, 2)).toEqual([1, photos.id])

    fireEvent.click(button('New folder'))
    fireEvent.change(tools().getByRole('textbox'), { target: { value: 'Play' } })
    fireEvent.click(button('Create'))
    await waitFor(() => expect(mock.createFolder).toHaveBeenCalledWith(photos.id, 'Play'))
    await waitFor(() => expect(tools().queryByRole('textbox')).toBeNull())

    // The panel closes for good when the other pane becomes active.
    fireEvent.click(button('New folder'))
    activate(left())
    expect(tools().queryByRole('textbox')).toBeNull()
    activate(right())
    expect(tools().queryByRole('textbox')).toBeNull()

    activate(left())
    const focus = vi.spyOn(list(left()), 'focus')
    // Only the keyboard needs the outline around the list.
    fireEvent.click(button('Refresh'), { detail: 1 })
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false })
    fireEvent.click(button('Refresh'))
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
    fireEvent.click(button('Back'))
    await row(left(), /notes\.txt/)
    expect(document.activeElement).toBe(list(left()))
  })

  it('shows as many folders in the path as fit', async () => {
    const deep = place([1, 'Macintosh HD'], [2, 'me'], [5, 'Projects'], [6, 'Website'], [3, 'Work'])
    let space = 1000
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => space)
    // Each name and separator is 50 wide, so a step is 100.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 50 } as DOMRect)
    const path = async (width: number) => {
      cleanup()
      space = width
      render(<App start={start({ panes: [oneTab(deep), oneTab(photos)] })} />)
      await row(left(), /plan\.pdf/)
      return document.querySelector('.crumbs')?.textContent
    }
    expect(await path(451)).toBe('Macintosh HD ▾›me›Projects›Website›Work')
    expect(await path(450)).toBe('Macintosh HD ▾› …›Projects›Website›Work')
    expect(await path(380)).toBe('Macintosh HD ▾› …›Website›Work')
    // The disk and the current folder always stay.
    expect(await path(60)).toBe('Macintosh HD ▾› …›Work')
  })

  it('sorts from the menu and shows the field in the last column', async () => {
    await open()
    activate(right())
    const choose = async (text: string, open: () => void) => {
      mock.showMenu.mockImplementationOnce(async (groups) => groups.flat().findIndex((i) => i.text === text))
      const before = mock.showMenu.mock.calls.length
      open()
      await waitFor(() => expect(mock.showMenu.mock.calls.length).toBe(before + 1))
      return mock.showMenu.mock.lastCall?.[0] ?? []
    }
    const button = () => tools().getByRole('button', { name: 'Sort and group' })
    const work = { name: 'Work', color: 4 }
    mock.listFolder.mockResolvedValueOnce([
      entry(70, 'plain.txt'),
      entry(71, 'plan.txt', { detail: [work, { name: 'Home', color: 0 }] }),
    ])
    const [fields, orders] = await choose('Tags', () => fireEvent.click(button()))
    expect(fields?.map((i) => i.text)).toEqual([
      'Sort by',
      'Name',
      'Size',
      'Kind',
      'Modified',
      'Last opened',
      'Created',
      'Added',
      'Tags',
    ])
    expect(fields?.[0]?.heading).toBe(true)
    expect([...(fields ?? []), ...(orders ?? [])].filter((i) => i.checked).map((i) => i.text)).toEqual([
      'Name',
      'A to Z',
    ])
    await row(right(), /^plan\.txt, file, 100 B, Work, Home$/)
    expect(mock.listFolder.mock.lastCall).toEqual([1, 4, { key: 'tags', descending: false }])
    const names = () =>
      right()
        .getAllByRole('option')
        .map((o) => o.getAttribute('aria-label')?.split(',')[0])
    expect(names()).toEqual(['plan.txt', 'plain.txt'])
    expect(right().queryByRole('button', { name: /^Sort by Modified/ })).toBeNull()
    expect(button().title).toBe('Sort and group: Tags, A to Z')

    // The column headers open the same menu.
    const header = right().getByRole('button', { name: 'Sort by Tags, ascending' })
    const again = await choose('Size', () => fireEvent.contextMenu(header))
    expect(again[1]?.map((i) => i.text)).toEqual(['A to Z', 'Z to A'])
    await waitFor(() => expect(button().title).toBe('Sort and group: Size, Largest first'))
    expect(right().getByRole('button', { name: 'Sort by Modified' })).toBeTruthy()
    await choose('Smallest first', () => fireEvent.click(button()))
    await waitFor(() => expect(right().getByRole('button', { name: 'Sort by Size, ascending' })).toBeTruthy())
  })

  it('groups from the menu and moves over the headings', async () => {
    await open()
    activate(right())
    const choose = async (text: string) => {
      mock.showMenu.mockImplementationOnce(async (groups) =>
        groups
          .flat()
          .flatMap((i) => [i.text, ...i.submenu.map((s) => s.text)])
          .lastIndexOf(text),
      )
      const before = mock.showMenu.mock.calls.length
      fireEvent.click(tools().getByRole('button', { name: 'Sort and group' }))
      await waitFor(() => expect(mock.showMenu.mock.calls.length).toBe(before + 1))
      return mock.showMenu.mock.lastCall?.[0].at(-1)?.[0]
    }
    mock.listFolder.mockResolvedValue([
      entry(70, 'a.zip', { group: 'archive' }),
      entry(71, 'b.jpg', { group: 'image' }),
      entry(72, 'c.jpg', { group: 'image' }),
      entry(73, 'd'),
      folder(74, 'e'),
    ])
    const item = await choose('Kind')
    expect(item?.text).toBe('Group by')
    expect(item?.submenu.map((s) => s.text)).toEqual([
      'None',
      'Size',
      'Kind',
      'Modified',
      'Last opened',
      'Created',
      'Added',
      'Tags',
    ])
    expect(item?.submenu.filter((s) => s.checked).map((s) => s.text)).toEqual(['None'])
    await right().findByRole('group', { name: 'Images, 2 items' })
    expect(mock.listFolder.mock.lastCall).toEqual([1, 4, { key: 'name', descending: false, group: 'kind' }])
    const groups = () =>
      within(list(right()))
        .getAllByRole('group')
        .map((g) => g.getAttribute('aria-label'))
    expect(groups()).toEqual(['Folders, 1 item', 'Archives, 1 item', 'Images, 2 items', 'Other, 1 item'])
    const button = tools().getByRole('button', { name: 'Sort and group' })
    expect(button.title).toBe('Sort and group: Name, A to Z, grouped by kind')
    expect(button.className).toContain('on')

    // Headings take a line each, but the arrow keys skip them.
    const option = (name: string) => right().getByRole('option', { name: new RegExp(`^${name}`) })
    expect(['e', 'a.zip', 'b.jpg', 'c.jpg', 'd,'].map((name) => option(name).style.top)).toEqual([
      '30px',
      '90px',
      '150px',
      '180px',
      '240px',
    ])
    fireEvent.click(option('e'))
    for (const name of ['a.zip', 'b.jpg', 'c.jpg']) {
      fireEvent.keyDown(list(right()), { key: 'ArrowDown' })
      expect(option(name).getAttribute('aria-selected')).toBe('true')
    }
    fireEvent.click(option('a.zip'))
    fireEvent.click(option('c.jpg'), { shiftKey: true })
    expect(right().getAllByRole('option', { selected: true })).toHaveLength(3)

    // Sorting by a column keeps the groups.
    fireEvent.click(right().getByRole('button', { name: /^Sort by Name/ }))
    expect(
      right()
        .getAllByRole('option')
        .map((o) => o.getAttribute('aria-label')?.split(',')[0]),
    ).toEqual(['e', 'a.zip', 'c.jpg', 'b.jpg', 'd'])
    expect((await choose('None'))?.text).toBe('Group by: Kind')
    await waitFor(() => expect(within(list(right())).queryAllByRole('group')).toHaveLength(0))
    expect(option('d,').style.top).toBe('30px')
  })

  it('moves items to another date group after midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 23, 50) })
    try {
      const entries = [entry(21, 'notes.txt'), entry(40, 'hill.jpg', { modified: Date.now() })]
      mock.listFolder.mockResolvedValue(entries)
      const grouped = { place: photos, sort: { ...sort, group: 'modified' as const } }
      await open({ panes: [oneTab(home), { activeTab: 0, tabs: [grouped] }] })
      expect(right().getByRole('group', { name: 'Today, 1 item' })).toBeTruthy()
      vi.setSystemTime(new Date(2026, 11, 29, 0, 10))
      fireEvent.click(right().getByRole('option', { name: /^hill/ }))
      expect(right().getByRole('group', { name: 'Yesterday, 1 item' })).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('explains a disconnected disk and can try again', async () => {
    await open()
    mock.openPair.mockResolvedValue([home, missing])
    fireEvent.click(screen.getByRole('button', { name: 'Backup' }))
    const alert = await right().findByRole('alert')
    expect(alert.textContent).toContain('“USB” isn’t connected')
    expect(alert.textContent).toContain('Your saved pairs haven’t changed')
    expect(screen.getByRole('button', { name: 'Backup' })).toBeTruthy()

    mock.listFolder.mockResolvedValue([entry(90, 'back.txt')])
    fireEvent.click(right().getByRole('button', { name: 'Try again' }))
    await row(right(), /back\.txt/)
    expect(right().queryByRole('alert')).toBeNull()
  })

  it('checks typed paths and keeps the text after an error', async () => {
    await open()
    fireEvent.click(left().getByRole('button', { name: 'Go to path' }))
    const input = left().getByRole<HTMLInputElement>('textbox', { name: 'Full folder path' })
    expect(input.value).toBe('/me')
    mock.goToPath.mockRejectedValueOnce({ code: 'notFolder' })
    fireEvent.change(input, { target: { value: '/me/notes.txt' } })
    fireEvent.submit(input)
    expect((await left().findByRole('alert')).textContent).toContain('leads to a file')
    expect(input.value).toBe('/me/notes.txt')

    mock.goToPath.mockResolvedValueOnce(work)
    fireEvent.submit(input)
    await row(left(), /plan\.pdf/)
    expect(left().queryByRole('textbox')).toBeNull()
  })

  it('shows file-opening errors and refreshes changed items', async () => {
    await open()
    mock.openEntry.mockRejectedValueOnce({ code: 'openFailed' })
    fireEvent.doubleClick(await row(left(), /notes/))
    await screen.findByText(/couldn’t open this file/)
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))
    expect(screen.queryByText(/couldn’t open this file/)).toBeNull()

    const before = mock.listFolder.mock.calls.filter(([slot]) => slot === 0).length
    mock.openEntry.mockRejectedValueOnce({ code: 'changed' })
    fireEvent.doubleClick(await row(left(), /notes/))
    await waitFor(() => {
      expect(mock.listFolder.mock.calls.filter(([slot]) => slot === 0).length).toBeGreaterThan(before)
    })
  })

  it('updates when the folder changes and keeps the selection', async () => {
    await open()
    fireEvent.click(await row(left(), /notes/))
    const changed = mock.watchFolder.mock.calls.find(([slot]) => slot === 0)?.[2]
    mock.listFolder.mockResolvedValueOnce([entry(50, 'new.txt'), entry(51, 'notes.txt')])
    act(() => changed?.())
    await row(left(), /new\.txt/)
    expect(selected(left())).toEqual(['notes.txt'])
  })

  it('updates by itself when a disk disconnects and connects again', async () => {
    const watches = () => mock.watchFolder.mock.calls.filter(([slot]) => slot === 0)
    await open()
    await row(left(), /notes/)
    expect(watches()).toHaveLength(1)

    mock.listFolder.mockRejectedValueOnce({ code: 'diskOff', detail: 'USB' })
    act(() => watches()[0]?.[2]())
    await left().findByText(/“USB” isn’t connected/)
    await waitFor(() => expect(watches()).toHaveLength(2))

    act(() => watches()[1]?.[2]())
    await row(left(), /notes/)
    // The folder itself needs a new watch, because the old one ended with the disk.
    await waitFor(() => expect(watches()).toHaveLength(3))
  })

  it('goes to a parent folder and lists disks', async () => {
    await open()
    fireEvent.click(tools().getByRole('button', { name: 'Parent folder' }))
    await row(left(), /^me/)
    expect(selected(left())).toEqual(['me'])
    expect(tools().getByRole<HTMLButtonElement>('button', { name: 'Parent folder' }).disabled).toBe(true)

    mock.listVolumes.mockResolvedValue([place([1, 'Macintosh HD']), photos])
    const disk = left().getByRole('button', { name: /Choose a disk/ })
    fireEvent.click(disk)
    fireEvent.click(disk)
    expect(mock.listVolumes).toHaveBeenCalledTimes(1)
    const disks = within(await screen.findByRole('dialog', { name: 'Choose a disk' }))
    fireEvent.click(disks.getByRole('button', { name: 'Photos' }))
    await row(left(), /hill\.jpg/)
  })
})

describe('changing files', () => {
  const editor = () => left().queryByRole<HTMLInputElement>('textbox', { name: /New name for/ })
  const startRename = async (name: RegExp) => {
    await open()
    fireEvent.click(await row(left(), name))
    fireEvent.keyDown(list(left()), { key: 'Enter' })
    const input = editor()
    if (!input) throw new Error('the name can’t be edited')
    return input
  }

  it('renames an item in its row and keeps it selected', async () => {
    mock.renameEntry.mockResolvedValue(undefined)
    const input = await startRename(/notes/)
    expect(document.activeElement).toBe(input)
    // The extension isn't selected.
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5])
    mock.listFolder.mockResolvedValueOnce([entry(50, 'aaa.txt'), entry(51, 'ideas.txt')])
    fireEvent.change(input, { target: { value: 'ideas.txt' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await row(left(), /aaa/)
    expect(mock.renameEntry).toHaveBeenCalledExactlyOnceWith(21, 'ideas.txt')
    expect(selected(left())).toEqual(['ideas.txt'])
    expect(editor()).toBeNull()
    expect(document.activeElement).toBe(list(left()))
  })

  it('keeps the typed name after a problem, and Escape cancels', async () => {
    mock.renameEntry.mockRejectedValueOnce({ code: 'nameTaken' }).mockResolvedValueOnce(undefined)
    const input = await startRename(/notes/)
    fireEvent.change(input, { target: { value: 'Work' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((await screen.findByRole('alert')).textContent).toContain('already has an item')
    expect(editor()?.value).toBe('Work')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(editor()).toBeNull()
    expect(mock.renameEntry).toHaveBeenCalledTimes(1)
    expect(selected(left())).toEqual(['notes.txt'])

    // The next rename removes the old error.
    fireEvent.keyDown(list(left()), { key: 'Enter' })
    const again = editor()
    if (!again) throw new Error('the name can’t be edited')
    fireEvent.change(again, { target: { value: 'ideas.txt' } })
    fireEvent.keyDown(again, { key: 'Enter' })
    await waitFor(() => expect(screen.queryByText(/already has an item/)).toBeNull())
  })

  it('keeps the typed name when the folder is read again', async () => {
    const input = await startRename(/notes/)
    fireEvent.change(input, { target: { value: 'half' } })
    mock.listFolder.mockResolvedValueOnce([entry(50, 'new.txt'), entry(51, 'notes.txt')])
    act(() => mock.watchFolder.mock.calls.find(([slot]) => slot === 0)?.[2]())
    await row(left(), /new\.txt/)
    expect(editor()).toBe(input)
    expect(input.value).toBe('half')
    mock.renameEntry.mockResolvedValue(undefined)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mock.renameEntry).toHaveBeenCalledWith(51, 'half'))
  })

  it('finishes when the user clicks another item, and leaves that one selected', async () => {
    mock.renameEntry.mockResolvedValue(undefined)
    const input = await startRename(/notes/)
    fireEvent.change(input, { target: { value: 'ideas.txt' } })
    mock.listFolder.mockResolvedValueOnce([folder(60, 'Work'), entry(61, 'ideas.txt')])
    const other = await row(left(), /^Work/)
    fireEvent.mouseDown(other)
    fireEvent.click(other)
    await row(left(), /ideas/)
    await waitFor(() => expect(mock.listFolder).toHaveBeenCalledTimes(3))
    expect(mock.renameEntry).toHaveBeenCalledExactlyOnceWith(21, 'ideas.txt')
    expect(selected(left())).toEqual(['Work'])
    expect(editor()).toBeNull()
  })

  it('renames only a single selected item', async () => {
    await open()
    fireEvent.keyDown(list(left()), { key: 'Enter' })
    expect(editor()).toBeNull()
    fireEvent.keyDown(list(left()), { key: 'a', metaKey: true })
    fireEvent.keyDown(list(left()), { key: 'Enter' })
    expect(editor()).toBeNull()
  })

  it('creates a folder with the keyboard and selects it', async () => {
    mock.createFolder.mockRejectedValueOnce({ code: 'nameTaken' }).mockResolvedValueOnce(undefined)
    await open()
    fireEvent.keyDown(list(left()), { key: 'N', metaKey: true, shiftKey: true })
    const panel = within(screen.getByRole('dialog', { name: 'New folder' }))
    const input = panel.getByRole('textbox', { name: 'New folder name' })
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'Work' } })
    fireEvent.click(panel.getByRole('button', { name: 'Create' }))
    expect((await panel.findByRole('alert')).textContent).toContain('already has an item')

    mock.listFolder.mockResolvedValueOnce([folder(50, 'Play'), folder(51, 'Work')])
    fireEvent.change(input, { target: { value: 'Play' } })
    fireEvent.click(panel.getByRole('button', { name: 'Create' }))
    await row(left(), /^Play/)
    expect(mock.createFolder).toHaveBeenLastCalledWith(home.id, 'Play')
    expect(selected(left())).toEqual(['Play'])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps what the user selects while the folder is being created', async () => {
    let created = () => {}
    mock.createFolder.mockImplementation(() => new Promise((resolve) => (created = () => resolve(undefined))))
    await open()
    fireEvent.keyDown(list(left()), { key: 'N', metaKey: true, shiftKey: true })
    const panel = within(screen.getByRole('dialog', { name: 'New folder' }))
    fireEvent.change(panel.getByRole('textbox'), { target: { value: 'Play' } })
    fireEvent.click(panel.getByRole('button', { name: 'Create' }))
    fireEvent.click(await row(left(), /notes/))
    mock.listFolder.mockResolvedValueOnce([folder(50, 'Play'), entry(51, 'notes.txt')])
    created()
    await row(left(), /^Play/)
    expect(selected(left())).toEqual(['notes.txt'])
  })

  it('explains why an item with a dot disappears', async () => {
    mock.renameEntry.mockResolvedValue(undefined)
    const input = await startRename(/notes/)
    fireEvent.change(input, { target: { value: '.notes' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((await screen.findByText(/is hidden/)).textContent).toContain('.notes')
  })
})

describe('Trash', () => {
  const trash = () => fireEvent.keyDown(list(left()), { key: 'Backspace', metaKey: true })

  it('moves the selected items and continues from the next one', async () => {
    mock.trashEntries.mockResolvedValue([])
    await open()
    fireEvent.click(await row(left(), /^Work/))
    mock.listFolder.mockResolvedValueOnce([entry(50, 'notes.txt')])
    trash()
    expect((await screen.findByText(/Moved 1 item to the Trash/)).textContent).toBeTruthy()
    expect(mock.trashEntries).toHaveBeenCalledExactlyOnceWith([20])
    expect(left().queryByRole('option', { name: /^Work/ })).toBeNull()
    // The next item isn't selected, so pressing the keys again does nothing.
    expect(selected(left())).toEqual([])
    trash()
    expect(mock.trashEntries).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      const active = list(left()).getAttribute('aria-activedescendant')
      expect(document.getElementById(active ?? '')?.getAttribute('aria-label')).toContain('notes.txt')
    })
    fireEvent.keyDown(list(left()), { key: 'ArrowDown' })
    expect(selected(left())).toEqual(['notes.txt'])
  })

  it('says which items stayed and keeps them selected', async () => {
    mock.trashEntries.mockResolvedValue([{ entry: 21, error: { code: 'notAllowed' } }])
    await open()
    fireEvent.keyDown(list(left()), { key: 'a', metaKey: true })
    mock.listFolder.mockResolvedValueOnce([entry(50, 'notes.txt')])
    fireEvent.click(left().getByRole('button', { name: 'Move to Trash' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Problem moving “notes.txt” to the Trash.')
    expect(alert.textContent).toContain('may be locked')
    expect(selected(left())).toEqual(['notes.txt'])
    expect(document.activeElement).toBe(list(left()))
  })

  it('says nothing when the user cancels in Finder', async () => {
    mock.trashEntries.mockResolvedValue([{ entry: 21, error: { code: 'cancelled' } }])
    await open()
    fireEvent.click(await row(left(), /notes/))
    trash()
    await act(async () => {})
    expect(mock.trashEntries).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(selected(left())).toEqual(['notes.txt'])
  })

  it('says that Foldr is busy until the first items are in the Trash', async () => {
    let finish = (_: []) => {}
    mock.trashEntries.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    await open()
    fireEvent.click(await row(left(), /notes/))
    trash()
    fireEvent.click(await row(right(), /lake/))
    fireEvent.keyDown(list(right()), { key: 'Backspace', metaKey: true })
    expect((await screen.findByRole('alert')).textContent).toContain('still working')
    expect(mock.trashEntries).toHaveBeenCalledExactlyOnceWith([21])
    expect(selected(right())).toEqual(['lake.jpg'])
    await act(async () => finish([]))
    // Now it can be tried again, so the message would be wrong.
    expect(screen.queryByRole('alert')).toBeNull()
    screen.getByText(/Moved 1 item to the Trash/)
  })

  it('says that Finder may still move an app', async () => {
    mock.trashEntries.mockResolvedValue([{ entry: 21, error: { code: 'finderWaiting' } }])
    await open()
    fireEvent.click(await row(left(), /notes/))
    trash()
    expect((await screen.findByRole('alert')).textContent).toContain('may still move')
  })

  it('puts an item in an unknown place first', async () => {
    mock.trashEntries.mockResolvedValue([
      { entry: 20, error: { code: 'notAllowed' } },
      { entry: 21, error: { code: 'whereUnknown' } },
    ])
    await open()
    fireEvent.keyDown(list(left()), { key: 'a', metaKey: true })
    trash()
    const { textContent } = await screen.findByRole('alert')
    expect(textContent).toContain(
      'Problem moving 2 of 2 items to the Trash, including “notes.txt”. It’s no longer',
    )
  })

  it('never includes hidden items and ignores repeated keys', async () => {
    mock.trashEntries.mockReturnValue(new Promise(() => {}))
    await open()
    trash()
    expect(mock.trashEntries).not.toHaveBeenCalled()
    fireEvent.keyDown(list(left()), { key: 'a', metaKey: true })
    fireEvent.keyDown(list(left()), { key: 'Backspace', metaKey: true, repeat: true })
    expect(mock.trashEntries).not.toHaveBeenCalled()
    trash()
    trash()
    expect(mock.trashEntries).toHaveBeenCalledExactlyOnceWith([20, 21])
  })

  it('deletes text, not files, while a name is being edited', async () => {
    await open()
    fireEvent.click(await row(left(), /notes/))
    fireEvent.keyDown(list(left()), { key: 'Enter' })
    fireEvent.keyDown(left().getByRole('textbox'), { key: 'Backspace', metaKey: true })
    expect(mock.trashEntries).not.toHaveBeenCalled()
  })
})

describe('copying', () => {
  const report = (more: Partial<api.CopyReport> = {}): api.CopyReport => ({
    copied: [],
    skipped: 0,
    failed: [],
    notStarted: 0,
    cancelled: false,
    detailsLost: false,
    leftover: false,
    kept: [],
    partlyRemoved: false,
    aside: false,
    ...more,
  })
  /** Start a copy that waits, so the test can send news and finish it. */
  const waiting = () => {
    const copy = { news: (_: api.CopyEvent) => {}, finish: (_: api.CopyReport) => {} }
    mock.copyEntries.mockImplementation((_ids, _place, _moving, onNews) => {
      copy.news = (event) => act(() => onNews(event))
      return new Promise((resolve) => {
        copy.finish = resolve
      })
    })
    mock.answerCopy.mockResolvedValue(undefined)
    mock.cancelCopy.mockResolvedValue(undefined)
    return copy
  }
  const start = () => fireEvent.keyDown(list(left()), { key: 'C', metaKey: true, shiftKey: true })

  it('copies the selection to the other pane and selects the copy there', async () => {
    mock.copyEntries.mockImplementation(async () => {
      folders[4] = [entry(40, 'hill.jpg'), entry(41, 'lake.jpg'), entry(42, 'notes.txt')]
      return report({ copied: ['notes.txt'] })
    })
    await open()
    start()
    expect(mock.copyEntries).not.toHaveBeenCalled()
    fireEvent.click(await row(left(), /notes/))
    fireEvent.click(left().getByRole('button', { name: 'Copy to Photos' }))
    await row(right(), /notes/)
    folders[4] = [entry(40, 'hill.jpg'), entry(41, 'lake.jpg')]
    expect(mock.copyEntries).toHaveBeenCalledWith([21], photos.id, false, expect.any(Function), undefined)
    await waitFor(() => expect(selected(right())).toEqual(['notes.txt']))
    expect(selected(left())).toEqual(['notes.txt'])
    expect(screen.getByRole('status').textContent).toContain('Copied 1 item to Photos.')
  })

  it('asks what to do with names that are taken', async () => {
    const copy = waiting()
    await open()
    fireEvent.keyDown(list(left()), { key: 'a', metaKey: true })
    start()
    copy.news({ type: 'conflict', name: 'notes.txt', count: 1, items: 2 })
    const question = within(screen.getByRole('alertdialog'))
    expect(screen.getByRole('alertdialog').textContent).toContain('Nothing will be replaced.')
    // Return must not choose anything by accident.
    expect(document.activeElement).toBe(question.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(question.getByRole('button', { name: 'Keep both' }))
    expect(mock.answerCopy).toHaveBeenCalledExactlyOnceWith('keepBoth')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.activeElement).toBe(list(left()))

    copy.news({ type: 'conflict', name: 'Work', count: 1, items: 1 })
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(mock.cancelCopy).toHaveBeenCalledTimes(1)
    copy.finish(report({ cancelled: true, notStarted: 2 }))
    expect((await screen.findByText(/canceled/)).textContent).toContain('0 of 2 items copied')
  })

  it('shows progress of a long copy, which can be cancelled', async () => {
    const copy = waiting()
    await open()
    fireEvent.click(await row(left(), /notes/))
    start()
    expect(screen.queryByRole('progressbar')).toBeNull()
    copy.news({
      type: 'progress',
      name: 'notes.txt',
      item: 1,
      items: 3,
      step: 'copying',
      done: 50,
      total: 200,
    })
    const bar = await screen.findByRole<HTMLProgressElement>('progressbar')
    expect(bar.value).toBe(25)
    expect(screen.getByText('Copying “notes.txt” (1 of 3)')).toBeTruthy()
    // Only one copy at a time.
    start()
    expect((await screen.findByRole('alert')).textContent).toContain('still working')
    expect(mock.copyEntries).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mock.cancelCopy).toHaveBeenCalledTimes(1)
    copy.finish(report({ cancelled: true, notStarted: 3 }))
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull())
  })

  describe('while the user keeps working in the other pane', () => {
    const photos = [entry(40, 'hill.jpg'), entry(41, 'lake.jpg')]
    let copy: ReturnType<typeof waiting>
    /** Start copying notes.txt to the right pane. */
    const begin = async () => {
      copy = waiting()
      mock.trashEntries.mockResolvedValue([])
      await open()
      fireEvent.click(await row(left(), /notes/))
      start()
    }
    /** The copy ends, and the right pane reads its folder again. All its items get new IDs. */
    const end = async () => {
      folders[4] = [entry(50, 'hill.jpg'), entry(51, 'lake.jpg'), entry(52, 'notes.txt')]
      copy.finish(report({ copied: ['notes.txt'] }))
      await row(right(), /notes/)
    }
    const trash = () => fireEvent.keyDown(list(right()), { key: 'Backspace', metaKey: true })
    afterEach(() => {
      folders[4] = photos
    })

    it('selects the copy if nothing else was selected', async () => {
      await begin()
      // Only makes the pane active.
      fireEvent.mouseDown(list(right()))
      await end()
      expect(selected(right())).toEqual(['notes.txt'])
    })

    it('keeps a newer selection, so ⌘⌫ never takes the copy instead', async () => {
      await begin()
      fireEvent.click(await row(right(), /lake/))
      await end()
      expect(selected(right())).toEqual(['lake.jpg'])
      trash()
      expect(mock.trashEntries).toHaveBeenCalledExactlyOnceWith([51])
    })

    it('selects nothing new after the user moved an item to the Trash', async () => {
      copy = waiting()
      mock.trashEntries.mockResolvedValue([])
      await open()
      fireEvent.click(await row(right(), /lake/))
      fireEvent.click(await row(left(), /notes/))
      start()
      folders[4] = [entry(45, 'hill.jpg')]
      trash()
      await screen.findByText(/Moved 1 item to the Trash/)
      await end()
      expect(selected(right())).toEqual([])
      trash()
      expect(mock.trashEntries).toHaveBeenCalledTimes(1)
    })

    it('keeps a name that is being typed', async () => {
      mock.renameEntry.mockResolvedValue(undefined)
      await begin()
      fireEvent.click(await row(right(), /lake/))
      fireEvent.keyDown(list(right()), { key: 'Enter' })
      const input = right().getByRole<HTMLInputElement>('textbox')
      fireEvent.change(input, { target: { value: 'summer.jpg' } })
      await end()
      expect(right().getByRole('textbox')).toBe(input)
      expect([input.value, document.activeElement]).toEqual(['summer.jpg', input])
      fireEvent.keyDown(input, { key: 'Enter' })
      await waitFor(() => expect(mock.renameEntry).toHaveBeenCalledExactlyOnceWith(51, 'summer.jpg'))
    })

    it('an open menu acts on the items it was opened for', async () => {
      copy = waiting()
      mock.trashEntries.mockResolvedValue([])
      await open()
      // It was selected before the copy started, so opening the menu doesn't change the selection.
      fireEvent.click(await row(right(), /lake/))
      fireEvent.click(await row(left(), /notes/))
      start()
      let close = (_: number | null) => {}
      mock.showMenu.mockImplementationOnce(() => new Promise((resolve) => (close = resolve)))
      fireEvent.contextMenu(await row(right(), /lake/))
      try {
        await end()
        expect(selected(right())).toEqual(['lake.jpg'])
        const texts = mock.showMenu.mock.lastCall?.[0]
          .flat()
          .flatMap((i) => [i.text, ...i.submenu.map((s) => s.text)])
        await act(async () => close(texts?.indexOf('Move to Trash') ?? null))
        expect(mock.trashEntries).toHaveBeenCalledExactlyOnceWith([51])
      } finally {
        // Only one menu can be open, also in the tests that follow.
        await act(async () => close(null))
      }
    })
  })

  it('reports every kind of result', async () => {
    mock.copyEntries.mockResolvedValue(
      report({
        copied: ['a', 'b'],
        skipped: 1,
        failed: [{ name: 'c', error: { code: 'diskFull' } }],
        detailsLost: true,
        leftover: true,
      }),
    )
    await open()
    fireEvent.click(await row(left(), /notes/))
    start()
    const text = (await screen.findByRole('alert')).textContent
    for (const part of ['Copied 2 items', 'Skipped 1 item', '“c”', 'enough space', 'tags', 'hidden folder'])
      expect(text).toContain(part)
  })

  const startMove = () => fireEvent.keyDown(list(left()), { key: 'M', metaKey: true, shiftKey: true })

  it('moves the selection away and continues from the next item', async () => {
    mock.copyEntries.mockResolvedValue(report({ copied: ['Work'] }))
    await open()
    fireEvent.click(await row(left(), /^Work/))
    mock.listFolder.mockResolvedValue([entry(50, 'notes.txt')])
    fireEvent.click(left().getByRole('button', { name: 'Move to Photos' }))
    expect((await screen.findByText(/Moved/)).textContent).toContain('Moved 1 item to Photos.')
    expect(mock.copyEntries).toHaveBeenCalledWith([20], photos.id, true, expect.any(Function), undefined)
    expect(left().queryByRole('option', { name: /^Work/ })).toBeNull()
    // The next item isn't selected, so pressing the keys again does nothing.
    expect(selected(left())).toEqual([])
    startMove()
    expect(mock.copyEntries).toHaveBeenCalledTimes(1)
  })

  it('says when an original stayed in its place', async () => {
    mock.copyEntries.mockResolvedValue(
      report({
        copied: ['notes.txt'],
        kept: [{ name: 'notes.txt', error: { code: 'changed' } }],
        partlyRemoved: true,
        aside: true,
      }),
    )
    await open()
    fireEvent.click(await row(left(), /notes/))
    startMove()
    const text = (await screen.findByRole('alert')).textContent
    for (const part of ['copied to Photos', 'original stayed', 'already removed', 'hidden folder'])
      expect(text).toContain(part)
    expect(text).not.toContain('Moved')
    // It's still there, so it stays selected.
    expect(selected(left())).toEqual(['notes.txt'])
  })

  it('asks about an original that is left after a move', async () => {
    await open({ originals: ['/Users/me/Work'] })
    expect(screen.getByRole('alert').textContent).toContain('/Users/me/Work')
    expect(within(screen.getByRole('alert')).getByRole('button', { name: 'Keep' })).toBeTruthy()
  })

  it('can’t copy into a folder that isn’t available', async () => {
    render(<App start={{ ...appStart(), panes: [appStart().panes[0], oneTab(missing)] }} />)
    fireEvent.click(await row(left(), /notes/))
    await right().findByRole('alert')
    expect(left().queryByRole('button', { name: /Copy to/ })).toBeNull()
    start()
    expect(mock.copyEntries).not.toHaveBeenCalled()
  })

  /** What the Edit menu sends to the page. Returns whether Foldr handled it instead of the text field. */
  const command = (name: string) =>
    !fireEvent(document.body, new Event(name, { cancelable: true, bubbles: true }))

  it('puts the visible selection on the clipboard, only from the list', async () => {
    mock.copyToClipboard.mockResolvedValue(undefined)
    await open()
    list(left()).focus()
    fireEvent.keyDown(list(left()), { key: 'a', metaKey: true })
    expect(command('beforecopy')).toBe(true)
    expect(command('copy')).toBe(true)
    expect(mock.copyToClipboard).toHaveBeenCalledExactlyOnceWith([20, 21])
    expect(await screen.findByText(/^2 items on the clipboard\./)).toBeTruthy()

    fireEvent.click(await row(left(), /notes\.txt/))
    fireEvent.keyDown(list(left()), { key: 'Enter' })
    left().getByRole('textbox').focus()
    for (const name of ['beforecopy', 'copy', 'beforepaste', 'paste']) expect(command(name)).toBe(false)
    expect(mock.copyToClipboard).toHaveBeenCalledOnce()
    expect(mock.pasteEntries).not.toHaveBeenCalled()
  })

  it('pastes into the pane with the keyboard and selects the new item', async () => {
    mock.pasteEntries.mockResolvedValue(report({ copied: ['lake.jpg'] }))
    await open()
    list(right()).focus()
    expect(command('beforepaste')).toBe(true)
    expect(command('paste')).toBe(true)
    expect(mock.pasteEntries).toHaveBeenCalledExactlyOnceWith(4, false, expect.any(Function))
    expect(await screen.findByText('Copied 1 item to Photos.')).toBeTruthy()
    await waitFor(() => expect(selected(right())).toEqual(['lake.jpg']))
  })

  it('moves with ⌥⌘V and reads both folders again', async () => {
    mock.pasteEntries.mockResolvedValue(report({ copied: ['a', 'b'] }))
    await open()
    mock.listFolder.mockClear()
    const key = { key: '√', code: 'KeyV', metaKey: true, altKey: true }
    fireEvent.keyDown(list(right()), key)
    fireEvent.keyDown(list(right()), { ...key, repeat: true })
    expect(mock.pasteEntries).toHaveBeenCalledExactlyOnceWith(4, true, expect.any(Function))
    expect(await screen.findByText('Moved 2 items to Photos.')).toBeTruthy()
    await waitFor(() => expect(mock.listFolder.mock.calls.map((c) => c[1]).sort()).toEqual([2, 4]))
  })

  it('says when there is nothing to paste, and ignores a held ⌘V', async () => {
    mock.pasteEntries.mockRejectedValue({ code: 'nothingToPaste' })
    await open()
    list(left()).focus()
    command('paste')
    expect(await screen.findByText(/There are no files on the clipboard/)).toBeTruthy()
    const held = (repeat: boolean) => fireEvent.keyDown(list(left()), { key: 'v', metaKey: true, repeat })
    expect(held(false)).toBe(true)
    expect(held(true)).toBe(false)
  })

  describe('dragging', () => {
    let under: Element | null = null
    const content = (side: ReturnType<typeof pane>) => list(side).parentElement as Element
    const at = (to: Element | null) => {
      under = to
      fireEvent.pointerMove(window, { clientX: 300, clientY: 200 })
    }
    const press = (row: Element) => fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 })
    const preview = () => document.querySelector('.drag-preview')?.textContent
    beforeEach(() => {
      document.elementFromPoint = () => under
      mock.copyEntries.mockResolvedValue(report({ copied: ['x'] }))
    })

    it('copies the selection, and says so before the drop', async () => {
      await open()
      fireEvent.click(await row(left(), /Work/))
      fireEvent.click(await row(left(), /notes\.txt/), { metaKey: true })
      const start = await row(left(), /notes\.txt/)
      press(start)
      fireEvent.pointerMove(window, { clientX: 12, clientY: 12 })
      expect(preview()).toBeUndefined()
      at(content(left()))
      expect(preview()).toBe('2 items')
      at(content(right()))
      expect(preview()).toBe('Copy 2 items to PhotosHold ⌘ to move')
      expect(content(right()).className).toBe('content target')
      fireEvent.pointerUp(window)
      fireEvent.click(start)
      expect(mock.copyEntries).toHaveBeenCalledExactlyOnceWith(
        [20, 21],
        4,
        false,
        expect.any(Function),
        undefined,
      )
      expect(preview()).toBeUndefined()
      expect(content(right()).className).toBe('content')
      // The end of a drag isn't a click, which would select only one item.
      expect(selected(left())).toEqual(['Work', 'notes.txt'])
      expect(await screen.findByText('Copied 1 item to Photos.')).toBeTruthy()
    })

    it('moves with ⌘ into a folder in the list, but not into an app', async () => {
      const before = folders[4] ?? []
      folders[4] = [folder(42, 'Trips'), entry(43, 'Some.app', { kind: 'package' })]
      try {
        render(<App start={appStart()} />)
        press(await row(left(), /notes\.txt/))
        at(await row(right(), /Some\.app/))
        expect(preview()).toBe('Copy “notes.txt” to PhotosHold ⌘ to move')
        at(await row(right(), /Trips/))
        fireEvent.keyDown(window, { key: 'Meta', metaKey: true })
        expect(preview()).toBe('Move “notes.txt” to TripsRelease ⌘ to copy')
        expect((await row(right(), /Trips/)).className).toBe('row target')
        fireEvent.pointerUp(window)
        expect(mock.copyEntries).toHaveBeenCalledExactlyOnceWith([21], 4, true, expect.any(Function), 42)
        expect(await screen.findByText('Moved 1 item to Trips.')).toBeTruthy()
      } finally {
        folders[4] = before
      }
    })

    it('does nothing after Escape, or outside the other pane', async () => {
      await open()
      press(await row(left(), /notes\.txt/))
      at(content(right()))
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(preview()).toBeUndefined()
      fireEvent.pointerUp(window)
      for (const place of [content(left()), document.body, null]) {
        press(await row(left(), /notes\.txt/))
        at(place)
        expect(preview()).toBe('“notes.txt”')
        fireEvent.pointerUp(window)
      }
      // The release was missed, so the next press ends the drag without a drop.
      press(await row(left(), /notes\.txt/))
      at(content(right()))
      fireEvent.pointerDown(document.body)
      expect(preview()).toBeUndefined()
      // A right click doesn't start a drag.
      fireEvent.pointerDown(await row(left(), /notes\.txt/), { button: 2, clientX: 10, clientY: 10 })
      at(content(right()))
      expect(preview()).toBeUndefined()
      expect(mock.copyEntries).not.toHaveBeenCalled()
    })

    it('explains why items can’t go there', async () => {
      const both = oneTab(home)
      render(<App start={appStart({ panes: [both, both] })} />)
      press(await row(left(), /Work/))
      at(content(right()))
      expect(preview()).toBe('Already in this folder')
      at(await row(right(), /Work/))
      expect(preview()).toBe('A folder can’t go inside itself')
      fireEvent.pointerUp(window)
      cleanup()
      // Into its own contents, and onto the folder the items are already in.
      render(<App start={appStart({ panes: [both, oneTab(work)] })} />)
      press(await row(left(), /Work/))
      await row(right(), /plan\.pdf/)
      at(content(right()))
      expect(preview()).toBe('A folder can’t go inside itself')
      fireEvent.pointerUp(window)
      press(await row(right(), /plan\.pdf/))
      at(await row(left(), /Work/))
      expect(preview()).toBe('Already in this folder')
      fireEvent.pointerUp(window)
      cleanup()
      render(<App start={appStart({ panes: [both, oneTab(missing)] })} />)
      press(await row(left(), /Work/))
      await right().findByRole('alert')
      at(content(right()))
      expect(preview()).toBe('This folder isn’t available')
      fireEvent.pointerUp(window)
      expect(mock.copyEntries).not.toHaveBeenCalled()
    })

    describe('onto the sidebar', () => {
      const desktop = place([1, 'Macintosh HD'], [2, 'me'], [5, 'Desktop'])
      const shortcut = (place: api.Place, spot: api.Spot): api.Shortcut => ({
        place,
        spot,
        free: null,
        ejectable: false,
      })
      const spot = (name: string) =>
        within(screen.getByRole('navigation', { name: 'Places' })).findByRole('button', { name })
      beforeEach(() => {
        mock.listPlaces.mockResolvedValue({
          favorites: [shortcut(home, 'home'), shortcut(desktop, 'desktop'), shortcut(work, 'folder')],
          locations: [shortcut(place([1, 'Macintosh HD']), 'disk')],
        })
      })

      it('copies to a place, or moves with ⌘', async () => {
        await open()
        press(await row(left(), /notes\.txt/))
        const target = await spot('Desktop')
        at(target)
        expect(preview()).toBe('Copy “notes.txt” to DesktopHold ⌘ to move')
        expect(target.className).toBe('spot target')
        expect(content(right()).className).toBe('content')
        fireEvent.pointerUp(window)
        expect(mock.copyEntries).toHaveBeenCalledExactlyOnceWith(
          [21],
          desktop.id,
          false,
          expect.any(Function),
          undefined,
        )
        expect(target.className).toBe('spot')
        expect(await screen.findByText('Copied 1 item to Desktop.')).toBeTruthy()

        mock.copyEntries.mockResolvedValue(report({ copied: ['notes.txt'] }))
        press(await row(left(), /notes\.txt/))
        at(await spot('Desktop'))
        fireEvent.keyDown(window, { key: 'Meta', metaKey: true })
        fireEvent.pointerUp(window)
        expect(await screen.findByText('Moved 1 item to Desktop.')).toBeTruthy()
        expect(mock.copyEntries.mock.lastCall?.slice(0, 3)).toEqual([[21], desktop.id, true])
      })

      it('works when the other pane isn’t available', async () => {
        render(<App start={appStart({ panes: [oneTab(home), oneTab(missing)] })} />)
        await right().findByRole('alert')
        press(await row(left(), /notes\.txt/))
        at(await spot('Desktop'))
        fireEvent.pointerUp(window)
        expect(mock.copyEntries).toHaveBeenCalledTimes(1)
        expect(await screen.findByText('Copied 1 item to Desktop.')).toBeTruthy()
      })

      it('selects the new item if the other pane shows that place', async () => {
        render(<App start={appStart({ panes: [oneTab(photos), oneTab(home)] })} />)
        press(await row(left(), /hill\.jpg/))
        at(await spot('Home'))
        expect(preview()).toBe('Copy “hill.jpg” to HomeHold ⌘ to move')
        const before = folders[2] ?? []
        folders[2] = [...before, entry(60, 'hill.jpg')]
        mock.copyEntries.mockResolvedValue(report({ copied: ['hill.jpg'] }))
        try {
          fireEvent.pointerUp(window)
          await row(right(), /hill\.jpg/)
          expect(selected(right())).toEqual(['hill.jpg'])
        } finally {
          folders[2] = before
        }
      })

      it('explains why items can’t go to a place', async () => {
        await open()
        press(await row(left(), /Work/))
        at(await spot('Home'))
        expect(preview()).toBe('Already in this folder')
        at(await spot('Work'))
        expect(preview()).toBe('A folder can’t go inside itself')
        // Pairs aren't places.
        at(await spot('Daily'))
        expect(preview()).toBe('“Work”')
        fireEvent.pointerUp(window)
        expect(mock.copyEntries).not.toHaveBeenCalled()
      })
    })

    it('keeps the dragged items when a job in their pane ends', async () => {
      const before = folders[2] ?? []
      let finish = (_: api.CopyReport) => {}
      mock.duplicateEntries.mockImplementation(() => new Promise((resolve) => (finish = resolve)))
      await open()
      fireEvent.click(await row(left(), /notes\.txt/))
      fireEvent.keyDown(list(left()), { key: 'd', metaKey: true })
      press(await row(left(), /notes\.txt/))
      at(content(right()))
      folders[2] = [entry(70, 'notes 2.txt'), entry(71, 'notes.txt')]
      try {
        finish(report({ copied: ['notes 2.txt'] }))
        await row(left(), /notes 2\.txt/)
        expect(preview()).toBe('Copy “notes.txt” to PhotosHold ⌘ to move')
        fireEvent.pointerUp(window)
        expect(mock.copyEntries.mock.lastCall?.[0]).toEqual([71])
      } finally {
        folders[2] = before
      }
    })

    it('follows the items when the folder is read again during a drag', async () => {
      await open()
      press(await row(left(), /notes\.txt/))
      at(content(right()))
      const before = folders[2] ?? []
      folders[2] = [entry(70, 'new.txt'), entry(71, 'notes.txt')]
      try {
        fireEvent.focus(window)
        await row(left(), /new\.txt/)
        expect(preview()).toBe('Copy “notes.txt” to PhotosHold ⌘ to move')
        fireEvent.pointerUp(window)
        expect(mock.copyEntries.mock.lastCall?.[0]).toEqual([71])
      } finally {
        folders[2] = before
      }
    })
  })

  it('asks about a copy that Foldr didn’t finish', async () => {
    mock.clearUnfinished.mockRejectedValueOnce({ code: 'trashFailed' }).mockResolvedValue(undefined)
    await open({ unfinished: ['/Volumes/USB'] })
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Move to Trash' }))
    await screen.findByText(/couldn’t use the Trash/)
    // The question is still there, so the user can try again.
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))
    expect(screen.getByRole('alert').textContent).toContain('/Volumes/USB')
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Move to Trash' }))
    expect(mock.clearUnfinished).toHaveBeenCalledWith(true)
    await screen.findByText('What was left is in the Trash.')
  })
})

const appStart = (more?: Partial<api.Start>) => start(more)

describe('tabs', () => {
  const tabs = (side: ReturnType<typeof pane>) => side.getAllByRole('tab').map((tab) => tab.textContent)
  const opened = (side: ReturnType<typeof pane>) => side.getByRole('tab', { selected: true }).textContent
  const tab = (side: ReturnType<typeof pane>, name: string) => side.getByRole('tab', { name })
  const press = (key: string, more = {}) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key, metaKey: true, ...more })
  const two = {
    activeTab: 0,
    tabs: [
      { place: home, sort },
      { place: work, sort },
    ],
  }

  it('opens a tab beside the current one, with its own folder and history', async () => {
    mock.openEntry.mockResolvedValue({ type: 'folder', place: work })
    await open()
    list(left()).focus()
    press('t')
    expect(tabs(left())).toEqual(['me', 'me'])
    expect(tabs(right())).toEqual(['Photos'])
    expect(document.activeElement).toBe(list(left()))
    // The list is there at once.
    fireEvent.doubleClick(left().getByRole('option', { name: /^Work/ }))
    await row(left(), /plan\.pdf/)
    expect([tabs(left()), opened(left())]).toEqual([['me', 'Work'], 'Work'])

    fireEvent.click(tab(left(), 'me'))
    await row(left(), /notes\.txt/)
    expect(tools().getByRole<HTMLButtonElement>('button', { name: 'Back' }).disabled).toBe(true)
    fireEvent.click(tab(left(), 'Work'))
    expect(tools().getByRole<HTMLButtonElement>('button', { name: 'Back' }).disabled).toBe(false)
  })

  it('closes with ⌘W, but never the last one', async () => {
    await open({ panes: [two, oneTab(photos)] })
    list(left()).focus()
    // Holding the key closes only one.
    press('w', { repeat: true })
    expect(tabs(left())).toEqual(['me', 'Work'])
    press('w')
    expect(tabs(left())).toEqual(['Work'])
    await row(left(), /plan\.pdf/)
    expect(document.activeElement).toBe(list(left()))
    // macOS must not get the shortcut, because it would close the window.
    expect(press('w')).toBe(false)
    expect(tabs(left())).toEqual(['Work'])
    expect(left().queryByTitle(/^Close tab/)).toBeNull()
  })

  it('uses the active pane, also while the user types in a field', async () => {
    mock.renameEntry.mockResolvedValue(undefined)
    await open()
    fireEvent.click(await row(right(), /lake/))
    list(right()).focus()
    fireEvent.keyDown(list(right()), { key: 'Enter' })
    const input = right().getByRole<HTMLInputElement>('textbox')
    input.value = 'sea.jpg'
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    expect(press('t')).toBe(false)
    expect([tabs(left()), tabs(right())]).toEqual([['me'], ['Photos', 'Photos']])
    expect(mock.renameEntry).toHaveBeenCalledExactlyOnceWith(41, 'sea.jpg')
    expect(right().queryByRole('textbox')).toBeNull()
  })

  it('keeps the selection, and reads the folder again when a tab opens', async () => {
    await open({ panes: [two, oneTab(photos)] })
    fireEvent.click(await row(left(), /notes\.txt/))
    fireEvent.click(tab(left(), 'Work'))
    await row(left(), /plan\.pdf/)
    expect(selected(left())).toEqual([])
    const before = folders[2] ?? []
    folders[2] = [entry(80, 'new.txt'), entry(81, 'notes.txt')]
    try {
      fireEvent.click(tab(left(), 'me'))
      expect(selected(left())).toEqual(['notes.txt'])
      await row(left(), /new\.txt/)
      expect(selected(left())).toEqual(['notes.txt'])
    } finally {
      folders[2] = before
    }
  })

  it('a slow folder opens in the tab where the user opened it', async () => {
    let finish = (_: api.Opened) => {}
    mock.openEntry.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    await open()
    fireEvent.doubleClick(await row(left(), /^Work/))
    fireEvent.click(left().getByRole('button', { name: 'New tab' }))
    await act(async () => finish({ type: 'folder', place: work }))
    expect([tabs(left()), opened(left())]).toEqual([['Work', 'me'], 'me'])
    await row(left(), /notes\.txt/)
  })

  it('closes a tab with the mouse without opening it', async () => {
    await open({ panes: [two, oneTab(photos)] })
    const close = within(tab(left(), 'Work').parentElement as HTMLElement).getByTitle('Close tab')
    fireEvent.click(close)
    expect([tabs(left()), opened(left())]).toEqual([['me'], 'me'])
  })

  it('moves along the tabs with the arrow keys', async () => {
    await open({ panes: [two, oneTab(photos)] })
    tab(left(), 'me').focus()
    fireEvent.keyDown(tab(left(), 'me'), { key: 'ArrowRight' })
    expect(opened(left())).toBe('Work')
    expect(document.activeElement).toBe(tab(left(), 'Work'))
    fireEvent.keyDown(tab(left(), 'Work'), { key: 'ArrowRight' })
    expect(opened(left())).toBe('Work')
  })

  it('restores and saves all tabs, and a saved pair keeps the others', async () => {
    mock.openPair.mockResolvedValue([photos, home])
    render(<App start={start({ panes: [{ ...two, activeTab: 1 }, oneTab(photos)] })} />)
    await row(left(), /plan\.pdf/)
    expect([tabs(left()), opened(left())]).toEqual([['me', 'Work'], 'Work'])
    // Only the open tabs are read.
    expect(mock.listFolder.mock.calls).toEqual([
      [0, work.id, sort],
      [1, photos.id, sort],
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Daily' }))
    await row(left(), /hill\.jpg/)
    expect(tabs(left())).toEqual(['me', 'Photos'])
    await waitFor(() =>
      expect(mock.saveSession).toHaveBeenLastCalledWith({
        activePane: 0,
        split: 50,
        panes: [
          {
            activeTab: 1,
            tabs: [
              { place: home.id, sort },
              { place: photos.id, sort },
            ],
          },
          { activeTab: 0, tabs: [{ place: home.id, sort }] },
        ],
      }),
    )
  })

  const three = { activeTab: 0, tabs: [...two.tabs, { place: photos, sort }] }

  it('switches with ⌃Tab and goes around at the end', async () => {
    await open({ panes: [three, oneTab(photos)] })
    list(left()).focus()
    const ctrlTab = (shiftKey = false) => press('Tab', { metaKey: false, ctrlKey: true, shiftKey })
    expect(ctrlTab()).toBe(false)
    expect(opened(left())).toBe('Work')
    expect(document.activeElement).toBe(list(left()))
    ctrlTab(true)
    ctrlTab(true)
    expect(opened(left())).toBe('Photos')
    ctrlTab()
    expect(opened(left())).toBe('me')
    // Tab alone still moves keyboard focus.
    expect(press('Tab', { metaKey: false })).toBe(true)
    expect(opened(left())).toBe('me')
  })

  it('drags a tab along the bar, and Escape puts it back', async () => {
    await open({ panes: [three, oneTab(photos)] })
    // Tabs of 100, 50 and 100 points, in whatever order they are now.
    const widths: Record<string, number> = { me: 100, Work: 50, Photos: 100 }
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      let x = 0
      for (let e = this.previousElementSibling; e; e = e.previousElementSibling)
        x += widths[e.textContent ?? ''] ?? 0
      return new DOMRect(x, 0, widths[this.textContent ?? ''] ?? 0, 30)
    })
    const move = (clientX: number) => fireEvent.pointerMove(window, { clientX })
    const grab = (name: string, clientX: number) =>
      fireEvent.pointerDown(tab(left(), name), { button: 0, clientX })
    grab('Photos', 200)
    move(197)
    expect(opened(left())).toBe('me')
    move(140)
    expect([tabs(left()), opened(left())]).toEqual([['me', 'Photos', 'Work'], 'Photos'])
    // It doesn't jump back while the pointer stays there.
    move(139)
    expect(tabs(left())).toEqual(['me', 'Photos', 'Work'])
    move(20)
    expect(tabs(left())).toEqual(['Photos', 'me', 'Work'])
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(tabs(left())).toEqual(['me', 'Work', 'Photos'])
    move(20)
    expect(tabs(left())).toEqual(['me', 'Work', 'Photos'])

    grab('me', 20)
    move(400)
    fireEvent.pointerUp(window)
    move(20)
    expect(tabs(left())).toEqual(['Work', 'Photos', 'me'])
    await waitFor(() =>
      expect(mock.saveSession.mock.lastCall?.[0].panes[0]).toEqual({
        activeTab: 2,
        tabs: [work, photos, home].map((place) => ({ place: place.id, sort })),
      }),
    )
  })

  it('moves a tab with ⌥ and the arrow keys', async () => {
    await open({ panes: [three, oneTab(photos)] })
    tab(left(), 'me').focus()
    fireEvent.keyDown(tab(left(), 'me'), { key: 'ArrowRight', altKey: true })
    expect([tabs(left()), opened(left())]).toEqual([['Work', 'me', 'Photos'], 'me'])
    expect(document.activeElement).toBe(tab(left(), 'me'))
    fireEvent.keyDown(tab(left(), 'me'), { key: 'ArrowLeft', altKey: true })
    fireEvent.keyDown(tab(left(), 'me'), { key: 'ArrowLeft', altKey: true })
    expect(tabs(left())).toEqual(['me', 'Work', 'Photos'])
  })

  it('goes to a path with ⇧⌘G and refreshes with ⌘R in the active pane', async () => {
    await open()
    act(() => list(right()).focus())
    const reads = () => mock.listFolder.mock.calls.map(([slot]) => slot)
    const before = reads().length
    expect(press('r')).toBe(false)
    await waitFor(() => expect(reads().slice(before)).toEqual([1]))
    expect(press('G', { shiftKey: true })).toBe(false)
    expect(left().queryByRole('textbox')).toBeNull()
    expect(document.activeElement).toBe(right().getByRole('textbox', { name: 'Full folder path' }))
  })
})

describe('sidebar', () => {
  const desktop = place([1, 'Macintosh HD'], [2, 'me'], [5, 'Desktop'])
  const usb = place([9, 'USB'])
  const places: api.Places = {
    favorites: [
      { place: home, spot: 'home', free: null, ejectable: false },
      { place: desktop, spot: 'desktop', free: null, ejectable: false },
    ],
    locations: [{ place: place([1, 'Macintosh HD']), spot: 'disk', free: 91_000_000_000, ejectable: false }],
  }
  const bar = () => within(screen.getByRole('navigation', { name: 'Places' }))
  const spot = (name: string) => bar().findByRole('button', { name })
  const at = () =>
    bar()
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-current'))
      .map((b) => b.getAttribute('aria-label'))
  beforeEach(() => mock.listPlaces.mockResolvedValue(places))

  it('opens a place in the active pane, or in the other one with ⌥', async () => {
    mock.listFolder.mockImplementation(async (_slot, id) => folders[id] ?? [entry(50, 'todo.md')])
    await open()
    fireEvent.click(await spot('Desktop'))
    await row(left(), /todo\.md/)
    expect(document.activeElement).toBe(list(left()))
    await row(right(), /hill\.jpg/)

    fireEvent.click(await spot('Home'), { altKey: true })
    await row(right(), /notes\.txt/)
    expect(document.activeElement).toBe(list(right()))
    await row(left(), /todo\.md/)
  })

  it('marks the nearest place of the active pane', async () => {
    render(<App start={start({ panes: [oneTab(work), oneTab(photos)] })} />)
    await row(left(), /plan\.pdf/)
    await spot('Home')
    expect(at()).toEqual(['Home'])
    act(() => list(right()).focus())
    expect(at()).toEqual(['Macintosh HD, 91 GB free'])
  })

  it('updates when a disk connects, and ignores an older answer', async () => {
    await open()
    await spot('Home')
    const changed = mock.watchDisks.mock.lastCall?.[0]
    let old = (_: api.Places) => {}
    mock.listPlaces.mockReturnValueOnce(new Promise((resolve) => (old = resolve)))
    act(() => changed?.())
    const disk: api.Shortcut = { place: usb, spot: 'disk', free: 2_000_000_000, ejectable: true }
    mock.listPlaces.mockResolvedValue({ ...places, locations: [...places.locations, disk] })
    act(() => changed?.())
    await spot('USB, 2 GB free')
    await act(async () => old(places))
    expect(bar().getByRole('button', { name: 'USB, 2 GB free' })).toBeTruthy()
  })

  it("shows different icons for the Mac's own disk and an external one, also when folded", async () => {
    const disk: api.Shortcut = { place: usb, spot: 'disk', free: 2_000_000_000, ejectable: true }
    mock.listPlaces.mockResolvedValue({ ...places, locations: [...places.locations, disk] })
    await open()
    const icon = async (name: string) => (await spot(name)).querySelector('.icon path')?.getAttribute('d')
    const differ = async () => {
      const [mac, external] = [await icon('Macintosh HD, 91 GB free'), await icon('USB, 2 GB free')]
      expect(mac && external).toBeTruthy()
      expect(mac).not.toBe(external)
    }
    await differ()
    fireEvent.click(screen.getByRole('button', { name: 'Fold sidebar to icons' }))
    await differ()
  })

  it('pins the open folder and removes it again', async () => {
    const trips: api.Shortcut = { place: work, spot: 'folder', free: null, ejectable: false }
    mock.pinFolder.mockResolvedValue({ ...places, favorites: [...places.favorites, trips] })
    mock.unpinFolder.mockResolvedValue(places)
    render(<App start={start({ panes: [oneTab(work), oneTab(home)] })} />)
    await row(left(), /plan\.pdf/)
    fireEvent.click(await spot('Add “Work” to Favorites'))
    expect(mock.pinFolder).toHaveBeenCalledWith(work.id)
    await waitFor(() => expect(at()).toEqual(['Work']))
    // It's already there now, so this does nothing.
    fireEvent.click(await spot('“Work” is already in the sidebar'))
    expect(mock.pinFolder).toHaveBeenCalledTimes(1)

    fireEvent.click(await spot('Remove “Work” from Favorites'))
    const add = await spot('Add “Work” to Favorites')
    expect(mock.unpinFolder).toHaveBeenCalledWith(work.id)
    expect(document.activeElement).toBe(add)
    expect(bar().queryByRole('button', { name: 'Work' })).toBeNull()
  })

  it('ejects a disk and takes every tab on it home', async () => {
    const inside = place([9, 'USB'], [10, 'Trips'])
    const disk: api.Shortcut = { place: usb, spot: 'disk', free: 2_000_000_000, ejectable: true }
    mock.listPlaces.mockResolvedValue({ ...places, locations: [...places.locations, disk] })
    mock.listFolder.mockImplementation(async (_slot, id) => folders[id] ?? [entry(50, 'todo.md')])
    mock.ejectDisk.mockRejectedValueOnce({ code: 'ejectFailed' })
    mock.ejectDisk.mockResolvedValue({ disks: [usb, place([12, 'Photos USB'])], home })
    const tabs = { activeTab: 0, tabs: [inside, photos, usb].map((place) => ({ place, sort })) }
    render(<App start={start({ panes: [tabs, oneTab(photos)] })} />)
    await row(left(), /todo\.md/)
    // The startup disk has no eject button.
    expect(bar().queryByRole('button', { name: /^Eject “Mac/ })).toBeNull()
    fireEvent.click(await spot('Eject “USB”'))
    expect((await screen.findByRole('alert')).textContent).toContain('don’t unplug it yet')
    await row(left(), /todo\.md/)

    fireEvent.click(await spot('Eject “USB”'))
    await row(left(), /notes\.txt/)
    expect(mock.ejectDisk).toHaveBeenCalledWith(usb.id)
    expect(screen.getByText('You can unplug “USB” and “Photos USB” now.')).toBeTruthy()
    // The earlier warning no longer applies.
    expect(screen.queryByRole('alert')).toBeNull()
    const names = left().getAllByRole('tab')
    expect(names.map((tab) => tab.textContent)).toEqual(['me', 'Photos', 'me'])
    await row(right(), /hill\.jpg/)
  })

  it('folds to icons that keep their names, and saves it', async () => {
    await open()
    expect((await spot('Home')).title).toContain('Home')
    fireEvent.click(screen.getByRole('button', { name: 'Fold sidebar to icons' }))
    expect(mock.foldSidebar).toHaveBeenCalledWith(true)
    await screen.findByRole('button', { name: 'Show sidebar names' })
    expect((await spot('Daily')).querySelector('.initials')?.textContent).toBe('D')
    // Tooltips would cover the places below.
    expect((await spot('Home')).title).toBe('')
    expect((await spot('Daily')).title).toBe('')
    // Pairs can still be saved and managed.
    fireEvent.click(await spot('Save and manage pairs'))
    expect(screen.getByRole('dialog', { name: 'Saved pairs' })).toBeTruthy()
  })

  describe('folded to icons', () => {
    const nav = () => screen.getByRole('navigation', { name: 'Places' })
    const isOpen = () => nav().classList.contains('over')
    const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms))
    const button = (name: string) => bar().getByRole('button', { name })
    beforeEach(async () => {
      await open({ prefs: { theme: 'system', language: 'en', showHidden: false, sidebarFolded: true } })
      await spot('Home')
      vi.useFakeTimers()
    })
    afterEach(() => vi.useRealTimers())

    it('opens under the pointer and closes after it leaves', async () => {
      fireEvent.pointerOver(button('Home'))
      await wait(119)
      expect(isOpen()).toBe(false)
      await wait(1)
      expect(isOpen()).toBe(true)
      fireEvent.pointerOver(list(left()))
      await wait(179)
      expect(isOpen()).toBe(true)
      await wait(1)
      expect(isOpen()).toBe(false)
    })

    it('ignores a pointer that only passes, and a short slip outside', async () => {
      fireEvent.pointerOver(button('Home'))
      await wait(100)
      fireEvent.pointerOver(list(left()))
      await wait(500)
      expect(isOpen()).toBe(false)

      fireEvent.pointerOver(button('Home'))
      await wait(120)
      fireEvent.pointerOver(list(left()))
      await wait(100)
      fireEvent.pointerOver(button('Home'))
      await wait(500)
      expect(isOpen()).toBe(true)
    })

    it.each([
      ['the pointer leaves the window', () => fireEvent.pointerLeave(document.documentElement)],
      ['the user switches to another app', () => fireEvent.blur(window)],
    ])('closes when %s', async (_, leave) => {
      fireEvent.pointerOver(button('Home'))
      await wait(120)
      expect(isOpen()).toBe(true)
      leave()
      await wait(180)
      expect(isOpen()).toBe(false)
    })

    it('stays open after a click on a place', async () => {
      mock.listFolder.mockResolvedValue([entry(50, 'todo.md')])
      fireEvent.pointerOver(button('Desktop'))
      await wait(120)
      fireEvent.click(button('Desktop'))
      await wait(500)
      expect(left().getByRole('option', { name: /todo\.md/ })).toBeTruthy()
      expect(isOpen()).toBe(true)
    })

    it('opens for the keyboard and closes when it goes elsewhere', async () => {
      fireEvent.keyDown(document.body, { key: 'Tab' })
      act(() => button('Home').focus())
      await wait(120)
      expect(isOpen()).toBe(true)
      act(() => list(left()).focus())
      await wait(180)
      expect(isOpen()).toBe(false)
    })

    it('stays open for its menu, the pairs panel and a new name', async () => {
      mock.renamePair.mockResolvedValue([{ id: 'p1', name: 'Work' }])
      let choose = (_: number | null) => {}
      mock.showMenu.mockReturnValue(new Promise((resolve) => (choose = resolve)))
      fireEvent.pointerOver(button('Daily'))
      await wait(120)
      fireEvent.contextMenu(button('Daily'))
      fireEvent.pointerOver(list(left()))
      await wait(500)
      expect(isOpen()).toBe(true)
      const texts = (mock.showMenu.mock.lastCall?.[0] ?? []).flat().map((i) => i.text)
      await act(async () => choose(texts.indexOf('Rename')))
      await wait(500)
      expect(isOpen()).toBe(true)
      const field = bar().getByRole('textbox', { name: /Daily/ })
      fireEvent.change(field, { target: { value: 'Work' } })
      fireEvent.keyDown(field, { key: 'Enter' })
      await wait(0)
      await wait(180)
      expect(mock.renamePair).toHaveBeenCalledWith('p1', 'Work')
      expect(isOpen()).toBe(false)

      fireEvent.pointerOver(button('Save and manage pairs'))
      await wait(120)
      fireEvent.click(button('Save and manage pairs'))
      fireEvent.pointerOver(list(left()))
      await wait(500)
      expect(isOpen()).toBe(true)
      fireEvent.pointerDown(list(left()))
      act(() => list(left()).focus())
      await wait(180)
      expect(isOpen()).toBe(false)
    })
  })

  it('moves with ↑ and ↓ across the sections', async () => {
    await open()
    const backup = await spot('Backup')
    await spot('Home')
    backup.focus()
    fireEvent.keyDown(backup, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(await spot('Home'))
    fireEvent.keyDown(await spot('Home'), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(backup)
  })
})

describe('right-click menus', () => {
  const desktop = place([1, 'Macintosh HD'], [2, 'me'], [5, 'Desktop'])
  const usb = place([9, 'USB'])
  const places: api.Places = {
    favorites: [{ place: desktop, spot: 'desktop', free: null, ejectable: false }],
    locations: [{ place: usb, spot: 'disk', free: 2_000_000_000, ejectable: true }],
  }
  /** Right-clicks and chooses an item by its text. Returns the whole menu as text, with dimmed items in brackets. */
  const choose = async (on: Element, text?: string) => {
    const before = mock.showMenu.mock.calls.length
    mock.showMenu.mockImplementationOnce(async (groups) => {
      const texts = groups.flat().flatMap((i) => [i.text, ...i.submenu.map((s) => s.text)])
      const at = texts.indexOf(text ?? '')
      return at < 0 ? null : at
    })
    fireEvent.contextMenu(on)
    await waitFor(() => expect(mock.showMenu.mock.calls.length).toBe(before + 1))
    await act(async () => {})
    const groups = mock.showMenu.mock.lastCall?.[0] ?? []
    return groups.map((g) => g.map((i) => (i.enabled ? i.text : `[${i.text}]`)).join(', '))
  }
  beforeEach(() => {
    mock.listPlaces.mockResolvedValue(places)
    mock.showEntries.mockResolvedValue(undefined)
    mock.showPlace.mockResolvedValue(undefined)
    mock.replacePair.mockResolvedValue(undefined)
  })

  it('selects an unselected item first, and acts on it', async () => {
    await open()
    fireEvent.click(await row(left(), /Work/))
    const menu = await choose(await row(left(), /notes/), 'Show in Finder')
    expect(menu).toEqual([
      'Open, Open with',
      'Copy to Photos, Move to Photos',
      'Move to Trash',
      'Get info, Rename, Compress “notes.txt”, Duplicate, Copy, Paste, Copy path',
      'Share…',
      'Show in Finder',
    ])
    expect(selected(left())).toEqual(['notes.txt'])
    expect(mock.showEntries).toHaveBeenCalledWith([21])
    await choose(await row(left(), /notes/), 'Rename')
    expect(left().getByRole('textbox', { name: 'New name for notes.txt' })).toBeTruthy()
  })

  it('acts on the whole selection', async () => {
    mock.copyToClipboard.mockResolvedValue(undefined)
    await open()
    fireEvent.click(await row(right(), /hill/))
    fireEvent.click(await row(right(), /lake/), { metaKey: true })
    const menu = await choose(await row(right(), /lake/), 'Copy')
    expect(menu).toEqual([
      'Open',
      'Copy to me, Move to me',
      'Move to Trash',
      'Compress 2 items, Duplicate, Copy, Paste, Copy path',
      'Share…',
      'Show in Finder',
    ])
    expect(mock.copyToClipboard).toHaveBeenCalledWith([40, 41])
  })

  it('opens a folder in a new tab, pastes into it and adds it to the favorites', async () => {
    mock.openEntry.mockResolvedValue({ type: 'folder', place: work })
    mock.pinFolder.mockResolvedValue(places)
    mock.pasteEntries.mockResolvedValue({
      copied: ['a'],
      skipped: 0,
      failed: [],
      notStarted: 0,
      cancelled: false,
      detailsLost: false,
      leftover: false,
      kept: [],
      partlyRemoved: false,
      aside: false,
    })
    await open()
    const menu = await choose(await row(left(), /Work/), 'Add to Favorites')
    expect(menu[0]).toBe('Open, Open in new tab, Add to Favorites')
    expect(menu[3]).toBe('Get info, Rename, Compress “Work”, Duplicate, Copy, Paste into “Work”, Copy path')
    expect(mock.pinFolder).toHaveBeenCalledWith(work.id)
    await choose(await row(left(), /Work/), 'Paste into “Work”')
    await waitFor(() => expect(mock.pasteEntries).toHaveBeenCalledWith(work.id, false, expect.anything()))
    await choose(await row(left(), /Work/), 'Open in new tab')
    await row(left(), /plan\.pdf/)
    expect(left().getAllByRole('tab')).toHaveLength(2)
  })

  it('can’t copy or move to the same folder, or into a selected one', async () => {
    render(<App start={start({ panes: [oneTab(home), oneTab(work)] })} />)
    await row(right(), /plan\.pdf/)
    const off = '[Copy to Work], [Move to Work]'
    expect((await choose(await row(left(), /Work/)))[1]).toBe(off)
    expect((await choose(await row(left(), /notes/)))[1]).toBe('Copy to Work, Move to Work')
    cleanup()
    render(<App start={start({ panes: [oneTab(home), oneTab(home)] })} />)
    expect((await choose(await row(left(), /notes/)))[1]).toBe('[Copy to me], [Move to me]')
  })

  it('has actions for the open folder on empty space, and activates that pane', async () => {
    await open()
    const menu = await choose(list(right()), 'New folder')
    expect(menu).toEqual(['New folder, Paste, Copy path', 'Add to Favorites', 'Get info, Show in Finder'])
    // Only Rust can see whether there are files to paste.
    expect(mock.showMenu.mock.lastCall?.[0][0]?.[1]?.needsFiles).toBe(true)
    expect(tools().getByRole('textbox', { name: 'New folder name' })).toBeTruthy()
    await choose(list(right()), 'Show in Finder')
    expect(mock.showPlace).toHaveBeenCalledWith(photos.id)
  })

  it('copies paths of items or the open folder', async () => {
    mock.copyPath.mockResolvedValue(undefined)
    await open()
    await choose(await row(left(), /notes/), 'For Terminal')
    expect(mock.copyPath).toHaveBeenLastCalledWith([21], home.id, 'terminal')
    expect(screen.getByRole('status').textContent).toContain('Copied to the clipboard.')
    const item = mock.showMenu.mock.lastCall?.[0].flat().find((i) => i.text === 'Copy path')
    expect(item?.submenu.map((s) => s.text)).toEqual(['For Terminal', 'Full path', 'URL', 'Name', 'Windows'])
    fireEvent.click(await row(right(), /hill/))
    fireEvent.click(await row(right(), /lake/), { metaKey: true })
    await choose(await row(right(), /hill/), 'Name')
    expect(mock.copyPath).toHaveBeenLastCalledWith([40, 41], photos.id, 'name')
    // Items after the submenu still work.
    await choose(await row(right(), /hill/), 'Show in Finder')
    expect(mock.showEntries).toHaveBeenCalledWith([40, 41])
    mock.copyPath.mockRejectedValue({ code: 'clipboardFailed' })
    await choose(list(right()), 'Windows')
    expect(mock.copyPath).toHaveBeenLastCalledWith([], photos.id, 'windows')
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t use the clipboard')
  })

  it('reads the folder again if an item to copy has changed', async () => {
    await open()
    const reads = () => mock.listFolder.mock.calls.filter(([slot]) => slot === 1).length
    mock.copyToClipboard.mockRejectedValue({ code: 'changed' })
    mock.copyPath.mockRejectedValue({ code: 'changed' })
    for (const action of ['Copy', 'Name']) {
      const before = reads()
      await choose(await row(right(), /hill/), action)
      await waitFor(() => expect(reads()).toBe(before + 1))
      expect(screen.getByRole('alert').textContent).toContain('The list has been refreshed.')
    }
    // Nothing in the list has changed if only the clipboard fails.
    const before = reads()
    mock.copyToClipboard.mockRejectedValue({ code: 'clipboardFailed' })
    await choose(await row(right(), /hill/), 'Copy')
    await screen.findByText(/couldn’t use the clipboard/)
    expect(reads()).toBe(before)
  })

  it('reads the folder again only after it has tried to open every folder', async () => {
    await open()
    const reads = () => mock.listFolder.mock.calls.filter(([slot]) => slot === 0).length
    const before = reads()
    const seen: number[] = []
    mock.openEntry.mockImplementation(async (id) => {
      // Reading the folder would give the items new IDs, so the next ones couldn't be opened.
      await new Promise((done) => setTimeout(done, 20))
      seen.push(id, reads() - before)
      throw { code: 'changed' }
    })
    list(left()).focus()
    fireEvent.keyDown(list(left()), { key: 'a', metaKey: true })
    await choose(await row(left(), /notes/), 'Open')
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
    expect(seen).toEqual([20, 0, 21, 0])
    expect(left().queryAllByRole('tab').length).toBeLessThan(2)
    expect(screen.getByRole('alert').textContent).toContain('The list has been refreshed.')
  })

  it('opens a file in a chosen app, and shares the selection', async () => {
    mock.openWith.mockRejectedValueOnce({ code: 'openFailed' })
    mock.shareEntries.mockResolvedValue(undefined)
    await open()
    await choose(await row(left(), /notes/), 'Open with')
    const item = mock.showMenu.mock.lastCall?.[0].flat().find((i) => i.text === 'Open with')
    expect(item?.openWith).toEqual({ entry: 21, defaultText: 'default', otherText: 'Other…' })
    expect(mock.openWith).toHaveBeenCalledWith('Choose an app to open “notes.txt”.')
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t open')

    fireEvent.click(await row(right(), /hill/))
    fireEvent.click(await row(right(), /lake/), { metaKey: true })
    await choose(await row(right(), /hill/), 'Share…')
    expect(mock.shareEntries).toHaveBeenCalledWith([40, 41], { x: 0, y: 0 })
  })

  it('shows info about an item or the open folder', async () => {
    const about = { kind: 'file', typeName: 'Plain text', size: 1500, modified: null, items: null } as const
    mock.entryInfo.mockResolvedValue(about)
    mock.placeInfo.mockResolvedValue({ ...about, kind: 'folder', typeName: 'Folder', size: null, items: 2 })
    await open()
    const texts = () => screen.getAllByRole('definition').map((d) => d.textContent)
    await choose(await row(left(), /notes/), 'Get info')
    const panel = await screen.findByRole('dialog', { name: 'Info about “notes.txt”' })
    expect(mock.entryInfo).toHaveBeenCalledWith(21)
    expect(texts()).toEqual(['Plain text', '1.5 kB', 'Macintosh HD › me', '–'])
    fireEvent.click(within(panel).getByRole('button', { name: 'Close info' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(list(left()))

    // Nothing is selected on the right, so it's about the folder.
    act(() => list(right()).focus())
    fireEvent.keyDown(list(right()), { key: 'i', metaKey: true })
    await screen.findByRole('dialog', { name: 'Info about “Photos”' })
    expect(mock.placeInfo).toHaveBeenCalledWith(photos.id)
    expect(texts()).toEqual(['Folder', '2 items', 'Macintosh HD', '–'])
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('duplicates, compresses and extracts beside the items', async () => {
    const news = expect.any(Function)
    const made = (...copied: string[]): api.CopyReport => ({
      copied,
      skipped: 0,
      failed: [],
      notStarted: 0,
      cancelled: false,
      detailsLost: false,
      leftover: false,
      kept: [],
      partlyRemoved: false,
      aside: false,
    })
    const says = (text: string) =>
      waitFor(() => expect(screen.getByRole('status').textContent).toContain(text))
    mock.listFolder.mockImplementation(async (_slot, id) => [
      ...(folders[id] ?? []),
      ...(id === photos.id ? [entry(42, 'Trip.ZIP')] : []),
    ])
    await open()
    mock.duplicateEntries.mockResolvedValue(made('notes 2.txt'))
    fireEvent.click(await row(left(), /notes/))
    fireEvent.keyDown(list(left()), { key: 'd', metaKey: true })
    await says('Created “notes 2.txt”.')
    expect(mock.duplicateEntries).toHaveBeenCalledExactlyOnceWith([21], news)

    fireEvent.click(await row(right(), /hill/))
    fireEvent.click(await row(right(), /lake/), { metaKey: true })
    mock.compressEntries.mockResolvedValue(made('Archive.zip'))
    await choose(await row(right(), /hill/), 'Compress 2 items')
    expect(mock.compressEntries).toHaveBeenCalledWith([40, 41], 'Archive', news)
    await says('Created “Archive.zip”.')
    mock.compressEntries.mockResolvedValue({ ...made('hill.jpg.zip'), detailsLost: true })
    await choose(await row(left(), /Work/), 'Compress “Work”')
    expect((await screen.findByRole('alert')).textContent).toContain('can’t keep some details, such as tags')
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))

    mock.extractEntry.mockResolvedValueOnce(made('Trip'))
    const menu = await choose(await row(right(), /Trip/), 'Extract')
    expect(menu[3]).toBe('Get info, Rename, Extract, Duplicate, Copy, Paste, Copy path')
    expect(mock.extractEntry).toHaveBeenCalledWith(42, news)
    await says('Extracted “Trip”.')
    mock.extractEntry.mockResolvedValueOnce({ ...made('Trip 2'), detailsLost: true })
    await choose(await row(right(), /Trip/), 'Extract')
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Some details, such as tags, weren’t extracted. The archive still has them.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))
    mock.extractEntry.mockResolvedValueOnce({
      ...made(),
      failed: [{ name: 'Trip.ZIP', error: { code: 'archiveUnsafe' } }],
    })
    await choose(await row(right(), /Trip/), 'Extract')
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Problem extracting “Trip\.ZIP”.*outside its folder.*Nothing was extracted/,
    )
  })

  it('has actions for favorites and disks', async () => {
    mock.unpinFolder.mockResolvedValue({ ...places, favorites: [] })
    mock.ejectDisk.mockResolvedValue({ disks: [usb], home })
    await open()
    const bar = within(screen.getByRole('navigation', { name: 'Places' }))
    const opens = 'Open, Open in other pane, Open in new tab'
    const favorite = await bar.findByRole('button', { name: 'Desktop' })
    const menu = await choose(favorite, 'Remove from Favorites')
    expect(menu).toEqual([opens, 'Show in Finder', 'Remove from Favorites'])
    await waitFor(() => expect(bar.queryByRole('button', { name: 'Desktop' })).toBeNull())
    expect(mock.unpinFolder).toHaveBeenCalledWith(desktop.id)
    // A favorite can still be added.
    expect(bar.getByRole('button', { name: 'Add “me” to Favorites' })).toBeTruthy()

    const disk = bar.getByRole('button', { name: 'USB, 2 GB free' })
    expect(await choose(disk, 'Eject')).toEqual([opens, 'Show in Finder', 'Eject'])
    expect(mock.ejectDisk).toHaveBeenCalledWith(usb.id)
  })

  it('renames, replaces and removes a pair', async () => {
    const [daily, backup] = start().pairs as [api.Pair, api.Pair]
    mock.renamePair.mockResolvedValue([{ ...daily, name: 'Mornings' }, backup])
    mock.deletePair.mockResolvedValue([backup])
    await open()
    const pair = (name: string) => screen.findByRole('button', { name })
    expect(await choose(await pair('Daily'), 'Rename')).toEqual([
      'Open',
      'Rename, Change icon and color…, Replace with open folders',
      'Remove pair',
    ])
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name of the Daily pair' })
    fireEvent.change(input, { target: { value: 'Mornings' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await choose(await pair('Mornings'), 'Replace with open folders')
    expect(mock.replacePair).toHaveBeenCalledWith('p1', home.id, photos.id)
    // It's the open pair now.
    const menu = await choose(await pair('Mornings'), 'Remove pair')
    expect(menu[1]).toBe('Rename, Change icon and color…, [Replace with open folders]')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mornings' })).toBeNull())
    expect(mock.deletePair).toHaveBeenCalledWith('p1')
  })

  it('changes the icon and color of a pair', async () => {
    let pairs = start().pairs
    mock.stylePair.mockImplementation(async (id, look) => {
      pairs = pairs.map((p) => (p.id === id ? { ...p, ...look } : p))
      return pairs
    })
    await open({ prefs: { ...start().prefs, sidebarFolded: true } })
    const daily = await screen.findByRole('button', { name: 'Daily' })
    const mark = () => daily.querySelector('.mark')
    expect(mark()?.textContent).toBe('D')
    await choose(daily, 'Change icon and color…')
    const picker = within(screen.getByRole('dialog', { name: 'Icon and color of Daily' }))
    const cell = (name: string) => picker.getByRole('button', { name })
    expect(document.activeElement).toBe(cell('Initials'))
    expect(cell('Reset').getAttribute('aria-disabled')).toBe('true')

    fireEvent.click(cell('Camera'))
    await waitFor(() => expect(cell('Camera').getAttribute('aria-pressed')).toBe('true'))
    fireEvent.click(cell('Teal'))
    await waitFor(() => expect(mark()?.getAttribute('data-color')).toBe('teal'))
    expect(mock.stylePair).toHaveBeenLastCalledWith('p1', { icon: 'camera', color: 'teal' })
    expect(mark()?.textContent).toBe('')

    // The arrows move through both grids.
    act(() => cell('Initials').focus())
    fireEvent.keyDown(cell('Initials'), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(cell('Blue'))
    fireEvent.keyDown(cell('Blue'), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(cell('Blue'))
    fireEvent.keyDown(cell('Blue'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(cell('Teal'))

    fireEvent.click(cell('Reset'))
    await waitFor(() => expect(mark()?.textContent).toBe('D'))
    expect(mark()?.getAttribute('data-color')).toBe('blue')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(daily)
  })
})

describe('saved pairs', () => {
  it('keeps the first choice when the second comes before it is saved', async () => {
    mock.stylePair.mockReturnValue(new Promise(() => {}))
    const [daily] = start().pairs as [api.Pair]
    // This version doesn't know the icon.
    await open({ pairs: [{ ...daily, icon: 'rocket' }] })
    fireEvent.click(screen.getByRole('button', { name: 'Save and manage pairs' }))
    fireEvent.click(screen.getByRole('button', { name: 'Icon and color of Daily' }))
    fireEvent.click(screen.getByRole('button', { name: 'Teal' }))
    expect(mock.stylePair).toHaveBeenLastCalledWith('p1', { icon: 'rocket', color: 'teal' })
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }))
    expect(mock.stylePair).toHaveBeenLastCalledWith('p1', { icon: 'camera', color: 'teal' })
  })

  it('shows the usual look for pairs without one, or with one it doesn’t know', async () => {
    const looks: api.Look[] = [{}, { icon: 'rocket', color: 'gold' }, { icon: 'constructor', color: null }]
    await open({ pairs: looks.map((look, i) => ({ id: `${i}`, name: `Pair ${i}`, ...look })) })
    const marks = looks.map((_, i) =>
      screen.getByRole('button', { name: `Pair ${i}` }).querySelector('.mark'),
    )
    expect(new Set(marks.map((m) => m?.outerHTML)).size).toBe(1)
    expect(marks[0]?.getAttribute('data-color')).toBe('blue')
  })

  it('chooses an icon and color for a new pair before it is saved', async () => {
    mock.savePair.mockResolvedValue(start().pairs)
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Save and manage pairs' }))
    const panel = within(screen.getByRole('dialog', { name: 'Saved pairs' }))
    const button = panel.getByRole('button', { name: 'Icon and color of the new pair' })
    fireEvent.click(button)
    const picker = within(screen.getByRole('dialog', { name: 'Icon and color of the new pair' }))
    fireEvent.click(picker.getByRole('button', { name: 'Music' }))
    fireEvent.click(picker.getByRole('button', { name: 'Red' }))
    expect(mock.stylePair).not.toHaveBeenCalled()
    // Escape closes only the picker, and then the panel.
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Icon and color of the new pair' })).toBeNull()
    expect(document.activeElement).toBe(button)
    fireEvent.change(panel.getByRole('textbox', { name: 'New pair name' }), { target: { value: 'Songs' } })
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mock.savePair).toHaveBeenCalled())
    expect(mock.savePair.mock.lastCall?.[3]).toEqual({ icon: 'music', color: 'red' })
  })

  it('opens both folders with one click and highlights the pair', async () => {
    mock.openPair.mockResolvedValue([work, home])
    await open()
    const daily = screen.getByRole('button', { name: 'Daily' })
    expect(daily.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(daily)
    await row(left(), /plan\.pdf/)
    await row(right(), /notes\.txt/)
    expect(daily.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(tools().getByRole('button', { name: 'Back' }))
    await row(left(), /notes\.txt/)
    expect(daily.getAttribute('aria-pressed')).toBe('false')
  })

  it('saves the two active folders', async () => {
    const all = [...start().pairs, { id: 'p3', name: 'New one' }]
    mock.savePair.mockResolvedValue(all)
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Save and manage pairs' }))
    const panel = within(screen.getByRole('dialog', { name: 'Saved pairs' }))
    fireEvent.change(panel.getByRole('textbox', { name: 'New pair name' }), { target: { value: 'New one' } })
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    const button = await screen.findByRole('button', { name: 'New one' })
    expect(mock.savePair).toHaveBeenCalledWith('New one', home.id, photos.id, {})
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('status').textContent).toContain('“New one” saved')
  })

  it('reorders pairs and asks again before deleting one', async () => {
    const [daily, backup] = start().pairs as [api.Pair, api.Pair]
    mock.movePair.mockResolvedValue([backup, daily])
    mock.deletePair.mockResolvedValue([backup])
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Save and manage pairs' }))
    const panel = within(screen.getByRole('dialog', { name: 'Saved pairs' }))
    fireEvent.click(panel.getByRole('button', { name: 'Move Daily later' }))
    await waitFor(() => expect(mock.movePair).toHaveBeenCalledWith('p1', 1))

    fireEvent.click(await panel.findByRole('button', { name: 'Delete Daily' }))
    expect(mock.deletePair).not.toHaveBeenCalled()
    fireEvent.click(panel.getByRole('button', { name: 'Confirm delete' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Daily' })).toBeNull())
    expect(mock.deletePair).toHaveBeenCalledWith('p1')
  })

  it('restores the old name if renaming fails', async () => {
    mock.renamePair.mockRejectedValue({ code: 'nameRequired' })
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Save and manage pairs' }))
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name of the Daily pair' })
    fireEvent.change(input, { target: { value: ' ' } })
    fireEvent.blur(input)
    expect((await screen.findByRole('alert')).textContent).toContain('Enter a name')
    expect(input.value).toBe('Daily')
  })
})

describe('settings and session', () => {
  /** What Rust sends after a change in the settings window. */
  const choose = (change: Partial<api.Choices>) => {
    const { theme, language, showHidden } = start().prefs
    act(() => mock.watchPrefs.mock.lastCall?.[0]({ theme, language, showHidden, ...change }))
  }

  it('shows hidden files after they are turned on, and keeps the sidebar folded', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Fold sidebar to icons' }))
    choose({ showHidden: true })
    await row(left(), /\.secret/)
    expect(screen.getByRole('button', { name: 'Show sidebar names' })).toBeTruthy()
  })

  it('switches to Czech without changing file or pair names', async () => {
    await open()
    choose({ language: 'cs' })
    expect(document.documentElement.lang).toBe('cs')
    expect(screen.getByRole('button', { name: 'Daily' })).toBeTruthy()
    await row(pane('Levý panel'), /notes\.txt, soubor/)
  })

  it('follows the theme', async () => {
    await open()
    choose({ theme: 'dark' })
    expect(document.documentElement.dataset.theme).toBe('dark')
    choose({ theme: 'system' })
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('saves the view after changes, but not when Foldr opens', async () => {
    mock.openEntry.mockResolvedValue({ type: 'folder', place: work })
    await open()
    await new Promise((r) => setTimeout(r, 250))
    expect(mock.saveSession).not.toHaveBeenCalled()
    fireEvent.doubleClick(await row(left(), /^Work/))
    await waitFor(() => {
      expect(mock.saveSession).toHaveBeenLastCalledWith({
        activePane: 0,
        split: 50,
        panes: [
          { activeTab: 0, tabs: [{ place: work.id, sort }] },
          { activeTab: 0, tabs: [{ place: photos.id, sort }] },
        ],
      })
    })
  })

  it('reports a session saving problem only once', async () => {
    mock.saveSession.mockRejectedValue({ code: 'settingsLocked' })
    await open()
    const divider = screen.getByRole('separator', { name: 'Pane width' })
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    expect((await screen.findByRole('alert')).textContent).toContain('didn’t save this change')
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    await waitFor(() => expect(mock.saveSession).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows every startup warning until it is closed', async () => {
    await open({
      notices: [
        { code: 'recovered', file: 'settings.json' },
        { code: 'locked', file: 'session.json' },
      ],
    })
    expect(screen.getByRole('alert').textContent).toContain('session.json')
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))
    expect(screen.getByRole('alert').textContent).toContain('settings.json')
  })
})

describe('window', () => {
  it('can be moved by the title bar and app name', async () => {
    await open()
    expect(screen.getByRole('banner').hasAttribute('data-tauri-drag-region')).toBe(true)
    expect(screen.getByText('Foldr').hasAttribute('data-tauri-drag-region')).toBe(true)
  })

  it('shows the browser menu only in text fields', async () => {
    keepBrowserMenuInTextFields()
    await open()
    fireEvent.click(left().getByRole('button', { name: 'Go to path' }))
    // fireEvent returns false when the menu is blocked.
    expect(fireEvent.contextMenu(screen.getByText('Foldr'))).toBe(false)
    expect(fireEvent.contextMenu(screen.getByRole('textbox'))).toBe(true)
  })

  it('uses the saved language, but keeps file names', async () => {
    render(
      <App
        start={start({ prefs: { theme: 'system', language: 'cs', showHidden: false, sidebarFolded: false } })}
      />,
    )
    await row(pane('Levý panel'), /notes\.txt, soubor/)
  })
})
