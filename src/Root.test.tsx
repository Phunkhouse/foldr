import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { Root } from './Root'
import { entry, place } from './testing'

vi.mock('./api', async (original) => ({
  ...(await original<typeof api>()),
  listFolder: vi.fn(),
  watchFolder: vi.fn(),
  listPlaces: vi.fn(),
  watchDisks: vi.fn(),
  watchPrefs: vi.fn(),
  saveSession: vi.fn(),
  accessStatus: vi.fn(),
  openAccessSettings: vi.fn(),
  showApp: vi.fn(),
  skipAccess: vi.fn(),
}))
const mock = vi.mocked(api)
const home = place([1, 'Macintosh HD'], [2, 'me'])
const sort: api.Sort = { key: 'name', descending: false }
const oneTab = (place: api.Place): api.PaneStart => ({ activeTab: 0, tabs: [{ place, sort }] })

const start = (accessIntro: api.AccessIntro | null, language: api.Language = 'en'): api.Start => ({
  pairs: [],
  prefs: { theme: 'system', language, showHidden: false, sidebarFolded: false },
  activePane: 0,
  split: 50,
  panes: [oneTab(home), oneTab(home)],
  notices: [],
  accessIntro,
  unfinished: [],
  originals: [],
})

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  mock.listFolder.mockResolvedValue([entry(1, 'notes.txt')])
  mock.watchFolder.mockResolvedValue(undefined)
  mock.listPlaces.mockResolvedValue({ favorites: [], locations: [] })
  mock.watchDisks.mockResolvedValue(undefined)
  mock.watchPrefs.mockResolvedValue(undefined)
  mock.saveSession.mockResolvedValue(undefined)
  mock.openAccessSettings.mockResolvedValue(undefined)
  mock.showApp.mockResolvedValue(undefined)
  mock.skipAccess.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('access screen', () => {
  it('follows the language, and keeps it after the user continues', async () => {
    render(<Root start={start('first')} />)
    act(() => mock.watchPrefs.mock.lastCall?.[0]({ theme: 'system', language: 'cs', showHidden: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Teď ne' }))
    await screen.findByRole('region', { name: 'Levý panel' })
  })

  it('opens no folders until the user chooses', async () => {
    render(<Root start={start('first')} />)
    expect(screen.getByRole('heading').textContent).toBe('Give Foldr access once')
    expect(screen.getByText(/Mail, Messages, Safari/)).toBeTruthy()
    expect(screen.getByText(/Click \+ below the list, open Applications and choose Foldr/)).toBeTruthy()
    expect(mock.listFolder).not.toHaveBeenCalled()
    expect(mock.watchFolder).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect((await screen.findAllByRole('option')).length).toBe(2)
    expect(mock.skipAccess).toHaveBeenCalledTimes(1)
  })

  it('continues even if "Not now" could not be saved', async () => {
    mock.skipAccess.mockRejectedValue({ code: 'saveFailed' })
    render(<Root start={start('first')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect((await screen.findAllByRole('option')).length).toBe(2)
  })

  it('continues after the user turns on access in System Settings', async () => {
    mock.accessStatus.mockResolvedValueOnce('off').mockResolvedValueOnce('on')
    render(<Root start={start('first')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open System Settings' }))
    expect(mock.openAccessSettings).toHaveBeenCalledTimes(1)
    act(() => void window.dispatchEvent(new Event('focus')))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('quit and reopen Foldr'))
    act(() => void window.dispatchEvent(new Event('focus')))
    expect((await screen.findAllByRole('option')).length).toBe(2)
  })

  it('never blocks the user if access cannot be checked', async () => {
    mock.accessStatus.mockResolvedValue('unknown')
    render(<Root start={start('first')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('can’t tell'))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Not now' }).disabled).toBe(false)
  })

  it('reports an error if System Settings or Finder cannot open', async () => {
    mock.openAccessSettings.mockRejectedValue({ code: 'openFailed' })
    render(<Root start={start('first')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open System Settings' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).not.toBe(''))
  })

  it('explains lost access in Czech', () => {
    render(<Root start={start('lost', 'cs')} />)
    expect(screen.getByRole('heading').textContent).toBe('Foldr znovu potřebuje přístup')
    expect(screen.getByRole('button', { name: 'Teď ne' })).toBeTruthy()
  })

  it('stays hidden when it is not needed', async () => {
    render(<Root start={start(null)} />)
    expect((await screen.findAllByRole('option')).length).toBe(2)
    expect(mock.accessStatus).not.toHaveBeenCalled()
  })
})
