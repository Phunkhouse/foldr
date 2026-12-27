import { invoke } from '@tauri-apps/api/core'
import { expect, it, vi } from 'vitest'
import { movePair, type Prefs, savePrefs } from './api'

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }))

const prefs: Prefs = { theme: 'light', language: 'en', showHidden: false, sidebarFolded: false }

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
  expect(invoke).toHaveBeenLastCalledWith('save_prefs', { prefs: { ...prefs, theme: 'dark' } })

  calls[1]?.resolve()
  await second
  await vi.waitFor(() => expect(commands()).toEqual(['save_prefs', 'save_prefs', 'move_pair']))
  calls[2]?.resolve([])
  await expect(third).resolves.toEqual([])
})
