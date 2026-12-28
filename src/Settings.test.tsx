import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from './api'
import { Settings } from './components/Settings'

vi.mock('./api', async (original) => ({
  ...(await original<typeof api>()),
  savePrefs: vi.fn(),
  fitSettings: vi.fn(),
  closeSettings: vi.fn(),
  accessStatus: vi.fn(),
  openAccessSettings: vi.fn(),
}))
const mock = vi.mocked(api)
const choices: api.Choices = { theme: 'system', language: 'en', showHidden: false }

beforeEach(() => {
  mock.savePrefs.mockResolvedValue(undefined)
  mock.fitSettings.mockResolvedValue(undefined)
  mock.closeSettings.mockResolvedValue(undefined)
  mock.accessStatus.mockResolvedValue('on')
  mock.openAccessSettings.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  delete document.documentElement.dataset.theme
})

const button = (name: string) => screen.getByRole('button', { name })
const pressed = (name: string) => button(name).getAttribute('aria-pressed')

it('applies and saves each choice at once, and keeps the others', () => {
  render(<Settings start={choices} />)
  expect(pressed('System')).toBe('true')
  fireEvent.click(button('Dark'))
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect([pressed('System'), pressed('Dark')]).toEqual(['false', 'true'])
  const hidden = screen.getByRole('switch', { name: 'Show hidden files' })
  fireEvent.click(hidden)
  expect((hidden as HTMLInputElement).checked).toBe(true)
  fireEvent.click(button('Čeština'))
  expect(mock.savePrefs).toHaveBeenLastCalledWith({ theme: 'dark', language: 'cs', showHidden: true })
  expect(document.documentElement.lang).toBe('cs')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Nastavení')
})

it('keeps a choice that could not be saved, and says so until one is saved', async () => {
  mock.savePrefs.mockRejectedValueOnce({ code: 'settingsLocked' })
  render(<Settings start={choices} />)
  fireEvent.click(button('Dark'))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('didn’t save this change'))
  expect(pressed('Dark')).toBe('true')
  fireEvent.click(button('Light'))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(''))
})

it('shows whether access is on, and checks again when the user comes back', async () => {
  mock.accessStatus.mockResolvedValue('off')
  render(<Settings start={choices} />)
  await screen.findByText('Full Disk Access is off')
  const open = button('Open System Settings')
  expect(open.classList.contains('main')).toBe(true)
  fireEvent.click(open)
  expect(mock.openAccessSettings).toHaveBeenCalledTimes(1)
  mock.accessStatus.mockResolvedValue('on')
  fireEvent.focus(window)
  await screen.findByText('Full Disk Access is on')
  expect(open.classList.contains('main')).toBe(false)
})

it('closes with Escape', () => {
  render(<Settings start={choices} />)
  fireEvent.keyDown(button('Dark'), { key: 'Escape' })
  expect(mock.closeSettings).toHaveBeenCalledTimes(1)
})
