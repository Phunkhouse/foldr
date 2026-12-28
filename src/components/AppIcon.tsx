import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Entry } from '../api'
import * as api from '../api'

type Pixels = Uint8ClampedArray<ArrayBuffer>

/** Two pixels for each of the 22 points. Rust draws icons in this size. */
const SIDE = 44
/** About 8 MB. */
const MOST = 1000
/** By `Entry.icon`, because the IDs change each time a folder is read. */
const loaded = new Map<string, Pixels>()

/** The app's own icon. The blue "A" shows until it loads, or if it can't. */
export function AppIcon({ entry }: { entry: Entry }) {
  const { id, icon } = entry
  const canvas = useRef<HTMLCanvasElement>(null)
  const [pixels, setPixels] = useState(() => loaded.get(icon ?? ''))

  useEffect(() => {
    if (!icon || loaded.has(icon)) return
    let shown = true
    api.appIcon(id).then(
      (pixels) => {
        // Drawing any other length would fail.
        if (pixels.length !== SIDE * SIDE * 4) return
        if (loaded.size >= MOST) loaded.clear()
        loaded.set(icon, pixels)
        if (shown) setPixels(pixels)
      },
      () => {},
    )
    return () => {
      shown = false
    }
  }, [id, icon])

  useLayoutEffect(() => {
    if (pixels) canvas.current?.getContext('2d')?.putImageData(new ImageData(pixels, SIDE), 0, 0)
  }, [pixels])

  if (pixels) {
    return <canvas ref={canvas} className="app-icon" width={SIDE} height={SIDE} />
  }
  return (
    <svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true">
      <rect className="app-tile" x="3" y="2" width="14" height="14" rx="3.6" />
      <path className="app-letter" d="M7 12.300 10 5.800l3 6.500M8.100 10.300h3.800" />
    </svg>
  )
}
