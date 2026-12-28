import type { Entry } from '../api'

const PATHS = {
  back: 'M10 3 5 8l5 5',
  forward: 'm6 3 5 5-5 5',
  up: 'M8 13V3M4 7l4-4 4 4',
  down: 'M8 3v10M4 9l4 4 4-4',
  left: 'M13 8H3M7 4 3 8l4 4',
  right: 'M3 8h10M9 4l4 4-4 4',
  sort: 'M2.500 4h6.500M2.500 8h4.500M2.500 12h3M11.800 3.500v9M9.500 10.200l2.300 2.300 2.300-2.300',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.600M13 2v3h-3',
  edit: 'M3 13h10M5 10l6.500-6.500 1.500 1.500L6.500 11.500 5 12z',
  newFolder:
    'M13 7V6a1.500 1.500 0 0 0-1.500-1.500H8L6.500 3h-3A1.500 1.500 0 0 0 2 4.500v7A1.500 1.500 0 0 0 3.500 13H8M12 9.500v5M9.500 12h5',
  copy: 'M6 6h7v7H6zM3.500 10H3V3h7v.500',
  move: 'M2 8h8M7 5l3 3-3 3M9 3h4v10H9',
  trash: 'M3 4.500h10M6 4.500V3h4v1.500M4.500 4.500l.5 8.500h6l.5-8.500M7 7v3.500M9 7v3.500',
  add: 'M8 3v10M3 8h10',
  close: 'm4 4 8 8m0-8-8 8',
  sidebar: 'M2 3.500h12v9H2zM6 3.500v9',
  pair: 'M2 3.500h12v9H2zM8 3.500v9M4 6h2M10 6h2',
  home: 'M2.500 7.500 8 3l5.500 4.500M4 6.500V13h8V6.500M6.800 13V9.500h2.400V13',
  desktop: 'M2 3.500h12v9H2zM4.500 10.200h7',
  documents: 'M4 2h5l3.500 3.500V14H4zM9 2v3.500h3.500',
  downloads: 'M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0M8 5v5.500M5.800 8.400 8 10.600l2.200-2.200',
  pictures: 'M2 3.500h12v9H2zM2.500 11.500 6 8l2.500 2.500 2-2 3 3M11 6h.01',
  applications: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
  folder:
    'M2 4.500A1.500 1.500 0 0 1 3.500 3h3L8 4.500h4.500A1.500 1.500 0 0 1 14 6v5.500a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500z',
  eject: 'M8 4 3.500 9h9zM3.500 11.800h9',
  cloud: 'M4.800 12.500a2.800 2.800 0 0 1-.3-5.600 3.600 3.600 0 0 1 7-.3 3 3 0 0 1 0 5.900z',
  disk: 'M4.500 3.500h7L14 9v3.500H2V9zM2 9h12M11.800 10.800h.01',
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
