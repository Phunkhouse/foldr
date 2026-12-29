import type { Entry, Place } from './api'

export const entry = (id: number, name: string, more: Partial<Entry> = {}): Entry => ({
  id,
  name,
  kind: 'file',
  link: false,
  hidden: false,
  size: 100,
  modified: 1_700_000_000_000,
  detail: null,
  group: null,
  icon: null,
  preview: null,
  away: false,
  ...more,
})

export const folder = (id: number, name: string, more: Partial<Entry> = {}): Entry =>
  entry(id, name, { kind: 'folder', size: null, ...more })

/** Build a place from names. Its last ID is the place's ID. */
export function place(...steps: [number, string][]): Place {
  const crumbs = steps.map(([id, name]) => ({ id, name }))
  const last = crumbs.at(-1) ?? { id: 0, name: '/' }
  const path = `/${steps
    .slice(1)
    .map(([, name]) => name)
    .join('/')}`
  return { ...last, path, crumbs }
}
