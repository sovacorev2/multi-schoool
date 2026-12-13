// "How your child is doing": one exam compared with the one before it. Pure.

import { subjectKey } from './standard-subjects.ts'

export interface SubjectScore {
  name: string
  /** confirmed standard subject, if the school has matched it */
  code: string | null
  score: number
  level: string
}

export interface Change {
  name: string
  diff: number
}

export interface Progress {
  /** change of the average; null when there is nothing to compare */
  average: number | null
  /**
   * Set when the two exams did not have the same subjects: the change is then
   * over this many subjects sat in both, because an average over 3 subjects
   * and one over 9 cannot be compared.
   */
  sharedSubjects: number | null
  /** change per subject, by the subject's name in this exam */
  bySubject: Record<string, number>
  strongest: SubjectScore[]
  /** the lowest subjects below Meeting Expectation */
  support: SubjectScore[]
  allMeeting: boolean
  improved: Change | null
  dropped: Change | null
}

/** A change smaller than this is not worth a line of its own. */
const NOTABLE = 5
const round = (n: number) => Math.round(n * 10) / 10
const keysOf = (s: SubjectScore) => [...(s.code && s.code !== 'OTHER' ? [`code:${s.code}`] : []), `name:${subjectKey(s.name)}`]

/**
 * `before` is null when there is nothing to compare with. Subjects are matched
 * by standard code first, then by name, because each class has its own list.
 * `outOf` is the most a subject can score (4 where a school enters points).
 */
export function childProgress(
  now: { average: number; subjects: SubjectScore[] },
  before: { average: number; subjects: SubjectScore[] } | null,
  outOf = 100,
): Progress {
  const earlier = new Map<string, number>()
  for (const s of before?.subjects ?? []) for (const k of keysOf(s)) if (!earlier.has(k)) earlier.set(k, s.score)

  const bySubject: Record<string, number> = {}
  for (const s of now.subjects) {
    const key = keysOf(s).find((k) => earlier.has(k))
    if (key) bySubject[s.name] = round(s.score - earlier.get(key)!)
  }
  const changes = Object.entries(bySubject).map(([name, diff]) => ({ name, diff })).sort((a, b) => b.diff - a.diff)
  const first = changes[0]
  const last = changes[changes.length - 1]

  const shared = changes.length
  const sameSubjects = !!before && shared === now.subjects.length && shared === before.subjects.length
  const mean = shared > 0 ? round((changes.reduce((sum, c) => sum + c.diff, 0) / shared / outOf) * 100) : null

  const high = [...now.subjects].sort((a, b) => b.score - a.score)
  // One subject alone, or the same mark everywhere, has no strongest.
  const spread = high.length > 1 && high[0].score > high[high.length - 1].score
  const below = high.filter((s) => /^(AE|BE)/.test(s.level))
  const top = spread ? high.filter((s) => s.score === high[0].score) : []
  return {
    // With the same subjects, exactly the difference between the two averages shown.
    average: before && sameSubjects ? round(round(now.average) - round(before.average)) : mean,
    sharedSubjects: before && !sameSubjects && shared > 0 ? shared : null,
    bySubject,
    // Many subjects on the same top mark: none of them stands out.
    strongest: top.length <= 3 ? top : [],
    support: below.reverse().slice(0, 2),
    allMeeting: high.length > 0 && high.every((s) => /^(EE|ME)/.test(s.level)),
    improved: first && first.diff >= NOTABLE ? first : null,
    dropped: last && last.diff <= -NOTABLE ? last : null,
  }
}
