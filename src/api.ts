import { Channel, invoke } from '@tauri-apps/api/core'

export type Kind = 'folder' | 'package' | 'file'
export type Entry = {
  id: number
  name: string
  kind: Kind
  link: boolean
  hidden: boolean
  size: number | null
  modified: number | null
  /** What the list is sorted by, if it's not above: a date, the kind or the tags. Null if the item has none. */
  detail: number | string | Tag[] | null
  /** The same for grouping, but the kind is a general one. */
  group: number | string | Tag[] | null
  /** Only for apps. It changes when the app does, so its icon must be loaded again. */
  icon: string | null
  /** The same for images, PDFs and videos, which can have a preview. */
  preview: string | null
  /** The file's contents are only in iCloud or another cloud. */
  away: boolean
}
/** Red, green, blue and alpha for each pixel. */
export type Picture = { width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> }
export type Crumb = { id: number; name: string }
/** The path is only for display. Use the ID in commands. */
export type Place = { id: number; name: string; path: string; crumbs: Crumb[] }
export type Spot =
  | 'home'
  | 'desktop'
  | 'documents'
  | 'downloads'
  | 'pictures'
  | 'applications'
  | 'folder'
  | 'cloud'
  | 'disk'
/** A place in the sidebar. Only disks have free space, in bytes. */
export type Shortcut = { place: Place; spot: Spot; free: number | null; ejectable: boolean }
export type Places = { favorites: Shortcut[]; locations: Shortcut[] }
export type SortKey = 'name' | 'size' | 'kind' | 'modified' | 'opened' | 'created' | 'added' | 'tags'
/** `color` is Finder's number, from 1 to 7, or 0 for none. */
export type Tag = { name: string; color: number }
export type GroupKey = Exclude<SortKey, 'name'>
/** Without `group`, the list isn't grouped. */
export type Sort = { key: SortKey; descending: boolean; group?: GroupKey }
export type Theme = 'system' | 'light' | 'dark'
export type Language = 'en' | 'cs'
/** What the settings window changes. */
export type Choices = { theme: Theme; language: Language; showHidden: boolean }
export type Prefs = Choices & { sidebarFolded: boolean }
/** The names of a pair's icon and color, or nothing for the usual ones. They can be unknown to this version. */
export type Look = { icon?: string | null; color?: string | null }
export type Pair = { id: string; name: string } & Look
export type Notice = { code: 'recovered' | 'reset' | 'locked'; file: string }
export type Two<T> = [T, T]
/** A point in the window. */
export type Point = { x: number; y: number }
export type Access = 'on' | 'off' | 'unknown'
export type AccessIntro = 'first' | 'lost'
/** What a pane had open. Every pane has at least one tab. */
export type PaneStart = {
  activeTab: number
  /** Without `thumbnails`, the tab shows the list. `size` is how wide its thumbnails are. */
  tabs: { place: Place; sort: Sort; thumbnails?: boolean; size?: number }[]
}
export type Start = {
  pairs: Pair[]
  prefs: Prefs
  activePane: number
  split: number
  panes: Two<PaneStart>
  notices: Notice[]
  /** Null if the access screen isn't needed. */
  accessIntro: AccessIntro | null
  /** Folders where earlier copies left something behind. The paths are only for display. */
  unfinished: string[]
  /** Folders where an original is still in a hidden folder after a move. */
  originals: string[]
}
export type View = {
  activePane: number
  split: number
  panes: Two<{
    activeTab: number
    tabs: { place: number; sort: Sort; thumbnails?: boolean; size?: number }[]
  }>
}
export type Opened = { type: 'folder'; place: Place } | { type: 'file' }

const CODES = [
  'notFound',
  'noAccess',
  'notFolder',
  'diskOff',
  'invalidPath',
  'changed',
  'openFailed',
  'nameRequired',
  'nameInvalid',
  'nameTooLong',
  'nameTaken',
  'notAllowed',
  'readOnly',
  'renameUnsupported',
  'trashUnsupported',
  'trashFailed',
  'finderDenied',
  'finderWaiting',
  'whereUnknown',
  'cancelled',
  'busy',
  'diskFull',
  'intoItself',
  'specialItem',
  'diskInside',
  'copyUnsupported',
  'moveUnsupported',
  'sameFolder',
  'detailsLost',
  'namesClash',
  'copyDiffers',
  'archiveDamaged',
  'archiveUnsupported',
  'archiveUnsafe',
  'nothingToPaste',
  'clipboardFailed',
  'ejectFailed',
  'pathNotSupported',
  'saveFailed',
  'settingsLocked',
  'internal',
] as const
export type AppError = { code: (typeof CODES)[number]; detail?: string }

/** Rust sends errors as objects. Anything else is an unexpected error. */
export function toError(error: unknown): AppError {
  const code = (error as AppError | null)?.code
  return code && CODES.includes(code) ? (error as AppError) : { code: 'internal', detail: String(error) }
}

export const start = () => invoke<Start>('start')

/** Counts folder requests, so Rust knows which is newest. Starts from the time, so it also grows after a reload. */
let requests = Date.now()

