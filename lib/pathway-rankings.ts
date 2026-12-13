// Analysis > Pathways: Grade 7 to 9 learners ranked for each KJSEA pathway.
//
// Rules, agreed with the school side:
//  - a learner's mark in a subject is the average of the chosen exams they sat
//    (the same figures as Combined Exams);
//  - learners are ranked by their average mark in the pathway's subjects, and
//    equal averages share a position;
//  - only learners with a mark in every subject of a pathway are ranked in it.
//    The others are listed with what is missing;
//  - it is the school's own estimate, not KNEC's index (see lib/pathways.ts).

import { combineExams, type CombinedInput, type Exam } from './combined-exams.ts'
import { matchesGender } from './gender.ts'
import { gradeNumberFromClassName } from './national-exams.ts'
import { PATHWAYS, pathwayAreas, type PathwayName } from './pathways.ts'
import { alignSubjects, subjectKey } from './standard-subjects.ts'

export interface PathwayRow {
  id: string
  name: string
  className: string
  rank: number
  /** In the order of PathwayList.subjects. */
  marks: number[]
  average: number
  /** Out of PathwayList.maxPoints, rounded per subject like the report card. */
  points: number
}

export interface PathwayList {
  name: PathwayName
  subjects: { area: string; name: string }[]
  maxPoints: number
  rows: PathwayRow[]
  incomplete: { id: string; name: string; className: string; missing: string[] }[]
}

export interface PathwayResult {
  exams: Exam[]
  /** Everyone on the list, before the gender filter. */
  listed: { gender?: string | null }[]
  pathways: PathwayList[]
  /** No mark in any of the chosen exams. */
  withoutMarks: string[]
}

export function hasPathways(className: string | null | undefined): boolean {
  const grade = gradeNumberFromClassName(className ?? '')
  return grade !== null && grade >= 7 && grade <= 9
}

const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length

export function rankPathways(input: CombinedInput): PathwayResult {
  const gender = input.gender ?? 'all'
  const combined = combineExams({ ...input, gender: 'all' })
  const genderOf = new Map(input.learners.map((l) => [l.id, l.gender]))

  // Which learning areas each subject of the combined list counts for.
  const original = new Map(input.subjects.map((s) => [s.id, s]))
  const areasOf = new Map<string, Set<string>>()
  for (const s of alignSubjects(input.subjects, input.classId).subjects) {
    const key = subjectKey(s.name)
    areasOf.set(key, new Set([...(areasOf.get(key) ?? []), ...pathwayAreas(original.get(s.id)!)]))
  }

  const learners = combined.rows.map((row) => {
    const byArea = new Map<string, number[]>()
    for (const [key, { average }] of Object.entries(row.subjects)) {
      for (const area of areasOf.get(key) ?? []) byArea.set(area, [...(byArea.get(area) ?? []), average])
    }
    return { row, marks: new Map([...byArea].map(([area, got]) => [area, mean(got)])) }
  })

  return {
    exams: combined.exams,
    listed: combined.listed,
    withoutMarks: combineExams({ ...input, gender }).withoutMarks,
    pathways: PATHWAYS.map((pathway) => {
      const rows: PathwayRow[] = []
      const incomplete: PathwayList['incomplete'] = []
      for (const { row, marks } of learners) {
        const who = { id: row.id, name: row.name, className: row.className }
        const missing = pathway.subjects.filter((s) => !marks.has(s.area)).map((s) => s.name)
        if (missing.length > 0) {
          incomplete.push({ ...who, missing })
          continue
        }
        const own = pathway.subjects.map((s) => marks.get(s.area)!)
        rows.push({
          ...who, rank: 0, marks: own,
          average: Math.round(mean(own) * 100) / 100,
          points: pathway.subjects.reduce((sum, s, i) => sum + Math.round((own[i] / 100) * s.points), 0),
        })
      }
      rows.sort((a, b) => b.average - a.average || a.name.localeCompare(b.name))
      rows.forEach((r, i) => { r.rank = i > 0 && rows[i - 1].average === r.average ? rows[i - 1].rank : i + 1 })
      // Filter last, so positions stay out of everyone.
      const shown = (r: { id: string }) => matchesGender(genderOf.get(r.id), gender)
      return {
        name: pathway.name,
        subjects: pathway.subjects.map(({ area, name }) => ({ area, name })),
        maxPoints: pathway.maxPoints,
        rows: rows.filter(shown),
        incomplete: incomplete.filter(shown).sort((a, b) => a.name.localeCompare(b.name)),
      }
    }),
  }
}
