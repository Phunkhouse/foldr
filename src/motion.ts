import { flushSync } from 'react-dom'

const EASE = 'cubic-bezier(.2, .8, .2, 1)'

export const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true

/** Animate the whole visible list as one layer, never one row at a time. */
export function animateList(layer: HTMLElement, direction: -1 | 0 | 1) {
  for (const animation of layer.getAnimations?.() ?? []) animation.cancel()
  if (reduceMotion()) return
  const from = direction ? `translateX(${18 * direction}px)` : 'translateY(6px)'
  layer.animate(
    [
      { opacity: 0, transform: from },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 220, easing: EASE },
  )
}

/** Briefly fade the window when the theme or language changes. */
export function crossfade(change: () => void) {
  if (reduceMotion() || !document.startViewTransition) return change()
  const transition = document.startViewTransition(() => flushSync(change))
  transition.ready.catch(() => {})
  transition.finished.catch(() => {})
}
