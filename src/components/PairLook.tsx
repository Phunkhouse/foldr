import type { Look } from '../api'
import { PATHS, Shape } from './icons'

/** Settings keep these names, so an old name must stay here. */
const PAIR_PATHS = {
  panes: PATHS.pair,
  folder:
    'M2 5a1.500 1.500 0 0 1 1.500-1.500h2.700L8 5.300h4.500A1.500 1.500 0 0 1 14 6.800v4.700a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500z',
  document: PATHS.documents,
  archive:
    'M2 3h12v3.200H2zM3.200 6.200v5.500A1.300 1.300 0 0 0 4.500 13h7a1.300 1.300 0 0 0 1.300-1.300V6.200M6.500 9.200h3',
  inbox:
    'M2 9h3.300l1.200 1.900h3L10.700 9H14M2 9l2-5.800h8L14 9v2.700a1.300 1.300 0 0 1-1.300 1.300H3.300A1.300 1.300 0 0 1 2 11.700z',
  download: PATHS.downloads,
  sync: 'M2.500 7A5.600 5.600 0 0 1 12.600 4.900M12.900 2v3H9.900M13.500 9A5.600 5.600 0 0 1 3.400 11.100M3.100 14v-3h3',
  drive: PATHS.disk,
  laptop: PATHS.laptop,
  phone:
    'M5.3 2H10.7A1.3 1.3 0 0 1 12 3.3V12.7A1.3 1.3 0 0 1 10.7 14H5.3A1.3 1.3 0 0 1 4 12.7V3.3A1.3 1.3 0 0 1 5.3 2zM7.500 11.400h1',
  cloud: PATHS.cloud,
  web: 'M14 8a6 6 0 1 1-12 0a6 6 0 0 1 12 0zM2 8h12M8 2c1.900 1.700 2.700 3.700 2.700 6S9.900 12.300 8 14C6.100 12.300 5.300 10.300 5.300 8S6.100 3.700 8 2z',
  code: 'M4.700 4.700 1.700 8l3 3.300M11.300 4.700l3 3.300-3 3.300M9.200 3.200 6.800 12.800',
  terminal:
    'M3.3 3H12.7A1.3 1.3 0 0 1 14 4.3V11.7A1.3 1.3 0 0 1 12.7 13H3.3A1.3 1.3 0 0 1 2 11.7V4.3A1.3 1.3 0 0 1 3.3 3zM4.900 6.200 6.800 8l-1.900 1.800M8.900 10h2.200',
  package: 'M8 2l5.500 3v6L8 14l-5.500-3V5zM2.500 5 8 8l5.500-3M8 8v6',
  picture: PATHS.pictures,
  camera:
    'M3.300 4.500h1.900L6.300 3h3.400l1.100 1.500h1.900A1.300 1.300 0 0 1 14 5.800v5.900A1.300 1.300 0 0 1 12.700 13H3.300A1.300 1.300 0 0 1 2 11.700V5.800A1.300 1.300 0 0 1 3.300 4.500zM10.1 8.6a2.1 2.1 0 1 1-4.2 0a2.1 2.1 0 0 1 4.2 0z',
  video:
    'M3.1 4H9.1A1.3 1.3 0 0 1 10.4 5.3V10.7A1.3 1.3 0 0 1 9.1 12H3.1A1.3 1.3 0 0 1 1.8 10.7V5.3A1.3 1.3 0 0 1 3.1 4zM10.400 7.200 14.200 5v6l-3.800-2.200',
  music:
    'M6 11.700V3.800l7-1.400v8M6 11.7a1.8 1.8 0 1 1-3.6 0a1.8 1.8 0 0 1 3.6 0zM13 10.4a1.8 1.8 0 1 1-3.6 0a1.8 1.8 0 0 1 3.6 0z',
  microphone:
    'M8 2a2.200 2.200 0 0 1 2.200 2.200v3a2.200 2.200 0 0 1-4.400 0v-3A2.200 2.200 0 0 1 8 2zM3.200 7.400a4.800 4.800 0 0 0 9.600 0M8 12.200V14',
  pen: 'M2.800 13.200l.8-3.200 6.900-6.900a1.700 1.700 0 0 1 2.400 2.400L6 12.400zM9 4.700 11.300 7',
  color: 'M8 2s4.600 4.200 4.600 7.400a4.600 4.600 0 0 1-9.200 0C3.400 6.200 8 2 8 2z',
  book: 'M8 4.600C6.500 3.400 4.500 3 2 3v9c2.500 0 4.500.300 6 1.500 1.500-1.200 3.500-1.500 6-1.500V3c-2.500 0-4.500.400-6 1.600zM8 4.600v8.900',
  work: 'M3.3 5H12.7A1.3 1.3 0 0 1 14 6.3V11.7A1.3 1.3 0 0 1 12.7 13H3.3A1.3 1.3 0 0 1 2 11.7V6.3A1.3 1.3 0 0 1 3.3 5zM5.600 5V3.700a1 1 0 0 1 1-1h2.800a1 1 0 0 1 1 1V5M2 8.900h12',
  chart: 'M3.200 13V9M8 13V3M12.800 13V6.300',
  calendar:
    'M3.3 3.5H12.7A1.3 1.3 0 0 1 14 4.8V12.2A1.3 1.3 0 0 1 12.7 13.5H3.3A1.3 1.3 0 0 1 2 12.2V4.8A1.3 1.3 0 0 1 3.3 3.5zM2 7.200h12M5.300 2v2.700M10.700 2v2.700',
  receipt: 'M3.500 2h9v12l-2.250-1.600L8 14l-2.250-1.600L3.500 14zM6 5.400h4M6 8.500h4',
  mail: 'M3.3 3.5H12.7A1.3 1.3 0 0 1 14 4.8V11.2A1.3 1.3 0 0 1 12.7 12.5H3.3A1.3 1.3 0 0 1 2 11.2V4.8A1.3 1.3 0 0 1 3.3 3.5zM2.600 4.900 8 9l5.400-4.100',
  person:
    'M10.6 5a2.6 2.6 0 1 1-5.2 0a2.6 2.6 0 0 1 5.2 0zM2.800 13.700c.500-2.500 2.500-3.900 5.200-3.900s4.700 1.400 5.200 3.900',
  people:
    'M8.4 5.2a2.4 2.4 0 1 1-4.8 0a2.4 2.4 0 0 1 4.8 0zM1.500 13c.400-2.300 2-3.500 4.500-3.500s4.100 1.200 4.500 3.500M10.700 2.900a2.400 2.400 0 0 1 0 4.600M12.600 9.900c1.100.500 1.700 1.600 1.900 3.100',
  school:
    'M8 3 1.500 6.200 8 9.400l6.500-3.200zM4.200 7.700v3.500c1 1 2.300 1.500 3.800 1.500s2.800-.5 3.800-1.500V7.700',
  home: PATHS.home,
  heart: 'M8 13.300 3 8.300a3.150 3.150 0 0 1 4.450-4.450L8 4.400l.550-.550A3.150 3.150 0 0 1 13 8.300z',
  star: 'M8 1.900l1.850 3.850 4.250.550-3.100 2.950.800 4.200L8 11.400l-3.800 2.050.800-4.200L1.900 6.300l4.250-.550z',
  bookmark: 'M4 2.300h8V14L8 10.900 4 14z',
  flag: 'M3.500 14V2.500h9.300L10.700 6l2.100 3.500H3.500',
  tag: 'M2.300 3.600a1.300 1.300 0 0 1 1.300-1.300h4.200l6.200 6.200-5.500 5.500-6.200-6.200zM5.600 5.600h.01',
  mapPin:
    'M8 14.200s4.900-4.300 4.900-7.700a4.900 4.900 0 0 0-9.800 0c0 3.400 4.900 7.700 4.900 7.700zM9.5 6.5a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0z',
  shopping: 'M1.700 2.700h1.900l1.700 7.100h6.800l1.600-5H4.200M6.300 13h.01M11.200 13h.01',
  game: 'M5.200 4.300h5.600a3.700 3.700 0 0 1 3.600 4.500l-.450 2.100a1.700 1.700 0 0 1-2.900.800L10 10.500H6l-1.050 1.200a1.700 1.700 0 0 1-2.900-.8L1.600 8.800a3.700 3.700 0 0 1 3.600-4.500zM4.900 7.400h1.800M10.700 7.400h.01',
  gift: 'M2.200 5.500h11.600v3H2.200zM3.400 8.500V14h9.200V8.500M8 5.500V14M8 5.500S7.300 2 5.400 2a1.750 1.750 0 0 0 0 3.500M8 5.500S8.700 2 10.600 2a1.750 1.750 0 0 1 0 3.500',
  nature:
    'M4.300 11.500C2.500 6.500 6 2.700 13.500 2.500c.500 7-2.700 11-9.200 9zM2.500 14c1-3 2.900-5.200 5.700-6.500',
  send: 'M14 2 2 6.600l4.900 2.500L9.400 14zM14 2 6.900 9.100',
  quick: 'M9 1.900 3.300 9H8l-1 5.100L12.700 7H8z',
  tools:
    'M13.600 4.900a3.700 3.700 0 0 1-4.800 4.300l-3.500 3.500a1.400 1.400 0 0 1-2-2l3.500-3.500a3.700 3.700 0 0 1 4.300-4.800L9.100 4.400l.400 2.100 2.100.400z',
  key: 'M8 10.9a2.9 2.9 0 1 1-5.8 0a2.9 2.9 0 0 1 5.8 0zM7.200 8.800 13.500 2.500M10.700 5.300l2 2',
  lock: 'M4.3 7H11.7A1.3 1.3 0 0 1 13 8.3V12.7A1.3 1.3 0 0 1 11.7 14H4.3A1.3 1.3 0 0 1 3 12.7V8.3A1.3 1.3 0 0 1 4.3 7zM5.200 7V4.800a2.800 2.800 0 0 1 5.600 0V7',
} as const

