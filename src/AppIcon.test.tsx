// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from './api'
import { FileIcon } from './components/icons'
import { entry } from './testing'

vi.mock('./api', async (original) => ({ ...(await original<typeof api>()), appIcon: vi.fn() }))

const appIcon = vi.mocked(api.appIcon)
const draw = vi.fn()
const app = (id: number, icon: string, name = 'Tool.app') => entry(id, name, { kind: 'package', icon })
const pixels = () => new Uint8ClampedArray(44 * 44 * 4)
const shown = (root: HTMLElement) => (root.querySelector('canvas') ? 'icon' : 'letter')

beforeEach(() => {
  // jsdom can't draw.
  vi.stubGlobal('ImageData', class {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: draw } as never)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('shows the letter until the icon loads, also for a link with another name', async () => {
  appIcon.mockResolvedValue(pixels())
  const { container } = render(<FileIcon entry={app(1, 'a', 'My tool')} />)
  expect(shown(container)).toBe('letter')
  await waitFor(() => expect(shown(container)).toBe('icon'))
  expect(appIcon).toHaveBeenCalledExactlyOnceWith(1)
  expect(draw).toHaveBeenCalledOnce()
})

it('keeps the icon when the folder is read again, and loads it once the app changes', async () => {
  appIcon.mockResolvedValue(pixels())
  const first = render(<FileIcon entry={app(1, 'b')} />)
  await waitFor(() => expect(shown(first.container)).toBe('icon'))
  first.unmount()
  // Reading a folder again gives new IDs.
  const again = render(<FileIcon entry={app(2, 'b')} />)
  expect(shown(again.container)).toBe('icon')
  expect(appIcon).toHaveBeenCalledOnce()
  again.unmount()
  const updated = render(<FileIcon entry={app(3, 'c')} />)
  expect(shown(updated.container)).toBe('letter')
  await waitFor(() => expect(shown(updated.container)).toBe('icon'))
  expect(appIcon).toHaveBeenLastCalledWith(3)
})

it('keeps the letter if the icon cannot be loaded, and tries again next time', async () => {
  appIcon.mockRejectedValue({ code: 'changed' })
  const first = render(<FileIcon entry={app(1, 'd')} />)
  await act(async () => {})
  expect(shown(first.container)).toBe('letter')
  first.unmount()
  appIcon.mockResolvedValue(pixels())
  const again = render(<FileIcon entry={app(2, 'd')} />)
  await waitFor(() => expect(shown(again.container)).toBe('icon'))
})

it('keeps the letter if the pixels have the wrong length', async () => {
  appIcon.mockResolvedValue(new Uint8ClampedArray(12))
  const { container } = render(<FileIcon entry={app(1, 'e')} />)
  await act(async () => {})
  expect(shown(container)).toBe('letter')
  expect(draw).not.toHaveBeenCalled()
})

it('asks only for apps', () => {
  render(<FileIcon entry={entry(1, 'Talk.key', { kind: 'package' })} />)
  expect(appIcon).not.toHaveBeenCalled()
})
