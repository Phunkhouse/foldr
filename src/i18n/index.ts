import { createContext, useContext } from 'react'
import type { AppError, CopyReport, Job, Language, Notice } from '../api'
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

function detailsLostText(t: Dict, job: Job): string {
  if (job === 'compress') return t.archiveDetailsLost
  return job === 'extract' ? t.extractDetailsLost : t.copyDetailsLost
}

/** Everything that happened, starting with what was finished. */
export function copyText(t: Dict, report: CopyReport, folder: string, job: Job = 'copy'): string {
  const { skipped, failed, notStarted, cancelled, kept } = report
  const done = report.copied.length - kept.length
  const say = t.reports[job]
  const total = report.copied.length + skipped + failed.length + notStarted
  const [first] = failed
  const reason = first && errorText(t, first.error)
  const [original] = kept
  return [
    cancelled ? say.stopped(done, total) : done > 0 && say.done(done, folder, report.copied[0] ?? ''),
    skipped && t.copySkipped(skipped),
    first &&
      (failed.length === 1
        ? say.problem(first.name, reason ?? '')
        : say.problems(failed.length, total, first.name, reason ?? '')),
    original && t.originalKept(kept.length, original.name, folder, errorText(t, original.error)),
    report.partlyRemoved && t.partlyRemoved,
    !cancelled && notStarted && t.copyNotStarted(notStarted),
    report.detailsLost && detailsLostText(t, job),
    report.leftover && t.copyLeftover,
    report.aside && t.originalAside,
  ]
    .filter(Boolean)
    .join(' ')
}
