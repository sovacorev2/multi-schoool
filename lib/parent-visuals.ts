// Shapes and colours of the pictures on the parent page. Pure.

export const LEVEL_GROUPS = ['EE', 'ME', 'AE', 'BE'] as const
export type LevelGroup = (typeof LEVEL_GROUPS)[number]

/**
 * Checked as a set for colour-blind readers. They mark shapes only: the level
 * is always written next to them, in dark text.
 */
export const LEVEL_COLORS: Record<LevelGroup, { mark: string; tint: string }> = {
  EE: { mark: '#008300', tint: '#e3f3e3' },
  ME: { mark: '#2a78d6', tint: '#e4effb' },
  AE: { mark: '#eda100', tint: '#fdf1d3' },
  BE: { mark: '#d03b3b', tint: '#fae5e5' },
}
const PLAIN = { mark: '#6b7280', tint: '#f3f4f6' }

/** "EE2" is in group EE. Null for a level outside the CBC names. */
export function levelGroup(level: string): LevelGroup | null {
  return LEVEL_GROUPS.find((g) => level.toUpperCase().startsWith(g)) ?? null
}

export function levelColors(level: string): { mark: string; tint: string } {
  const group = levelGroup(level)
  return group ? LEVEL_COLORS[group] : PLAIN
}

/** How many subjects are at each level, best level first. Empty levels are left out. */
export function countLevels(levels: string[]): { group: LevelGroup; count: number }[] {
  return LEVEL_GROUPS
    .map((group) => ({ group, count: levels.filter((l) => levelGroup(l) === group).length }))
    .filter((g) => g.count > 0)
}

/** A share of the full width, 0 to 100. */
export const percentOf = (value: number, most: number) =>
  most > 0 ? Math.min(100, Math.max(0, (value / most) * 100)) : 0

const FALLBACK_COLOR = '#0f766e'
const DARK_TEXT = '#111827'

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The school's colour for the header, with text that can be read on it. */
export function headerColors(schoolColor: string | null): { background: string; text: string } {
  const typed = (schoolColor ?? '').trim()
  const long = /^#[0-9a-f]{3}$/i.test(typed) ? `#${[...typed.slice(1)].map((c) => c + c).join('')}` : typed
  const background = /^#[0-9a-f]{6}$/i.test(long) ? long : FALLBACK_COLOR
  const light = luminance(background)
  const whiteContrast = 1.05 / (light + 0.05)
  const darkContrast = (light + 0.05) / (luminance(DARK_TEXT) + 0.05)
  return { background, text: whiteContrast >= darkContrast ? '#ffffff' : DARK_TEXT }
}

/** First letters of the first and last name. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return picked.map((w) => [...w][0]).join('').toUpperCase()
}

/** "OPENER EXAM" is "OPENER" under a point; a long name is cut. */
export function shortExamName(name: string): string {
  const short = name.replace(/\s*\b(exams?|examination|assessment|test)\b\.?/gi, '').trim() || name.trim()
  return short.length > 10 ? `${short.slice(0, 9).trimEnd()}.` : short
}

/** "Term 2" is "T2", "Muhula 2" is "M2". Anything else stays as it is. */
export const shortTerm = (term: string) => term.trim().replace(/^(\p{L})\p{L}*\s+(\d+)$/u, '$1$2')

/** Places averages (0 to 100), oldest first, evenly across a plot. */
export function trendPoints(
  averages: number[],
  plot: { left: number; right: number; top: number; bottom: number },
): { x: number; y: number }[] {
  const step = averages.length > 1 ? (plot.right - plot.left) / (averages.length - 1) : 0
  const round = (n: number) => Math.round(n * 10) / 10
  return averages.map((a, i) => ({
    x: round(plot.left + step * i),
    y: round(plot.bottom - (percentOf(a, 100) / 100) * (plot.bottom - plot.top)),
  }))
}
