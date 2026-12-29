import { useLayoutEffect, useRef } from 'react'
import type { Entry, Picture as Pixels } from '../api'
import { type FileType, fileType } from '../fileType'
import { usePicture } from '../pictures'

export const PATHS = {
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
  thumbnails:
    'M3.300 2.500h2.400a.8.8 0 0 1 .8.8v2.400a.8.8 0 0 1-.8.8H3.300a.8.8 0 0 1-.8-.8V3.300a.8.8 0 0 1 .8-.8zM10.300 2.500h2.400a.8.8 0 0 1 .8.8v2.400a.8.8 0 0 1-.8.8h-2.400a.8.8 0 0 1-.8-.8V3.300a.8.8 0 0 1 .8-.8zM3.300 9.500h2.400a.8.8 0 0 1 .8.8v2.400a.8.8 0 0 1-.8.8H3.300a.8.8 0 0 1-.8-.8v-2.400a.8.8 0 0 1 .8-.8zM10.300 9.500h2.400a.8.8 0 0 1 .8.8v2.400a.8.8 0 0 1-.8.8h-2.400a.8.8 0 0 1-.8-.8v-2.400a.8.8 0 0 1 .8-.8z',
  list: 'M6 4h7.500M6 8h7.500M6 12h7.500M2.800 4h.01M2.800 8h.01M2.800 12h.01',
  copy: 'M6 6h7v7H6zM3.500 10H3V3h7v.500',
  move: 'M2 8h8M7 5l3 3-3 3M9 3h4v10H9',
  trash: 'M3 4.500h10M6 4.500V3h4v1.500M4.500 4.500l.5 8.500h6l.5-8.500M7 7v3.500M9 7v3.500',
  add: 'M8 3v10M3 8h10',
  close: 'm4 4 8 8m0-8-8 8',
  sidebar: 'M2 3.500h12v9H2zM6 3.500v9',
  pair: 'M3.200 3h2.300a1.200 1.200 0 0 1 1.200 1.200v7.600A1.200 1.200 0 0 1 5.500 13H3.200A1.200 1.200 0 0 1 2 11.800V4.200A1.200 1.200 0 0 1 3.200 3zM10.500 3h2.300A1.200 1.200 0 0 1 14 4.200v7.600a1.200 1.200 0 0 1-1.200 1.200h-2.300a1.200 1.200 0 0 1-1.200-1.200V4.200A1.200 1.200 0 0 1 10.500 3z',
  home: 'M2 7.800 8 2.800l6 5M3.800 6.500V12a1.200 1.200 0 0 0 1.200 1.200h6a1.200 1.200 0 0 0 1.200-1.200V6.500M8 13v-3',
  desktop:
    'M3.300 2.800h9.400A1.300 1.300 0 0 1 14 4.100v5.600a1.300 1.300 0 0 1-1.300 1.300H3.300A1.300 1.300 0 0 1 2 9.700V4.100a1.300 1.300 0 0 1 1.300-1.300zM8 11v2.400M5.300 13.400h5.400',
  documents:
    'M4.700 2H9l3.700 3.700v7A1.300 1.300 0 0 1 11.400 14H4.700a1.300 1.300 0 0 1-1.300-1.300V3.300A1.300 1.300 0 0 1 4.700 2zM6 8.300h4M6 11h4',
  downloads: 'M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0M8 5v5.500M5.800 8.400 8 10.600l2.200-2.200',
  pictures:
    'M3.500 3h9A1.500 1.500 0 0 1 14 4.500v7a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500v-7A1.500 1.500 0 0 1 3.500 3zM2.300 11.300 6 7.600l5.200 5.200M10.700 6.300h.01',
  applications:
    'M3.5 2.5h2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1zM10.5 2.5h2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1zM3.5 9.5h2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1zM10.5 9.5h2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z',
  folder:
    'M2 4.500A1.500 1.500 0 0 1 3.500 3h3L8 4.500h4.500A1.500 1.500 0 0 1 14 6v5.500a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500z',
  eject: 'M8 4 3.500 9h9zM3.500 11.800h9',
  cloud: 'M4.800 12.500a2.800 2.800 0 0 1-.3-5.600 3.600 3.600 0 0 1 7-.3 3 3 0 0 1 0 5.900z',
  away: 'M8 7.500v5M6 10.700l2 2 2-2M5.200 11H4.600a2.700 2.700 0 0 1-.2-5.400 3.700 3.700 0 0 1 7.100-.2A2.850 2.850 0 0 1 11.600 11h-.8',
  laptop:
    'M4.700 3h6.600a1.400 1.400 0 0 1 1.400 1.400v5.300H3.300V4.400A1.400 1.400 0 0 1 4.700 3zM1.600 12.700h12.800',
  disk: 'M4.500 3.500h7L14 9v3.500H2V9zM2 9h12M11.800 10.800h.01',
} as const