/** Load a whole folder, with the details its sorting and grouping need. Rust sends it in parts so large folders don't block the UI. */
export async function listFolder(slot: number, place: number, { key, group }: Sort): Promise<Entry[]> {
  const entries: Entry[] = []
  const onBatch = new Channel<{ entries: Entry[]; done: boolean }>()
  const received = new Promise<void>((resolve) => {
    onBatch.onmessage = (batch) => {
      entries.push(...batch.entries)
      if (batch.done) resolve()
    }
  })
  await invoke('list_folder', { slot, place, request: ++requests, sort: key, group: group ?? null, onBatch })
  await received
  return entries
}

/**
 * A listed app's icon, or a preview of a listed file. `size` is the width of a thumbnail. Without it, the picture is
 * for the list.
 */
export async function picture(entry: number, size: number | null): Promise<Picture> {
  const bytes = await invoke<ArrayBuffer>('picture', { entry, size })
  const start = new DataView(bytes)
  const [width, height] = [start.getUint32(0, true), start.getUint32(4, true)]
  const pixels = new Uint8ClampedArray(bytes, 8)
  // Drawing any other length would fail.
  if (!pixels.length || pixels.length !== width * height * 4) throw new Error('wrong picture size')
  return { width, height, pixels }
}
export const openEntry = (entry: number) => invoke<Opened>('open_entry', { entry })
export const goToPath = (text: string) => invoke<Place>('go_to_path', { text })
export const listVolumes = () => invoke<Place[]>('list_volumes')
export const listPlaces = () => invoke<Places>('list_places')
/** Adds a folder to the favorites, or removes one. Both return the new lists. */
export const pinFolder = (place: number) => save<Places>('pin_folder', { place })
export const unpinFolder = (place: number) => save<Places>('unpin_folder', { place })
/** Returns every disk that was ejected with it, because one device can have several. */
export const ejectDisk = (place: number) => invoke<{ disks: Place[]; home: Place }>('eject_disk', { place })
/** Tells when a disk connects or disconnects. */
export function watchDisks(changed: () => void) {
  const onChange = new Channel<null>()
  onChange.onmessage = changed
  return invoke<void>('watch_disks', { onChange })
}
export const createFolder = (place: number, name: string) => invoke<void>('create_folder', { place, name })
/** Returns the items that weren't moved, and why. */
export const trashEntries = (entries: number[]) =>
  invoke<{ entry: number; error: AppError }[]>('trash_entries', { entries })

/** Everything that shows progress and can be canceled. Only one runs at a time. */
export type Job = 'copy' | 'move' | 'duplicate' | 'compress' | 'extract'
export type CopyAnswer = 'skip' | 'keepBoth'
export type CopyEvent =
  | {
      type: 'progress'
      name: string
      item: number
      items: number
      step: 'copying' | 'compressing' | 'extracting' | 'checking' | 'publishing' | 'removing'
      done: number
      total: number
    }
  | { type: 'conflict'; name: string; count: number; items: number }
export type CopyReport = {
  /** Names of the finished items in the new folder. */
  copied: string[]
  skipped: number
  failed: { name: string; error: AppError }[]
  notStarted: number
  cancelled: boolean
  detailsLost: boolean
  leftover: boolean
  /** Items that were copied instead of moved, because the original couldn't be removed. */
  kept: { name: string; error: AppError }[]
  partlyRemoved: boolean
  /** An original, or a part of it, is in a hidden folder beside its old place. */
  aside: boolean
}
/** Finishes when every item is done. If names are taken, it waits for `answerCopy`. */
export function copyEntries(
  entries: number[],
  place: number,
  moving: boolean,
  onNews: (event: CopyEvent) => void,
  /** A folder listed in a pane, to use instead of `place`. */
  inside: number | null = null,
) {
  const onEvent = new Channel<CopyEvent>()
  onEvent.onmessage = onNews
  return invoke<CopyReport>('copy_entries', { entries, place, inside, moving, onEvent })
}
/** Copies or moves the files on the clipboard into a folder. Only Rust sees where they come from. */
export function pasteEntries(place: number, moving: boolean, onNews: (event: CopyEvent) => void) {
  const onEvent = new Channel<CopyEvent>()
  onEvent.onmessage = onNews
  return invoke<CopyReport>('paste_entries', { place, moving, onEvent })
}
const jobBeside = (command: string, args: Record<string, unknown>, onNews: (event: CopyEvent) => void) => {
  const onEvent = new Channel<CopyEvent>()
  onEvent.onmessage = onNews
  return invoke<CopyReport>(command, { ...args, onEvent })
}
/** These add the new items beside the old ones, under free names. */
export const duplicateEntries = (entries: number[], onNews: (event: CopyEvent) => void) =>
  jobBeside('duplicate_entries', { entries }, onNews)
/** The name is for an archive of several items. One item gives its own name to the archive. */
export const compressEntries = (entries: number[], name: string, onNews: (event: CopyEvent) => void) =>
  jobBeside('compress_entries', { entries, name }, onNews)
export const extractEntry = (entry: number, onNews: (event: CopyEvent) => void) =>
  jobBeside('extract_entry', { entry }, onNews)
