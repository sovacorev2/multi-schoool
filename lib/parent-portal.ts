// Parent pages: the rules shared by the server, the staff screens and the
// parent's own page. Pure: no database, no React.

import { whatsappNumber } from './national-exams.ts'

const TOKEN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const TOKEN_LENGTH = 20

/** Wrong answers before a link stops accepting any more. The school then sends a new one. */
export const MAX_WRONG_TRIES = 10

/** How long a phone stays recognised after the 4 digits were right. */
export const PHONE_REMEMBERED_SECONDS = 60 * 60 * 24 * 180

/** 20 letters and digits (about 119 bits): no dashes, which break links in messages. */
export function newLinkToken(): string {
  let out = ''
  while (out.length < TOKEN_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      // 248 = 62 x 4: higher values would make some characters more likely.
      if (b < 248 && out.length < TOKEN_LENGTH) out += TOKEN_CHARS[b % 62]
    }
  }
  return out
}

export const isLinkToken = (v: unknown): v is string => typeof v === 'string' && /^[0-9A-Za-z]{20}$/.test(v)
export const linkPath = (token: string) => `/p/${token}`

/** The last 4 digits typed, or null if it is not 4 digits. */
export function fourDigits(typed: unknown): string | null {
  const t = typeof typed === 'string' ? typed.replace(/\s/g, '') : ''
  return /^\d{4}$/.test(t) ? t : null
}

export type LinkProblem =
  | 'closed' // the learner left, or the parent's number changed
  | 'paused' // the school is locked, or has parent pages switched off

export interface LinkFacts {
  /** the number the link was made for (2547...) */
  linkPhone: string
  /** the learner's number now, as typed */
  learnerPhone: string | null
  learnerStatus: string | null
  schoolActive: boolean
  portalOn: boolean
}

/** Why a link shows nothing, or null if it may be opened. */
export function linkProblem(f: LinkFacts): LinkProblem | null {
  if (f.learnerStatus === 'left' || whatsappNumber(f.learnerPhone) !== f.linkPhone) return 'closed'
  return f.schoolActive && f.portalOn ? null : 'paused'
}

/** "Term 3" + "END TERM EXAM" + 2026 */
export function examTitle(e: { exam: string; term: string; year: number }): string {
  return `${e.exam}, ${e.term} ${e.year}`
}

const termNumber = (term: string) => Number(/\d+/.exec(term)?.[0] ?? 0)

/** Newest first: by year, term, then the school's own exam order. */
export function newestFirst<T extends { year: number; term: string; order: number | null; exam: string }>(exams: T[]): T[] {
  return [...exams].sort((a, b) =>
    b.year - a.year || termNumber(b.term) - termNumber(a.term) || (b.order ?? 0) - (a.order ?? 0) || b.exam.localeCompare(a.exam))
}

/** Longest message from the teacher. The database has the same limit. */
export const NOTE_MAX_LENGTH = 500

/** Tidy text ready to save, '' to remove it, or null if it cannot be saved. */
export function cleanNote(typed: unknown): string | null {
  if (typeof typed !== 'string') return null
  const text = typed.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return [...text].length <= NOTE_MAX_LENGTH ? text : null
}

/** The first word of a name. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0]

/** Under the icon on the parent's phone. It names the child, because brothers and sisters are separate apps. */
export const resultsAppName = (learnerName: string, lang: 'en' | 'sw') =>
  lang === 'sw' ? `Matokeo: ${firstName(learnerName)}` : `${firstName(learnerName)} results`

const ASK_AGAIN_MS = 7 * 24 * 3600_000

/**
 * Show the install card without being asked? `saved` is what this phone
 * remembers: 'installed', the time of "Not now", or nothing yet.
 */
export function offerInstall(saved: string | null, now: number): boolean {
  if (saved === 'installed') return false
  const later = Number(saved)
  return !later || now - later >= ASK_AGAIN_MS
}

/** Has the parent's page been opened since the exam was released? */
export function openedSince(lastOpenedAt: string | null, releasedAt: string): boolean {
  return !!lastOpenedAt && new Date(lastOpenedAt).getTime() >= new Date(releasedAt).getTime()
}
