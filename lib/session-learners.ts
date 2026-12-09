// Browser helpers: which learners to list for a class, and for one exam.
// See lib/promotion.ts for the rule. After an end-of-year promotion a
// class's old exams still list the learners who sat them (even though they
// have moved up or completed), and do not list learners who only arrived
// in the class later.

import { cachedFetch, TTL } from '@/lib/query-cache'
import { isActiveLearner, sessionRoster, type RosterLearner } from '@/lib/promotion'

export const ROSTER_COLUMNS = 'id, name, class_id, parent_phone, gender, admission_number, status, class_since_year'

export interface RosterRow extends RosterLearner {
  id: string
  name: string
  class_id: string
  parent_phone: string | null
  gender: string | null
  admission_number: string | null
}

type Supa = { from: (t: string) => any }

/** Every learner listed under the class (any status), cached briefly. */
export async function fetchClassRoster(supabase: Supa, classId: string): Promise<RosterRow[]> {
  return cachedFetch(
    `learners:v3:${classId}`,
    () => supabase.from('learners').select(ROSTER_COLUMNS).eq('class_id', classId).order('name').then((r: any) => (r.data ?? []) as RosterRow[]),
    TTL.STATIC,
  )
}

/** Current learners only (lists, counts, new exams). */
export function activeOnly<T extends { status?: string | null }>(rows: T[]): T[] {
  return rows.filter(isActiveLearner)
}

/** Learners who have marks in these rows but are not in `known` (moved out of the class since). */
export async function fetchMarkedOutsiders(supabase: Supa, known: Iterable<{ id: string }>, marks: { learner_id: string }[]): Promise<RosterRow[]> {
  const knownIds = new Set([...known].map((l) => l.id))
  const missing = [...new Set(marks.map((m) => m.learner_id))].filter((id) => id && !knownIds.has(id))
  if (missing.length === 0) return []
  const out: RosterRow[] = []
  for (let i = 0; i < missing.length; i += 150) {
    const { data } = await supabase.from('learners').select(ROSTER_COLUMNS).in('id', missing.slice(i, i + 150))
    out.push(...((data ?? []) as RosterRow[]))
  }
  return out
}

/** The learners to show for one exam session of a class. */
export async function rosterForSession<T extends RosterRow>(
  supabase: Supa,
  classRoster: T[],
  marks: { learner_id: string }[],
  sessionYear: number | null | undefined,
): Promise<T[]> {
  const marked = new Set(marks.map((m) => m.learner_id))
  const outsiders = (await fetchMarkedOutsiders(supabase, classRoster, marks)) as T[]
  return sessionRoster(classRoster, outsiders, sessionYear, marked)
}

/** Same rule for data already loaded in bulk (many classes / sessions at once). */
export function filterForSession<T extends RosterLearner>(rows: T[], sessionYear: number | null | undefined, marks: { learner_id: string }[]): T[] {
  const marked = new Set(marks.map((m) => m.learner_id))
  return sessionRoster(rows as any[], [], sessionYear, marked) as T[]
}

/**
 * Bulk version for views that load many classes at once (school analysis,
 * stream comparison, report batches): learners per class for that class's
 * exam session, using the same rule. Classes without a session get their
 * current learners.
 */
export async function groupRostersBySession<T extends RosterLearner & { class_id: string; name?: string }>(
  supabase: Supa,
  classLearners: T[],
  sessions: { id: string; class_id: string; year?: number | null }[],
  marks: { session_id: string; learner_id: string }[],
): Promise<Map<string, T[]>> {
  const outsiders = (await fetchMarkedOutsiders(supabase, classLearners, marks)) as unknown as T[]
  const byId = new Map<string, T>([...classLearners, ...outsiders].map((l) => [l.id, l]))
  const byClass = new Map<string, T[]>()
  for (const l of classLearners) {
    if (!byClass.has(l.class_id)) byClass.set(l.class_id, [])
    byClass.get(l.class_id)!.push(l)
  }
  const marksBySession = new Map<string, Set<string>>()
  for (const m of marks) {
    if (!marksBySession.has(m.session_id)) marksBySession.set(m.session_id, new Set())
    marksBySession.get(m.session_id)!.add(m.learner_id)
  }
  const result = new Map<string, T[]>()
  for (const [classId, rows] of byClass) result.set(classId, activeOnly(rows))
  for (const s of sessions) {
    const rows = byClass.get(s.class_id) || []
    const marked = marksBySession.get(s.id) || new Set<string>()
    const inClass = new Set(rows.map((r) => r.id))
    const extra = [...marked].filter((id) => !inClass.has(id)).map((id) => byId.get(id)).filter((l): l is T => !!l)
    result.set(s.class_id, sessionRoster(rows, extra, s.year, marked))
  }
  return result
}
