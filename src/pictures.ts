import { useEffect, useState } from 'react'
import * as api from './api'

/** More at once wouldn't be faster, and the rows on screen would have to wait for those that aren't. */
const AT_ONCE = 4
/** In bytes. More than 8000 small previews, or about 400 thumbnails. */
const ROOM = 64 * 1024 * 1024

/** By the item's mark and the picture's size, because IDs change each time a folder is read. Null means that it has no picture. */
const kept = new Map<string, api.Picture | null>()
let used = 0

type Job = { mark: string; id: number; size: number | null; done: (picture: api.Picture | null) => void }
const waiting: Job[] = []
let running = 0

function keep(mark: string, picture: api.Picture | null) {
  if (kept.has(mark)) return
  kept.set(mark, picture)
  used += picture?.pixels.length ?? 0
  // The oldest go first. Rows on screen have their own reference.
  for (const [old, picture] of kept) {
    if (used <= ROOM || old === mark) break
    kept.delete(old)
    used -= picture?.pixels.length ?? 0
  }
}

function next() {
  while (running < AT_ONCE) {
    const job = waiting.shift()
    if (!job) return
    const { mark, id, size, done } = job
    const found = kept.get(mark)
    if (found !== undefined) {
      done(found)
      continue
    }
    running++
    api
      .picture(id, size)
      .then(
        (picture) => {
          keep(mark, picture)
          done(picture)
        },
        (error) => {
          // Don't ask again for a damaged file, until it changes. Other problems can pass,
          // so the next time the row is drawn, it asks again.
          if (api.toError(error).code === 'notFound') keep(mark, null)
        },
      )
      .finally(() => {
        running--
        next()
      })
  }
}

/** The app's own icon or the file's preview, once it loads. The list never waits for it. */
export function usePicture({ id, icon, preview }: api.Entry, size: number | null): api.Picture | null {
  const item = icon ?? preview
  const mark = item && `${item} ${size ?? ''}`
  const [loaded, setLoaded] = useState(() => ({ mark, picture: mark ? kept.get(mark) : null }))
  // The same row can show another picture when the view changes.
  const picture = loaded.mark === mark ? loaded.picture : undefined

  useEffect(() => {
    if (!mark || picture !== undefined) return
    let shown = true
    const job: Job = { mark, id, size, done: (picture) => shown && setLoaded({ mark, picture }) }
    waiting.push(job)
    next()
    return () => {
      shown = false
      // The row was scrolled away before its turn.
      const at = waiting.indexOf(job)
      if (at >= 0) waiting.splice(at, 1)
    }
  }, [id, mark, size, picture])

  return picture ?? null
}
