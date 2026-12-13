// Marks typed out of any total and saved out of 100. Pure, so the page and
// the tests share the rules.
import type { ParsedMark } from './marks-entry'

export const MAX_PAPER_TOTAL = 500

/** The total a paper is marked out of, or null if it is not a whole number from 1 to 500. */
export function parsePaperTotal(raw: string): number | null {
  const text = raw.trim()
  if (!/^\d{1,3}$/.test(text)) return null
  const n = Number(text)
  return n >= 1 && n <= MAX_PAPER_TOTAL ? n : null
}

/** A raw mark as a whole percentage: 30 out of 40 is 75. Halves are allowed
 * in the raw mark; only the percentage is rounded. */
export function parseRawMark(raw: string, total: number): ParsedMark {
  const text = raw.trim()
  if (text === '') return { kind: 'empty' }
  const value = Number(text)
  if (!Number.isFinite(value) || value < 0 || value > total) return { kind: 'invalid' }
  return { kind: 'valid', value: Math.round((value * 100) / total) }
}
