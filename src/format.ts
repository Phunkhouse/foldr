import type { Dict } from './i18n'

const UNITS = ['kB', 'MB', 'GB', 'TB', 'PB']

/** Uses 1,000 bytes per kB, as Finder does. */
export function formatSize(bytes: number, t: Dict): string {
  if (bytes < 1000) return `${bytes} B`
  let value = bytes
  let unit = -1
  do {
    value /= 1000
    unit++
  } while (value >= 999.5 && unit < UNITS.length - 1)
  return `${value.toLocaleString(t.locale, { maximumFractionDigits: value < 100 ? 1 : 0 })} ${UNITS[unit]}`
}

export function formatDate(ms: number, t: Dict, now = new Date()): string {
  const date = new Date(ms)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const time = date.toLocaleTimeString(t.locale, { hour: 'numeric', minute: '2-digit' })
  if (date.toDateString() === now.toDateString()) return `${t.today} ${time}`
  if (date.toDateString() === yesterday.toDateString()) return `${t.yesterday} ${time}`
  return date.toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' })
}
