import type { Entry } from './api'

/** Unknown types have no picture in their icon. */
export type FileType =
  | 'folder'
  | 'app'
  | 'pdf'
  | 'slides'
  | 'sheet'
  | 'image'
  | 'video'
  | 'audio'
  | 'text'
  | 'archive'
  | 'code'
  | 'unknown'

/** Rust makes previews of the PDFs, images and videos (`PREVIEWS` in `browse.rs`). A test compares the lists. */
export const EXTENSIONS: Partial<Record<FileType, string>> = {
  pdf: 'pdf',
  slides: 'key ppt pptx odp',
  sheet: 'numbers xls xlsx xlsm ods csv tsv',
  image: 'png jpg jpeg heic heif gif webp avif svg tif tiff bmp ico icns psd raw dng cr2 cr3 nef arw',
  video: 'mov mp4 m4v mkv avi webm mpg mpeg wmv',
  audio: 'mp3 m4a wav aif aiff flac aac ogg opus wma mid midi',
  text: 'txt md rtf rtfd log doc docx pages odt tex',
  archive: 'zip tar gz tgz bz2 xz zst 7z rar dmg iso',
  code: 'html htm css scss js jsx mjs cjs ts tsx json xml yaml yml toml sh zsh bash py rb rs go java kt swift c h cc cpp hpp m mm cs php sql vue svelte lua',
}

const TYPES = new Map(
  Object.entries(EXTENSIONS).flatMap(([type, list]) =>
    list.split(' ').map((extension) => [extension, type as FileType] as const),
  ),
)

/**
 * The name is enough for an icon. Asking macOS for the type, as grouping by kind does,
 * would slow down every list.
 */
export function fileType({ name, kind, icon }: Pick<Entry, 'name' | 'kind' | 'icon'>): FileType {
  if (kind === 'folder') return 'folder'
  // A link to an app can have any name.
  if (icon) return 'app'
  const dot = name.lastIndexOf('.')
  // A name like ".zip" is a hidden file without an extension.
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  return TYPES.get(extension) ?? 'unknown'
}
