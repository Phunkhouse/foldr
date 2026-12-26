import { createContext, useContext } from 'react'
import type { AppError, CopyReport, Language, Notice } from '../api'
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

/** Everything that happened, starting with what was copied. */
export function copyText(t: Dict, report: CopyReport, folder: string): string {
  const { copied, skipped, failed, notStarted, cancelled } = report
  const total = copied.length + skipped + failed.length + notStarted
  const [first] = failed
  const reason = first && errorText(t, first.error)
  return [
    cancelled ? t.copyStopped(copied.length, total) : copied.length && t.copied(copied.length, folder),
    skipped && t.copySkipped(skipped),
    first &&
      (failed.length === 1
        ? t.notCopied(first.name, reason ?? '')
        : t.someNotCopied(failed.length, total, first.name, reason ?? '')),
    !cancelled && notStarted && t.copyNotStarted(notStarted),
    report.detailsLost && t.copyDetailsLost,
    report.leftover && t.copyLeftover,
  ]
    .filter(Boolean)
    .join(' ')
}
