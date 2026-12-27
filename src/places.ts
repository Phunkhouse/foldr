import { useEffect, useRef, useState } from 'react'
import type { Places, Shortcut } from './api'
import * as api from './api'
import type { Dict } from './i18n'

export const placeName = ({ spot, place }: Shortcut, t: Dict) => (spot === 'home' ? t.home : place.name)

export type PlaceLists = ReturnType<typeof usePlaces>

/** Reads the places again when a disk connects or disconnects, and when the user returns to Foldr. */
export function usePlaces(changes: number, onError: (error: unknown) => void) {
  const [places, setPlaces] = useState<Places>({ favorites: [], locations: [] })
  const report = useRef(onError)
  report.current = onError
  const latest = useRef(0)
  const load = useRef(() => {
    const now = ++latest.current
    api.listPlaces().then(
      // An earlier answer can arrive later.
      (found) => now === latest.current && setPlaces(found),
      (error) => now === latest.current && report.current(error),
    )
  }).current
  /** Pins or removes a folder. The answer is newer than any list that's still being read. */
  const change = async (ask: () => Promise<Places>) => {
    try {
      const found = await ask()
      latest.current++
      setPlaces(found)
    } catch (error) {
      report.current(error)
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after every change
  useEffect(load, [load, changes])
  useEffect(() => {
    // Without this, the list still updates when the user returns to Foldr.
    api.watchDisks(load).catch(() => {})
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])
  return { ...places, change }
}
