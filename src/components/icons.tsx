import type { Entry } from '../api'

const PATHS = {
  back: 'M10 3 5 8l5 5',
  forward: 'm6 3 5 5-5 5',
  up: 'M8 13V3M4 7l4-4 4 4',
  down: 'M8 3v10M4 9l4 4 4-4',
  left: 'M13 8H3M7 4 3 8l4 4',
  right: 'M3 8h10M9 4l4 4-4 4',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.600M13 2v3h-3',
  edit: 'M3 13h10M5 10l6.500-6.500 1.500 1.500L6.500 11.500 5 12z',
  newFolder:
    'M13 7V6a1.500 1.500 0 0 0-1.500-1.500H8L6.500 3h-3A1.500 1.500 0 0 0 2 4.500v7A1.500 1.500 0 0 0 3.500 13H8M12 9.500v5M9.500 12h5',
  copy: 'M6 6h7v7H6zM3.500 10H3V3h7v.500',
  move: 'M2 8h8M7 5l3 3-3 3M9 3h4v10H9',
  trash: 'M3 4.500h10M6 4.500V3h4v1.500M4.500 4.500l.5 8.500h6l.5-8.500M7 7v3.500M9 7v3.500',
  add: 'M8 3v10M3 8h10',
  close: 'm4 4 8 8m0-8-8 8',
  star: 'm8 2 1.800 3.800 4.200.5-3.100 2.900.8 4.200L8 11.300l-3.700 2.100.8-4.200L2 6.300l4.200-.5z',
  settings: 'M2 5h6m4 0h2M2 11h2m4 0h6M10 3.500v3M6 9.500v3',
} as const

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

export function Logo() {
  return (
    <svg width="22" height="20" viewBox="0 0 22 20" aria-hidden="true">
      <rect className="logo-back" x="1" y="1" width="13" height="15" rx="3" />
      <path
        className="logo-front"
        d="M7 9a3 3 0 0 1 3-3h2.200l1.500-1.300A3 3 0 0 1 15.600 4H18a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3z"
      />
    </svg>
  )
}

const TINTS: Record<string, string> = {
  pdf: 'red',
  key: 'blue',
  numbers: 'green',
  xlsx: 'green',
  csv: 'green',
  mov: 'purple',
  mp4: 'purple',
  mp3: 'purple',
  png: 'amber',
  jpg: 'amber',
  jpeg: 'amber',
  heic: 'amber',
  svg: 'amber',
}

export function FileIcon({ entry }: { entry: Entry }) {
  if (entry.kind === 'folder') {
    return (
      <svg width="20" height="17" viewBox="0 0 20 17" aria-hidden="true">
        <path
          className="folder-back"
          d="M1 4a2.500 2.500 0 0 1 2.500-2.500H7L9 4h7.500A2.500 2.500 0 0 1 19 6.500V13a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 1 13z"
        />
        <path
          className="folder-front"
          d="M1 7.500h18V13a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 1 13z"
        />
      </svg>
    )
  }
  const extension = entry.name.split('.').pop()?.toLowerCase() ?? ''
  return (
    <svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true">
      <path className="paper" d="M4.500 1.500h7l4 4v11h-11z" />
      <path className="paper-fold" d="M11.500 1.500v4h4" />
      <path className={`tint ${TINTS[extension] ?? ''}`} d="M7 10h6v3.500H7z" />
    </svg>
  )
}
