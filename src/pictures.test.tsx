// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from './api'
import { FileIcon } from './components/icons'
import { entry } from './testing'

vi.mock('./api', async (original) => ({ ...(await original<typeof api>()), picture: vi.fn() }))

const picture = vi.mocked(api.picture)
const draw = vi.fn()
const app = (id: number, icon: string, name = 'Tool.app') => entry(id, name, { kind: 'package', icon })
const image = (width = 44, height = 44) => ({
  width,
  height,
  pixels: new Uint8ClampedArray(width * height * 4),
})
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
  picture.mockResolvedValue(image())
  const { container } = render(<FileIcon entry={app(1, 'a', 'My tool')} />)
  expect(shown(container)).toBe('letter')
  await waitFor(() => expect(shown(container)).toBe('icon'))
  expect(picture).toHaveBeenCalledExactlyOnceWith(1, null)
  expect(draw).toHaveBeenCalledOnce()
})

it('keeps the icon when the folder is read again, and loads it once the app changes', async () => {
  picture.mockResolvedValue(image())
  const first = render(<FileIcon entry={app(1, 'b')} />)
  await waitFor(() => expect(shown(first.container)).toBe('icon'))
  first.unmount()
  // Reading a folder again gives new IDs.
  const again = render(<FileIcon entry={app(2, 'b')} />)
  expect(shown(again.container)).toBe('icon')
  expect(picture).toHaveBeenCalledOnce()
  again.unmount()
  const updated = render(<FileIcon entry={app(3, 'c')} />)
  expect(shown(updated.container)).toBe('letter')
  await waitFor(() => expect(shown(updated.container)).toBe('icon'))
  expect(picture).toHaveBeenLastCalledWith(3, null)
})

it('keeps the letter if the icon cannot be loaded, and tries again next time', async () => {
  picture.mockRejectedValue({ code: 'changed' })
  const first = render(<FileIcon entry={app(1, 'd')} />)
  await act(async () => {})
  expect(shown(first.container)).toBe('letter')
  first.unmount()
  picture.mockResolvedValue(image())
  const again = render(<FileIcon entry={app(2, 'd')} />)
  await waitFor(() => expect(shown(again.container)).toBe('icon'))
})

it('shows a preview in its own shape, and the icon of the type until it loads', async () => {
  picture.mockResolvedValue(image(48, 24))
  const { container } = render(<FileIcon entry={entry(1, 'a.jpg', { preview: 'e' })} />)
  expect(container.querySelector('.picture.amber')).toBeTruthy()
  await waitFor(() => expect(shown(container)).toBe('icon'))
  const canvas = container.querySelector('.preview canvas')
  expect([canvas?.getAttribute('width'), canvas?.getAttribute('height')]).toEqual(['48', '24'])
})

it('does not ask again for a damaged file until it changes', async () => {
  picture.mockRejectedValue({ code: 'notFound' })
  const file = (id: number, preview: string) => <FileIcon entry={entry(id, 'a.jpg', { preview })} />
  const first = render(file(1, 'f'))
  await act(async () => {})
  first.unmount()
  render(file(2, 'f'))
  await act(async () => {})
  expect(picture).toHaveBeenCalledOnce()
  render(file(3, 'g'))
  expect(picture).toHaveBeenLastCalledWith(3, null)
  await act(async () => {})
})

it('loads four at once and skips rows that were scrolled away', async () => {
  const finish: (() => void)[] = []
  picture.mockImplementation(() => new Promise((resolve) => finish.push(() => resolve(image()))))
  const rows = (ids: number[]) => ids.map((id) => <FileIcon key={id} entry={app(id, `many ${id}`)} />)
  const { rerender } = render(<div>{rows([1, 2, 3, 4, 5, 6, 7])}</div>)
  expect(picture.mock.calls).toEqual([
    [1, null],
    [2, null],
    [3, null],
    [4, null],
  ])
  // 1 is still loading, and 5 and 6 haven't started.
  rerender(<div>{rows([2, 3, 4, 7])}</div>)
  await act(async () => finish[0]?.())
  expect(picture.mock.calls.slice(4)).toEqual([[7, null]])
  await act(async () => {
    for (const done of finish) done()
  })
})

it('asks only for apps and files with a preview', () => {
  render(<FileIcon entry={entry(1, 'Talk.key', { kind: 'package' })} />)
  render(<FileIcon entry={entry(2, 'a.jpg', { away: true })} />)
  expect(picture).not.toHaveBeenCalled()
})

it('loads a larger picture for a thumbnail, with a play mark on videos', async () => {
  picture.mockResolvedValue(image(224, 126))
  const film = entry(9, 'trip.mov', { preview: 'film' })
  const { container, rerender } = render(<FileIcon entry={film} />)
  await waitFor(() => expect(shown(container)).toBe('icon'))
  expect(container.querySelector('.play')).toBeNull()
  rerender(<FileIcon entry={film} size={112} />)
  expect(shown(container)).toBe('letter')
  await waitFor(() => expect(container.querySelector('.play')).toBeTruthy())
  expect(picture.mock.calls).toEqual([
    [9, null],
    [9, 112],
  ])
})

it('loads a new picture only for some sizes, and keeps the earlier one until then', async () => {
  picture.mockResolvedValue(image(224, 126))
  const photo = entry(10, 'hill.jpg', { preview: 'hill' })
  const { container, rerender } = render(<FileIcon entry={photo} size={64} />)
  await waitFor(() => expect(shown(container)).toBe('icon'))
  rerender(<FileIcon entry={photo} size={112} />)
  for (const size of [128, 144, 160, 176, 224]) {
    rerender(<FileIcon entry={photo} size={size} />)
    expect(shown(container)).toBe('icon')
    await act(async () => {})
  }
  expect(picture.mock.calls.map(([, size]) => size)).toEqual([112, 160, 224])
  // Another file must not show this one's picture.
  rerender(<FileIcon entry={entry(11, 'lake.jpg', { preview: 'lake' })} size={224} />)
  expect(shown(container)).toBe('letter')
  await act(async () => {})
})
