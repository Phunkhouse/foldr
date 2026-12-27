import type { Dict } from './i18n'

const UNITS = ['kB', 'MB', 'GB', 'TB', 'PB']

interface Formats {
  whole: Intl.NumberFormat
  decimal: Intl.NumberFormat
  time: Intl.DateTimeFormat
  day: Intl.DateTimeFormat
}

/** Preparing a language is slow, and every drawn row needs it, so do it only once. */
const formats = new Map<string, Formats>()

function formatsFor(locale: string): Formats {
  let found = formats.get(locale)
  if (!found) {
    // These would keep the time zone from when they were made, but the Mac's can change. So they get
    // local time as if it were UTC.
    const timeZone = 'UTC'
    found = {
      whole: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
      decimal: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
      time: new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone }),
      day: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone }),
    }
    formats.set(locale, found)
  }
  return found
}

/** Uses 1,000 bytes per kB, as Finder does. */
export function formatSize(bytes: number, t: Dict): string {
  if (bytes < 1000) return `${bytes} B`
  let value = bytes
  let unit = -1
  do {
    value /= 1000
    unit++
  } while (value >= 999.5 && unit < UNITS.length - 1)
  const { whole, decimal } = formatsFor(t.locale)
  return `${(value < 100 ? decimal : whole).format(value)} ${UNITS[unit]}`
}

export function formatDate(ms: number, t: Dict, now = new Date()): string {
  const date = new Date(ms)
  const local = ms - date.getTimezoneOffset() * 60_000
  // A damaged disk can have a date that JavaScript can't show.
  if (Number.isNaN(new Date(local).getTime())) return '–'
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const { time, day } = formatsFor(t.locale)
  if (date.toDateString() === now.toDateString()) return `${t.today} ${time.format(local)}`
  if (date.toDateString() === yesterday.toDateString()) return `${t.yesterday} ${time.format(local)}`
  return day.format(local)
}
