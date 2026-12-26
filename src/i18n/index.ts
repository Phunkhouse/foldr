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

/** Everything that happened, starting with what was copied or moved. */
export function copyText(t: Dict, report: CopyReport, folder: string, moving = false): string {
  const { skipped, failed, notStarted, cancelled, kept } = report
  const done = report.copied.length - kept.length
  const say = moving ? t.moveReport : t.copyReport
  const total = report.copied.length + skipped + failed.length + notStarted
  const [first] = failed
  const reason = first && errorText(t, first.error)
  const [original] = kept
  return [
    cancelled ? say.stopped(done, total) : done > 0 && say.done(done, folder),
    skipped && t.copySkipped(skipped),
    first &&
      (failed.length === 1
        ? say.problem(first.name, reason ?? '')
        : say.problems(failed.length, total, first.name, reason ?? '')),
    original && t.originalKept(kept.length, original.name, folder, errorText(t, original.error)),
    report.partlyRemoved && t.partlyRemoved,
    !cancelled && notStarted && t.copyNotStarted(notStarted),
    report.detailsLost && t.copyDetailsLost,
    report.leftover && t.copyLeftover,
    report.aside && t.originalAside,
  ]
    .filter(Boolean)
    .join(' ')
}
