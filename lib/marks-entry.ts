// Rules for one typed mark. Pure, so the page and the tests share them.

export type ParsedMark =
  | { kind: 'empty' } // the mark was cleared: remove it
  | { kind: 'valid'; value: number }
  | { kind: 'invalid' } // out of range: tell the teacher, never save a guess

/** Marks are whole numbers, so a typed decimal is rounded as before. */
export function parseMarkInput(raw: string, min: number, max: number): ParsedMark {
  const text = raw.trim()
  if (text === '') return { kind: 'empty' }
  const value = Math.round(Number(text))
  if (!Number.isFinite(value) || value < min || value > max) return { kind: 'invalid' }
  return { kind: 'valid', value }
}