export const copyToClipboard = (entries: number[]) => invoke<void>('copy_to_clipboard', { entries })
export type PathFormat = 'terminal' | 'full' | 'url' | 'name' | 'windows'
/** Copies paths as text. Without entries, it's the path of the open folder. */
export const copyPath = (entries: number[], place: number, format: PathFormat) =>
  invoke<void>('copy_path', { entries, place, format })
/** The shortcut shown beside a menu item. */
export type MenuKey =
  | 'open'
  | 'copyTo'
  | 'moveTo'
  | 'trash'
  | 'info'
  | 'rename'
  | 'duplicate'
  | 'copy'
  | 'paste'
  | 'newFolder'
  /** It has an icon but no shortcut. */
  | 'share'
/** Opens a submenu with the apps that can open this item. */
export type OpenWith = { entry: number; defaultText: string; otherText: string }
export type NativeItem = {
  text: string
  key: MenuKey | null
  enabled: boolean
  needsFiles: boolean
  openWith: OpenWith | null
  /** A plain submenu. Each item is numbered like one right after this one. `line` shows a line above it. */
  submenu: { text: string; checked: boolean; line: boolean }[]
  /** Shows a check mark. */
  checked: boolean
  /** A title above the items after it. It can't be chosen. */
  heading: boolean
}
/** Finishes when the native menu closes. Returns the number of the chosen item, counted across all groups and plain submenus. */
export const showMenu = (groups: NativeItem[][], x: number, y: number) =>
  invoke<number | null>('show_menu', { groups, x, y })
/** Opens the item in the app chosen in the last menu, or asks for an app and shows this message. */
export const openWith = (message: string) => invoke<void>('open_with', { message })
/** Shows the macOS share menu at this point. */
export const shareEntries = (entries: number[], { x, y }: Point) =>
  invoke<void>('share_entries', { entries, x, y })
/** What macOS calls this kind of item, and how many items a folder shows. */
export type Info = {
  kind: Kind
  typeName: string | null
  size: number | null
  modified: number | null
  items: number | null
}
export const entryInfo = (entry: number) => invoke<Info>('entry_info', { entry })
export const placeInfo = (place: number) => invoke<Info>('place_info', { place })
/** These select the items, or a folder or disk, in Finder. */
export const showEntries = (entries: number[]) => invoke<void>('show_entries', { entries })
export const showPlace = (place: number) => invoke<void>('show_place', { place })
export const answerCopy = (answer: CopyAnswer) => invoke<void>('answer_copy', { answer })
export const cancelCopy = () => invoke<void>('cancel_copy')
export const clearUnfinished = (trash: boolean) => invoke<void>('clear_unfinished', { trash })
export const renameEntry = (entry: number, name: string) => invoke<void>('rename_entry', { entry, name })
let lastSave: Promise<unknown> = Promise.resolve()

/**
 * Rust runs commands in parallel, so an older change could be saved last.
 * Start each save only after the one before it has finished or failed.
 */
function save<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const next = lastSave.then(() => invoke<T>(command, args))
  lastSave = next.catch(() => {})
  return next
}

export const openPair = (id: string) => invoke<Two<Place>>('open_pair', { id })
export const savePair = (name: string, left: number, right: number, look: Look) =>
  save<Pair[]>('save_pair', { name, left, right, look })
/** Points a pair at two other folders. */
export const replacePair = (id: string, left: number, right: number) =>
  save<void>('replace_pair', { id, left, right })
export const renamePair = (id: string, name: string) => save<Pair[]>('rename_pair', { id, name })
export const stylePair = (id: string, look: Look) => save<Pair[]>('style_pair', { id, look })
export const deletePair = (id: string) => save<Pair[]>('delete_pair', { id })
export const movePair = (id: string, to: number) => save<Pair[]>('move_pair', { id, to })
/** Only the settings window can use these four. */
export const readPrefs = () => invoke<Choices>('read_prefs')
export const savePrefs = ({ theme, language, showHidden }: Choices) =>
  save<void>('save_prefs', { choices: { theme, language, showHidden } })
export const fitSettings = (height: number) => invoke<void>('fit_settings', { height })
export const closeSettings = () => invoke<void>('close_settings')
/** Get the settings now and after each change in the settings window. */
export const watchPrefs = (onChange: (choices: Choices) => void) =>
  invoke<void>('watch_prefs', { onChange: new Channel<Choices>(onChange) })
export const foldSidebar = (folded: boolean) => save<void>('fold_sidebar', { folded })
export const saveSession = (view: View) => save<void>('save_session', { view })

/** This is only a hint. macOS has no official way to check. */
export const accessStatus = () => invoke<Access>('access_status')
export const openAccessSettings = () => invoke<void>('open_access_settings')
export const showApp = () => invoke<void>('show_app')
export const skipAccess = () => save<void>('skip_access', {})

export function watchFolder(slot: number, place: number, changed: () => void) {
  const onChange = new Channel<null>()
  onChange.onmessage = changed
  return invoke<void>('watch_folder', { slot, place, onChange })
}