export type PairIcon = keyof typeof PAIR_PATHS
export const PAIR_ICONS = Object.keys(PAIR_PATHS) as PairIcon[]

/** Blue is the usual color. It isn't saved. The shades are in styles.css. */
export const PAIR_COLORS = ['blue', 'teal', 'green', 'orange', 'red', 'pink', 'purple', 'gray'] as const
export type PairColor = (typeof PAIR_COLORS)[number]

/** Null if none is chosen, or if a newer version of Foldr saved a name that this one doesn't know. */
export const pairIcon = ({ icon }: Look) => PAIR_ICONS.find((name) => name === icon) ?? null
export const pairColor = ({ color }: Look) => PAIR_COLORS.find((name) => name === color) ?? 'blue'

/** “Sort downloads” becomes SD. */
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join('')

export const PairShape = ({ icon }: { icon: PairIcon }) => <Shape d={PAIR_PATHS[icon]} />

/** A pair's icon in its color. Without a chosen icon it's the initials, or the two panes if there's room for the name. */
export function PairMark({ name, look, wide }: { name: string; look: Look; wide?: boolean }) {
  const icon = pairIcon(look)
  const letters = icon || wide ? '' : initials(name)
  return (
    <span className="mark" data-color={pairColor(look)}>
      {letters ? <span className="initials">{letters}</span> : <PairShape icon={icon ?? 'panes'} />}
    </span>
  )
}
