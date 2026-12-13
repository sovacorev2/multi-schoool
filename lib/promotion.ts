// End-of-year promotion helpers and the "who belongs in this exam" rule.
// Pure functions: safe in the browser and on the server.

import { alreadyPlaced } from './school-year.ts'

export const COMPLETED = 'COMPLETED' as const

interface Step {
  match: RegExp
  next: (n?: number) => string | typeof COMPLETED
}

// CBC ladder: Playgroup > PP1 > PP2 > Grade 1 ... Grade 9 > completed.
const LADDER: Step[] = [
  { match: /^play\s*group\b/i, next: () => 'PP1' },
  { match: /^pp\s*1\b/i, next: () => 'PP2' },
  { match: /^pp\s*2\b/i, next: () => 'Grade 1' },
  { match: /^grade\s*(\d{1,2})\b/i, next: (n) => (n !== undefined && n >= 9 ? COMPLETED : `Grade ${(n ?? 0) + 1}`) },
]

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * Suggested destination for a class at the end of the year: the next class
 * name that exists in the school (same stream if there is one), COMPLETED
 * for the top class, or null when there is no obvious answer (the admin
 * picks). A school without the next grade (e.g. Grade 6 in a primary-only
 * school) gets COMPLETED.
 */
export function suggestNextClass(className: string, schoolClassNames: string[]): string | typeof COMPLETED | null {
  const name = className.trim().replace(/\s+/g, ' ')
  for (const step of LADDER) {
    const m = step.match.exec(name)
    if (!m) continue
    const next = step.next(m[1] !== undefined ? Number(m[1]) : undefined)
    if (next === COMPLETED) return COMPLETED
    const stream = name.slice(m[0].length).trim()
    const byNorm = new Map(schoolClassNames.map((c) => [norm(c), c]))
    if (stream && byNorm.has(norm(`${next} ${stream}`))) return byNorm.get(norm(`${next} ${stream}`))!
    if (byNorm.has(norm(next))) return byNorm.get(norm(next))!
    // Next grade exists only as streams: pick it only if there is exactly one.
    const streams = schoolClassNames.filter((c) => norm(c).startsWith(norm(next) + ' '))
    if (streams.length === 1) return streams[0]
    if (streams.length > 1) return null
    // The school stops here (e.g. primary-only school after Grade 6).
    return /^grade/i.test(next) ? COMPLETED : null
  }
  return null
}

export interface RosterLearner {
  id: string
  status?: string | null
  class_since_year?: number | null
}

/**
 * Does a learner listed under a class belong on that class's list for an
 * exam session of `sessionYear`?
 *  - anyone with marks in the session: yes (they sat it);
 *  - completed / left learners: only with marks;
 *  - a learner who joined the class in a later year (promoted in): no.
 * Learners promoted OUT of the class are not in the class list at all;
 * add them back with fetchMarkedLearnersOutsideClass.
 */
export function belongsToSession(learner: RosterLearner, sessionYear: number | null | undefined, markedIds: Set<string>): boolean {
  if (markedIds.has(learner.id)) return true
  if (learner.status && learner.status !== 'active') return false
  if (learner.class_since_year && sessionYear && sessionYear < learner.class_since_year) return false
  return true
}

/** Learners for an exam: class list filtered by belongsToSession, plus learners with marks who have since left the class. */
export function sessionRoster<T extends RosterLearner & { name?: string }>(
  classLearners: T[],
  outsideMarked: T[],
  sessionYear: number | null | undefined,
  markedIds: Set<string>,
): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const l of classLearners) {
    if (belongsToSession(l, sessionYear, markedIds) && !seen.has(l.id)) { seen.add(l.id); out.push(l) }
  }
  for (const l of outsideMarked) {
    if (!seen.has(l.id)) { seen.add(l.id); out.push(l) }
  }
  return out.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
}

/** Current learners of a class (lists, counts, marks entry for new exams). */
export function isActiveLearner(l: { status?: string | null }): boolean {
  return !l.status || l.status === 'active'
}

export interface PromotionLearner {
  id: string
  name: string
  admission_number: string | null
  class_id: string
  class_since_year: number | null
}

export interface ClassPromotion {
  id: string
  name: string
  /** learners of this class were moved up (or completed) at the end of the year */
  promoted: boolean
  /** learners with no class yet for the next year; in a promoted class, the ones kept back */
  learners: { id: string; name: string; admission_number: string | null }[]
}

/**
 * Promotion state of every class at the end of `year`. One promoted class says
 * nothing about the others, so each class is judged by its own moves.
 */
export function classPromotions(
  classes: { id: string; name: string }[],
  learners: PromotionLearner[],
  promotedFrom: Set<string>,
  year: number,
): { classes: ClassPromotion[]; placed: number } {
  let placed = 0
  const byClass = new Map<string, ClassPromotion['learners']>()
  for (const l of learners) {
    if (alreadyPlaced(l, year)) { placed++; continue }
    const list = byClass.get(l.class_id) || []
    list.push({ id: l.id, name: l.name, admission_number: l.admission_number })
    byClass.set(l.class_id, list)
  }
  return {
    placed,
    classes: classes.map((c) => ({
      id: c.id,
      name: c.name,
      promoted: promotedFrom.has(c.id),
      learners: (byClass.get(c.id) || []).sort((a, b) => a.name.localeCompare(b.name)),
    })),
  }
}

export interface PendingClass { name: string; learners: number }

/** Classes whose learners still have no class for the next year. */
export function pendingClasses(classes: ClassPromotion[]): PendingClass[] {
  return classes.filter((c) => !c.promoted && c.learners.length > 0).map((c) => ({ name: c.name, learners: c.learners.length }))
}

/** "Grade 1 (32), Grade 2 (40)" */
export function pendingText(pending: PendingClass[]): string {
  return pending.map((c) => `${c.name} (${c.learners})`).join(', ')
}
