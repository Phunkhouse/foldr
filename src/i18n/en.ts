import type { CopyEvent } from '../api'

type Step = Extract<CopyEvent, { type: 'progress' }>['step']
const count = (n: number) => n.toLocaleString('en-GB')
const items = (n: number) => `${count(n)} ${n === 1 ? 'item' : 'items'}`

export const en = {
  locale: 'en-GB',
  today: 'Today',
  yesterday: 'Yesterday',
  leftPane: 'Left pane',
  rightPane: 'Right pane',
  paneWidth: 'Pane width',
  files: 'Files',
  items,
  selected: (chosen: number, total: number) => `${count(chosen)} of ${count(total)} selected`,
  loading: 'Loading…',
  unavailable: 'Folder unavailable',
  back: 'Back',
  forward: 'Forward',
  parent: 'Parent folder',
  refresh: 'Refresh',
  chooseDisk: 'Choose a disk',
  editPath: 'Go to path',
  fullPath: 'Full folder path',
  name: 'Name',
  size: 'Size',
  modified: 'Modified',
  opened: 'Last opened',
  created: 'Created',
  added: 'Added',
  tags: 'Tags',
  sort: 'Sort',
  sortHeading: 'Sort by',
  /** The usual order first, then the reverse. */
  orders: {
    text: ['A to Z', 'Z to A'] as [string, string],
    size: ['Largest first', 'Smallest first'] as [string, string],
    date: ['Newest first', 'Oldest first'] as [string, string],
  },
  sortBy: (column: string, state: 'none' | 'up' | 'down') =>
    `Sort by ${column}${{ none: '', up: ', ascending', down: ', descending' }[state]}`,
  kinds: { folder: 'folder', package: 'package', file: 'file' },
  link: 'link',
  emptyFolder: 'This folder is empty',
  onlyHidden: 'This folder contains only hidden items',
  retry: 'Try again',
  moveToTrash: 'Move to Trash',
  trashed: (n: number) => `Moved ${items(n)} to the Trash.`,
  notTrashed: (name: string, reason: string) => `Problem moving “${name}” to the Trash. ${reason}`,
  someNotTrashed: (failed: number, total: number, name: string, reason: string) =>
    `Problem moving ${count(failed)} of ${items(total)} to the Trash, including “${name}”. ${reason}`,
  copyTo: (folder: string) => `Copy to ${folder}`,
  moveTo: (folder: string) => `Move to ${folder}`,
  tabs: 'Tabs',
  newTab: 'New tab',
  closeTab: 'Close tab',
  quoted: (name: string) => `“${name}”`,
  dropCopy: (what: string, folder: string) => `Copy ${what} to ${folder}`,
  dropMove: (what: string, folder: string) => `Move ${what} to ${folder}`,
  dropCopyHint: 'Hold ⌘ to move',
  dropMoveHint: 'Release ⌘ to copy',
  dropProblems: {
    same: 'Already in this folder',
    itself: 'A folder can’t go inside itself',
    unavailable: 'This folder isn’t available',
  },
  readyToPaste: (n: number) =>
    `${items(n)} on the clipboard. Press ⌘V to copy ${n === 1 ? 'it' : 'them'} into a folder, or ⌥⌘V to move ${n === 1 ? 'it' : 'them'}.`,
  working: (name: string, item: number, total: number, step: Step) => {
    const verb = {
      copying: 'Copying',
      compressing: 'Creating',
      extracting: 'Extracting',
      checking: 'Checking',
      publishing: 'Checking',
      removing: 'Removing original of',
    }
    return `${verb[step]} “${name}”${total > 1 ? ` (${count(item)} of ${count(total)})` : ''}`
  },
  preparing: {
    copy: 'Preparing to copy…',
    move: 'Preparing to move…',
    duplicate: 'Preparing to duplicate…',
    compress: 'Preparing to compress…',
    extract: 'Preparing to extract…',
  },
  cancel: 'Cancel',
  skip: 'Skip',
  keepBoth: 'Keep both',
  namesTaken: 'Names already used',
  nameTakenIn: (name: string, folder: string) => `“${name}” is already in ${folder}.`,
  namesTakenIn: (taken: number, total: number, name: string, folder: string) =>
    `${count(taken)} of ${items(total)}, including “${name}”, ${taken === 1 ? 'is' : 'are'} already in ${folder}.`,
  nothingReplaced: 'Nothing will be replaced.',
  reports: {
    copy: {
      done: (n: number, folder: string, _: string) => `Copied ${items(n)} to ${folder}.`,
      stopped: (n: number, total: number) => `Copying was canceled. ${count(n)} of ${items(total)} copied.`,
      problem: (name: string, reason: string) => `Problem copying “${name}”. ${reason}`,
      problems: (failed: number, total: number, name: string, reason: string) =>
        `Problem copying ${count(failed)} of ${items(total)}, including “${name}”. ${reason}`,
    },
    move: {
      done: (n: number, folder: string, _: string) => `Moved ${items(n)} to ${folder}.`,
      stopped: (n: number, total: number) => `Moving was canceled. ${count(n)} of ${items(total)} moved.`,
      problem: (name: string, reason: string) => `Problem moving “${name}”. ${reason}`,
      problems: (failed: number, total: number, name: string, reason: string) =>
        `Problem moving ${count(failed)} of ${items(total)}, including “${name}”. ${reason}`,
    },
    duplicate: {
      done: (n: number, _: string, name: string) =>
        n === 1 ? `Created “${name}”.` : `Duplicated ${items(n)}.`,
      stopped: (n: number, total: number) =>
        `Duplicating was canceled. ${count(n)} of ${items(total)} duplicated.`,
      problem: (name: string, reason: string) => `Problem duplicating “${name}”. ${reason}`,
      problems: (failed: number, total: number, name: string, reason: string) =>
        `Problem duplicating ${count(failed)} of ${items(total)}, including “${name}”. ${reason}`,
    },
    compress: {
      done: (_: number, __: string, name: string) => `Created “${name}”.`,
      stopped: () => 'Compressing was canceled. No archive was created.',
      problem: (name: string, reason: string) => `Problem creating “${name}”. ${reason}`,
      problems: (_: number, __: number, name: string, reason: string) =>
        `Problem creating “${name}”. ${reason}`,
    },
    extract: {
      done: (_: number, __: string, name: string) => `Extracted “${name}”.`,
      stopped: () => 'Extracting was canceled. Nothing was extracted.',
      problem: (name: string, reason: string) => `Problem extracting “${name}”. ${reason}`,
      problems: (_: number, __: number, name: string, reason: string) =>
        `Problem extracting “${name}”. ${reason}`,
    },
  },
  archiveDetailsLost: 'Zip archives can’t keep some details, such as tags. The originals still have them.',
  extractDetailsLost: 'Some details, such as tags, weren’t extracted. The archive still has them.',
  originalKept: (n: number, name: string, folder: string, reason: string) =>
    `${n === 1 ? `“${name}” was` : `${items(n)}, including “${name}”, were`} copied to ${folder}, but the original stayed in its place. ${reason}`,
  partlyRemoved: 'Some of the original’s contents were already removed. They are all in the copy.',
  originalAside:
    'An original, or a part of it, is in a hidden folder beside its old place. Foldr will ask about it when it next opens.',
  copySkipped: (n: number) => `Skipped ${items(n)}.`,
  copyNotStarted: (n: number) => `Not started: ${items(n)}.`,
  copyDetailsLost: 'Some details, such as tags or permissions, couldn’t be copied.',
  copyLeftover:
    'A hidden folder with an unfinished copy may be left there. Foldr will check when it next opens.',
  unfinished: (folders: string[]) =>
    `Foldr stopped during a copy and left an unfinished copy in a hidden folder in ${folders.join(' and ')}. The originals weren’t changed.`,
  originalsLeft: (folders: string[]) =>
    `Foldr didn’t finish removing an original after moving it. What’s left of it is in a hidden folder in ${folders.join(' and ')}. The new copy was checked before that.`,
  keep: 'Keep',
  unfinishedTrashed: 'What was left is in the Trash.',
  newFolder: 'New folder',
  newFolderName: 'New folder name',
  create: 'Create',
  newNameFor: (name: string) => `New name for ${name}`,
  nowHidden: (name: string) => `“${name}” is hidden, because its name starts with a dot.`,
  otherPath: 'Enter another path',
  pairsUnchanged: 'Your saved pairs haven’t changed.',
  sidebar: 'Places',
  showSidebarNames: 'Show sidebar names',
  foldSidebar: 'Fold sidebar to icons',
  pairs: 'Pairs',
  favorites: 'Favorites',
  locations: 'Locations',
  home: 'Home',
  freeSpace: (size: string) => `${size} free`,
  otherPaneHint: '⌥ click opens it in the other pane',
  pin: (name: string) => `Add “${name}” to Favorites`,
  alreadyInSidebar: (name: string) => `“${name}” is already in the sidebar`,
  unpin: (name: string) => `Remove “${name}” from Favorites`,
  eject: (name: string) => `Eject “${name}”`,
  ejected: (names: string[]) => {
    const all = names.map((name) => `“${name}”`)
    return `You can unplug ${new Intl.ListFormat('en-GB').format(all)} now.`
  },
  open: 'Open',
  openInNewTab: 'Open in new tab',
  openInOtherPane: 'Open in other pane',
  openWith: 'Open with',
  defaultApp: 'default',
  otherApp: 'Other…',
  chooseApp: (name: string) => `Choose an app to open “${name}”.`,
  share: 'Share…',
  getInfo: 'Get info',
  infoAbout: (name: string) => `Info about “${name}”`,
  closeInfo: 'Close info',
  kind: 'Kind',
  /** macOS names the types in English here. The extension is a replacement for other languages. */
  kindOf: (kind: 'folder' | 'package' | 'file', typeName: string | null, extension: string) =>
    kind === 'folder' ? 'Folder' : (typeName ?? (extension ? `${extension} file` : 'File')),
  where: 'Where',
  showInFinder: 'Show in Finder',
  addToFavorites: 'Add to Favorites',
  removeFromFavorites: 'Remove from Favorites',
  rename: 'Rename',
  compress: (name: string) => `Compress “${name}”`,
  compressAll: (n: number) => `Compress ${items(n)}`,
  /** The name of an archive with several items, without “.zip”. */
  archiveName: 'Archive',
  extract: 'Extract',
  duplicate: 'Duplicate',
  copy: 'Copy',
  paste: 'Paste',
  pasteInto: (folder: string) => `Paste into “${folder}”`,
  copyPath: 'Copy path',
  pathFormats: {
    terminal: 'For Terminal',
    full: 'Full path',
    url: 'URL',
    name: 'Name',
    windows: 'Windows',
  },
  pathCopied: 'Copied to the clipboard.',
  ejectDisk: 'Eject',
  replacePair: 'Replace with open folders',
  pairReplaced: (name: string, left: string, right: string) => `“${name}” now opens ${left} and ${right}.`,
  removePair: 'Remove pair',
  pairRemoved: (name: string) => `“${name}” removed. Its folders and files are still there.`,
  savedPairs: 'Saved pairs',
  managePairs: 'Save and manage pairs',
  newPair: 'New pair name',
  save: 'Save',
  willSave: (left: string, right: string) => `Saves ${left} + ${right}.`,
  pairName: (name: string) => `Name of the ${name} pair`,
  moveEarlier: (name: string) => `Move ${name} earlier`,
  moveLater: (name: string) => `Move ${name} later`,
  deleteLabel: (name: string) => `Delete ${name}`,
  delete: 'Delete',
  confirmDelete: 'Confirm delete',
  deleteNote: 'Deleting a pair doesn’t delete its folders or files.',
  pairSaved: (name: string) => `“${name}” saved.`,
  settings: 'Settings',
  appearance: 'Appearance',
  themes: { system: 'System', light: 'Light', dark: 'Dark' },
  language: 'Language',
  showHidden: 'Show hidden files',
  closeMessage: 'Close message',
  errors: {
    notFound: 'This folder doesn’t exist. It may have been moved, renamed or deleted.',
    noAccess:
      'Foldr doesn’t have permission to open this. Check the item’s permissions, and Files & Folders in System Settings.',
    notFolder: 'This path leads to a file. Enter a folder path.',
    diskOff: (disk: string) => `“${disk}” isn’t connected. Connect the disk and try again.`,
    invalidPath: 'Enter a full path that starts with / or ~/.',
    changed: 'This item has changed or no longer exists. The list has been refreshed.',
    openFailed: 'macOS couldn’t open this file. There may be no app for this file type.',
    nameRequired: 'Enter a name.',
    nameInvalid: 'This name can’t be used here. For example, a name can’t contain “/”.',
    nameTooLong: 'This name is too long.',
    nameTaken: 'This folder already has an item with this name. Choose another one.',
    notAllowed:
      'macOS didn’t allow this change. The item may be locked, or you may not have permission to change this folder.',
    readOnly: 'This disk is read-only, so nothing was changed.',
    renameUnsupported:
      'Foldr can’t safely rename items on this disk, so nothing was changed. exFAT and FAT disks have this limit.',
    nothingToPaste: 'There are no files on the clipboard. Copy some in Foldr or Finder first.',
    clipboardFailed: 'Foldr couldn’t use the clipboard. Try again.',
    ejectFailed:
      'macOS couldn’t eject the disk, so don’t unplug it yet. An app may still be using it, or another disk on the same device. Close its files and try again.',
    pathNotSupported: 'Foldr can’t save this folder because its path contains unsupported characters.',
    saveFailed: 'Foldr couldn’t save its settings. Check that your startup disk has free space.',
    settingsLocked:
      'Foldr didn’t save this change because its settings can’t be read safely or come from a newer version.',
    trashUnsupported: 'This disk doesn’t have a Trash. Foldr didn’t delete anything.',
    trashFailed: 'macOS couldn’t use the Trash. Foldr didn’t delete anything.',
    whereUnknown: 'It’s no longer in this folder, but macOS didn’t say where it is. Check the Trash.',
    cancelled: 'It was canceled.',
    busy: 'Foldr is still working with other items. Wait until it finishes.',
    diskFull: 'There isn’t enough space on this disk.',
    intoItself: 'A folder can’t be copied or moved into itself.',
    specialItem: 'It is or contains something that can’t be copied, such as a pipe or socket.',
    diskInside: 'Another disk is connected inside this folder. Copy or move that disk’s contents separately.',
    copyUnsupported:
      'Foldr can’t safely copy to this disk, so nothing was changed. exFAT and FAT disks have this limit.',
    moveUnsupported:
      'Foldr can’t safely move items to or from this disk, so nothing was changed. exFAT and FAT disks have this limit.',
    sameFolder: 'This is the same folder, so there’s nothing to move.',
    detailsLost: 'The other disk can’t keep its tags, dates or other details. Copy it instead.',
    namesClash: 'It contains names that this disk treats as the same, such as “a” and “A”.',
    copyDiffers: 'The copy didn’t match the original, so Foldr removed it. Try again.',
    archiveDamaged: 'This isn’t a complete zip archive, or it’s damaged. Nothing was extracted.',
    archiveUnsupported:
      'Foldr can’t extract archives that have a password or use a special format. Open it in another app.',
    archiveUnsafe:
      'This archive tries to put files outside its folder, which could be dangerous. Nothing was extracted.',
    internal: 'Something unexpected went wrong. Try again.',
  },
  notices: {
    recovered: (file: string) =>
      `${file} was damaged, so Foldr restored the last backup. Recent changes may be missing. A copy of the damaged file was kept if one was found.`,
    reset: (file: string) =>
      `${file} was damaged and had no usable backup, so Foldr started with default settings. A copy of the damaged file was kept if one was found.`,
    locked: (file: string) =>
      `${file} can’t be read safely or comes from a newer Foldr version. Foldr won’t overwrite it, so changes saved there won’t be kept.`,
  },
  access: {
    section: 'File access',
    title: 'Give Foldr access once',
    lead: 'Turn on Full Disk Access for Foldr, so macOS doesn’t need to ask about each protected folder.',
    lostTitle: 'Foldr needs access again',
    lostLead:
      'Full Disk Access was on before, but now it seems to be off. This can happen if you turn it off or after an update.',
    steps: [
      'Click Open System Settings. If needed, choose Full Disk Access.',
      'Foldr probably won’t be in the list yet. Click + below the list, open Applications and choose Foldr. If it’s already there, turn it on. macOS may ask for your password.',
      'If macOS asks, quit and reopen Foldr.',
    ],
    riskTitle: 'This gives Foldr access to a lot of data',
    risk: 'It includes data from Mail, Messages, Safari and Time Machine backups. macOS won’t ask before Foldr reads or changes this data. You can turn access off at any time.',
    narrow:
      'On macOS 27.3 or later, you may be able to choose specific folders instead. If you do, Foldr may still say that Full Disk Access is off.',
    openSettings: 'Open System Settings',
    showApp: 'Show Foldr in Finder',
    check: 'Check again',
    notNow: 'Not now',
    stillOff: 'Full Disk Access still seems to be off. If you’ve just turned it on, quit and reopen Foldr.',
    unknown: 'Foldr can’t tell whether Full Disk Access is on. You can still continue by choosing Not now.',
    states: {
      on: 'Full Disk Access is on.',
      off: 'Full Disk Access is off.',
      unknown: 'Foldr can’t tell whether Full Disk Access is on.',
    },
  },
  startFailed: 'Foldr couldn’t start. Quit and open it again.',
}

export type Dict = typeof en
