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
  sortBy: (column: string, state: 'none' | 'up' | 'down') =>
    `Sort by ${column}${{ none: '', up: ', ascending', down: ', descending' }[state]}`,
  kinds: { folder: 'folder', package: 'package', file: 'file' },
  link: 'link',
  emptyFolder: 'This folder is empty',
  onlyHidden: 'This folder contains only hidden items',
  retry: 'Try again',
  otherPath: 'Enter another path',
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
    pathNotSupported: 'Foldr can’t save this folder because its path contains unsupported characters.',
    saveFailed: 'Foldr couldn’t save its settings. Check that your startup disk has free space.',
    settingsLocked:
      'Foldr didn’t save this change because its settings can’t be read safely or come from a newer version.',
    internal: 'Something unexpected went wrong. Try again.',
  },
  startFailed: 'Foldr couldn’t start. Quit and open it again.',
}

export type Dict = typeof en
