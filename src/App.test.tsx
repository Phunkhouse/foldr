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
  watchFolder: vi.fn(),
}))
const mock = vi.mocked(api)

const home = place([1, 'Macintosh HD'], [2, 'me'])
const work = place([1, 'Macintosh HD'], [2, 'me'], [3, 'Work'])
const photos = place([1, 'Macintosh HD'], [4, 'Photos'])
const missing = place([1, 'Macintosh HD'], [8, 'Volumes'], [9, 'USB'])
const sort: api.Sort = { key: 'name', descending: false }

const start = (more: Partial<api.Start> = {}): api.Start => ({
  prefs: { theme: 'system', language: 'en', showHidden: false },
  activePane: 0,
  split: 50,
  panes: [
    { place: home, sort },
    { place: photos, sort },
  ],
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
const list = (side: ReturnType<typeof pane>) => side.getByRole('listbox')
const row = (side: ReturnType<typeof pane>, name: RegExp) => side.findByRole('option', { name })
const selected = (side: ReturnType<typeof pane>) =>
  side.queryAllByRole('option', { selected: true }).map((o) => o.getAttribute('aria-label')?.split(',')[0])

async function open(more?: Partial<api.Start>) {
  render(<App start={start(more)} />)
  await row(left(), /notes\.txt/)
  await row(right(), /hill\.jpg/)
}

beforeEach(() => {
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
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('two panes', () => {
  it('keeps navigation and selection separate', async () => {
    mock.openEntry.mockResolvedValue({ type: 'folder', place: work })
    await open()
    fireEvent.click(await row(right(), /lake/))
    fireEvent.doubleClick(await row(left(), /^Work/))
    await row(left(), /plan\.pdf/)
    expect(mock.openEntry).toHaveBeenCalledWith(20)
    expect(selected(right())).toEqual(['lake.jpg'])
    expect(right().getByRole('button', { name: 'Photos' }).getAttribute('aria-current')).toBe('location')

    fireEvent.click(left().getByRole('button', { name: 'Back' }))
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

describe('browsing', () => {
  it('hides or shows hidden items, as saved', async () => {
    await open()
    expect(left().queryByRole('option', { name: /\.secret/ })).toBeNull()
    cleanup()
    await open({ prefs: { theme: 'system', language: 'en', showHidden: true } })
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

  it('explains a disconnected disk and can try again', async () => {
    render(
      <App
        start={start({
          panes: [
            { place: home, sort },
            { place: missing, sort },
          ],
        })}
      />,
    )
    await row(left(), /notes\.txt/)
    const alert = await right().findByRole('alert')
    expect(alert.textContent).toContain('“USB” isn’t connected')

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

  it('goes to a parent folder and lists disks', async () => {
    await open()
    fireEvent.click(left().getByRole('button', { name: 'Parent folder' }))
    await row(left(), /^me/)
    expect(selected(left())).toEqual(['me'])
    expect(left().getByRole<HTMLButtonElement>('button', { name: 'Parent folder' }).disabled).toBe(true)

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
    render(<App start={start({ prefs: { theme: 'system', language: 'cs', showHidden: false } })} />)
    await row(pane('Levý panel'), /notes\.txt, soubor/)
  })
})
