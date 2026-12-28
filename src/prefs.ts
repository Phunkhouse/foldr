import { useEffect, useRef, useState } from 'react'
import * as api from './api'
import { crossfade } from './motion'

/** Follow the saved theme and language. */
export function applyPrefs({ theme, language }: api.Choices) {
  const root = document.documentElement
  root.lang = language
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
}

/** The settings, and a way to show new ones. They also follow the settings window. */
export function usePrefs(start: api.Prefs) {
  const [prefs, setPrefs] = useState(start)
  const latest = useRef(start)
  const show = (next: api.Prefs) => {
    const now = latest.current
    if ((Object.keys(next) as (keyof api.Prefs)[]).every((key) => next[key] === now[key])) return
    latest.current = next
    crossfade(() => {
      applyPrefs(next)
      setPrefs(next)
    })
  }
  const follow = useRef(show)
  follow.current = show
  useEffect(() => {
    let current = true
    api
      .watchPrefs((choices) => current && follow.current({ ...latest.current, ...choices }))
      // Without it, changes show after a restart.
      .catch(() => {})
    return () => {
      current = false
    }
  }, [])
  return [prefs, show] as const
}
