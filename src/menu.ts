import type { MouseEvent } from 'react'
import * as api from './api'

export type MenuItem = {
  text: string
  key?: api.MenuKey
  /** Dimmed, because it can't be used now. */
  off?: boolean
  /** Dimmed unless files are on the clipboard. */
  needsFiles?: boolean
  openWith?: api.OpenWith
  /** Opens a submenu with these items, and then `run` isn't used. */
  submenu?: { text: string; run: () => void }[]
  run?: () => void
}
/** Items in the same group are shown together. Empty groups and items are left out. */
export type MenuGroups = (MenuItem | false | null | undefined)[][]
/** Finishes when the menu closes. */
export type OpenMenu = (e: MouseEvent, groups: MenuGroups) => Promise<void>

let open = false

/** Shows a native menu at the pointer and runs the chosen item. */
export async function showMenu(e: MouseEvent, groups: MenuGroups) {
  e.preventDefault()
  if (open) return
  const shown = groups.map((g) => g.filter((i) => !!i)).filter((g) => g.length > 0)
  open = true
  try {
    const sent = shown.map((group) =>
      group.map(({ text, key, off, needsFiles, openWith, submenu }) => ({
        text,
        key: key ?? null,
        enabled: !off,
        needsFiles: !!needsFiles,
        openWith: openWith ?? null,
        submenu: (submenu ?? []).map((i) => i.text),
      })),
    )
    const chosen = await api.showMenu(sent, e.clientX, e.clientY)
    const all = shown.flat().flatMap((item) => [item, ...(item.submenu ?? [])])
    if (chosen !== null) all[chosen]?.run?.()
  } finally {
    open = false
  }
}

/** A long name would make the menu too wide. The end often says what kind of file it is. */
export function short(name: string) {
  const letters = [...name]
  return letters.length > 36 ? `${letters.slice(0, 22).join('')}…${letters.slice(-12).join('')}` : name
}
