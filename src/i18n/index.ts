import { createContext, useContext } from 'react'
import type { AppError, Language, Notice } from '../api'
import { cs } from './cs'
import { type Dict, en } from './en'

export type { Dict }
export const dictionaries: Record<Language, Dict> = { en, cs }

const Texts = createContext<Dict>(en)
export const TextsProvider = Texts.Provider
export const useTexts = () => useContext(Texts)

export function errorText(t: Dict, error: AppError): string {
  return error.code === 'diskOff' ? t.errors.diskOff(error.detail ?? '') : t.errors[error.code]
}

export const noticeText = (t: Dict, notice: Notice) => t.notices[notice.code](notice.file)