export const Icon = ({ name }: { name: keyof typeof PATHS }) => <Shape d={PATHS[name]} />

export function Shape({ d }: { d: string }) {
  return (
    <svg className="icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} />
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

type Picture = {
  color: string
  lines?: string
  thin?: string
  shape?: string
  dots?: [number, number, number][]
}

const TEXT_LINES = 'M7 8.700h6M7 11.200h6M7 13.700h3.500'

const PICTURES: Partial<Record<FileType, Picture>> = {
  pdf: { color: 'red', lines: TEXT_LINES },
  slides: { color: 'blue', shape: 'M6.500 8.800h7v4.900h-7z' },
  sheet: { color: 'green', thin: 'M7 8.700h6v5H7zM7 11.200h6M10 8.700v5' },
  image: {
    color: 'amber',
    shape: 'M6.300 14.300 9 9.900l1.900 2.700 1-1.200 1.900 2.900z',
    dots: [[12.2, 8.7, 1.2]],
  },
  video: { color: 'purple', shape: 'M7.900 8v6.200l5.200-3.100z' },
  audio: {
    color: 'purple',
    lines: 'M9 13.200V8.200l3.800-.8v4.900',
    dots: [
      [8, 13.3, 1.4],
      [11.8, 12.4, 1.4],
    ],
  },
  text: { color: 'grey', lines: TEXT_LINES },
  archive: {
    color: 'grey',
    shape:
      'M7 2h1.700v1.700H7zM8.700 3.700h1.700v1.700H8.700zM7 5.400h1.700v1.700H7zM8.700 7.100h1.700v1.700H8.700zM7 9.700h3.400v4.300H7z',
  },
  code: { color: 'grey', lines: 'M8.300 8.700 6.500 11l1.800 2.300M11.700 8.700l1.800 2.300-1.800 2.300' },
}

function Drawing({ picture }: { picture: Pixels }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height, pixels } = picture
  useLayoutEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(pixels, width, height), 0, 0)
  }, [pixels, width, height])
  return <canvas ref={canvas} width={width} height={height} />
}

/**
 * The app's own icon or the file's preview, if it has one. `size` is the width of a thumbnail.
 * Until the picture loads, it's the icon of the type.
 */
export function FileIcon({ entry, size = null }: { entry: Entry; size?: number | null }) {
  const own = usePicture(entry, size)
  const type = fileType(entry)
  if (own) {
    return (
      <span className={entry.icon ? 'app-icon' : 'preview'} aria-hidden="true">
        <Drawing picture={own} />
        {size !== null && type === 'video' && (
          <span className="play">
            <svg width="8" height="10" viewBox="0 0 8 10" aria-hidden="true">
              <path d="M0 0v10l8-5z" />
            </svg>
          </span>
        )}
      </span>
    )
  }
  if (type === 'folder') {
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
  if (type === 'app') {
    return (
      <svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true">
        <rect className="app-tile" x="3" y="2" width="14" height="14" rx="3.6" />
        <path className="app-letter" d="M7 12.300 10 5.800l3 6.500M8.100 10.300h3.800" />
      </svg>
    )
  }
  const picture = PICTURES[type]
  return (
    <svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true">
      <path className="paper" d="M4.500 1.500h7l4 4v11h-11z" />
      <path className="paper-fold" d="M11.500 1.500v4h4" />
      {picture && (
        <g className={`picture ${picture.color}`}>
          {picture.lines && <path className="lines" d={picture.lines} />}
          {picture.thin && <path className="lines thin" d={picture.thin} />}
          {picture.shape && <path d={picture.shape} />}
          {picture.dots?.map(([x, y, r]) => (
            <circle key={x} cx={x} cy={y} r={r} />
          ))}
        </g>
      )}
    </svg>
  )
}
