import { invoke } from '@tauri-apps/api/core'
import { expect, it, vi } from 'vitest'
import { type Choices, listFolder, movePair, picture, savePrefs } from './api'

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }))

const prefs: Choices = { theme: 'light', language: 'en', showHidden: false }

it('saves changes one at a time and in order, even after a failure', async () => {
  const calls: { command: string; resolve: (value?: unknown) => void; reject: (error: unknown) => void }[] =
    []
  vi.mocked(invoke).mockImplementation(
    (command) => new Promise((resolve, reject) => calls.push({ command, resolve, reject })),
  )
  const commands = () => calls.map((call) => call.command)

  const first = savePrefs(prefs)
  const second = savePrefs({ ...prefs, theme: 'dark' })
  const third = movePair('p1', 1)
  await vi.waitFor(() => expect(calls).toHaveLength(1))
  await new Promise((done) => setTimeout(done))
  expect(commands()).toEqual(['save_prefs'])

  calls[0]?.reject({ code: 'saveFailed' })
  await expect(first).rejects.toEqual({ code: 'saveFailed' })
  await vi.waitFor(() => expect(calls).toHaveLength(2))
  expect(invoke).toHaveBeenLastCalledWith('save_prefs', { choices: { ...prefs, theme: 'dark' } })

  calls[1]?.resolve()
  await second
  await vi.waitFor(() => expect(commands()).toEqual(['save_prefs', 'save_prefs', 'move_pair']))
  calls[2]?.resolve([])
  await expect(third).resolves.toEqual([])
})

it('numbers folder requests in the order they start', async () => {
  vi.mocked(invoke).mockClear()
  // The folders never finish loading.
  vi.mocked(invoke).mockReturnValue(new Promise(() => {}))
  for (const place of [7, 8, 9]) void listFolder(0, place, { key: 'name', descending: false })
  const numbers = vi.mocked(invoke).mock.calls.map(([, args]) => (args as { request: number }).request)
  expect(numbers).toHaveLength(3)
  expect(numbers).toEqual([...new Set(numbers)].sort((a, b) => a - b))
  // Higher than before a reload, because Rust remembers the last number.
  expect(numbers[0]).toBeGreaterThan(Date.now() - 600_000)
})

it('reads the size of a picture before its pixels, and refuses a wrong length', async () => {
  const bytes = (...pixels: number[]) => new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, ...pixels]).buffer
  vi.mocked(invoke).mockResolvedValue(bytes(1, 2, 3, 4, 5, 6, 7, 8))
  const found = await picture(5, 112)
  expect(invoke).toHaveBeenLastCalledWith('picture', { entry: 5, size: 112 })
  expect([found.width, found.height, ...found.pixels]).toEqual([2, 1, 1, 2, 3, 4, 5, 6, 7, 8])
  for (const wrong of [bytes(1, 2, 3, 4), bytes(), new ArrayBuffer(0)]) {
    vi.mocked(invoke).mockResolvedValue(wrong)
    await expect(picture(5, 112)).rejects.toThrow()
  }
})
