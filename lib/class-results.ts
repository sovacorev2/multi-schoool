// Totals, averages and class positions for one exam of one class. Used by the
// marklist (and so the parent messages) and by the parent page, so the two
// can never disagree. Pure: no database, no React.

import { getGradeLevelByClass, getPositionCount, getPositionFromLevel, isBandedPositionSchool } from './grading-utils.ts'

export interface ScoreRow {
  learner_id: string
  subject_id: string
  score: number | string | null
}

export interface RankedResult<L> {
  learner: L
  marks: Record<string, number | null>
  total: number
  average: number
  totalPoints: number
  subjectsWithMarks: number
  rank: number
  overall_rank: number
  total_in_grade: number
}

/** Kimwanga's PP1 to Grade 6 enter rubric points (1 to 4) instead of marks. */
export function usesPointsEntry(schoolCode: string | null | undefined, className: string | null | undefined): boolean {
  return schoolCode?.toLowerCase() === 'kimwangarc'
    && /^(PP1|PP2|Grade\s*1|Grade\s*2|Grade\s*3|Grade\s*4|Grade\s*5|Grade\s*6)$/i.test(className || '')
}

/** Everyone with at least one mark, best first. Equal totals and points share a position. */
export function rankClass<L extends { id: string }>(input: {
  learners: L[]
  subjects: { id: string }[]
  marks: ScoreRow[]
  className: string | undefined
  schoolName: string | undefined
  pointsEntry: boolean
}): RankedResult<L>[] {
  const { learners, subjects, className, schoolName, pointsEntry } = input
  const scores = new Map<string, number | string | null>()
  for (const m of input.marks) {
    const key = `${m.learner_id}|${m.subject_id}`
    if (!scores.has(key)) scores.set(key, m.score)
  }

  const results = learners
    .map((learner): RankedResult<L> => {
      const marks: Record<string, number | null> = {}
      let total = 0
      let subjectsWithMarks = 0
      let totalPoints = 0
      for (const subject of subjects) {
        // Number() because numeric columns can arrive as text, and adding text
        // to a total would join the digits instead of summing them.
        const raw = scores.get(`${learner.id}|${subject.id}`)
        const score = raw === null || raw === undefined || Number.isNaN(Number(raw)) ? null : Number(raw)
        marks[subject.id] = score
        if (score === null) continue
        total += score
        subjectsWithMarks++
        totalPoints += pointsEntry
          ? Math.min(4, Math.max(1, score))
          : getGradeLevelByClass(score, className, schoolName)?.points || 0
      }
      const highest = subjectsWithMarks * (pointsEntry ? 4 : 100)
      const average = highest > 0 ? (total / highest) * 100 : 0
      return { learner, marks, total, average, totalPoints, subjectsWithMarks, rank: 0, overall_rank: 0, total_in_grade: 0 }
    })
    .filter((r) => r.subjectsWithMarks > 0)
    .sort((a, b) => b.total - a.total || b.totalPoints - a.totalPoints)

  results.forEach((r, i) => {
    const above = results[i - 1]
    r.rank = above && above.total === r.total && above.totalPoints === r.totalPoints ? above.rank : i + 1
    r.overall_rank = r.rank
    r.total_in_grade = results.length
  })

  // St Belvia: everyone on the same CBC level shares one position.
  if (isBandedPositionSchool(schoolName)) {
    for (const r of results) {
      const banded = getPositionFromLevel(getGradeLevelByClass(r.average, className, schoolName)?.level)
      if (banded === null) continue
      r.rank = banded
      r.overall_rank = banded
      r.total_in_grade = getPositionCount(className)
    }
  }
  return results
}
