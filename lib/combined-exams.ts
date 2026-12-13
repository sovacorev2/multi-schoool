// Averages across two or more exams (Analysis > Combined Exams).
//
// Rules, agreed with the school side:
//  - every exam counts equally;
//  - a missed exam or paper is left out of the average, never counted as zero;
//  - learners are ranked on the exams they sat, and shown as "2 of 3 exams";
//  - learners are followed across streams: marks stay with the class where the
//    exam was sat, so the whole grade's marks are needed even for one stream.
//
// Position follows the marklist: highest total first (here, the total of the
// subject averages), points break ties, equal learners share a position.

import {
  getLevelByTotal, getPositionCount, getPositionFromLevel, getSubjectLevelPoints, isBandedPositionSchool, isUpperClass,
} from './grading-utils.ts'
import { matchesGender, type GenderChoice } from './gender.ts'
import { belongsToSession, type RosterLearner } from './promotion.ts'
import { alignSubjects, subjectKey, type SubjectRow } from './standard-subjects.ts'

export interface ExamSession {
  id: string
  class_id: string
  exam_type_id: string | null
  term: string
  year: number
  exam_types?: { name: string; display_order?: number | null } | null
}

export interface Exam {
  key: string
  name: string
  term: string
  year: number
  order: number
}

export interface CombinedLearner extends RosterLearner {
  name: string
  gender?: string | null
  class_id: string
}

export interface CombinedInput {
  /** The chosen exams, oldest first (from examsOf). */
  exams: Exam[]
  /** Every stream of the grade. */
  classes: { id: string; name: string }[]
  sessions: ExamSession[]
  subjects: SubjectRow[]
  learners: CombinedLearner[]
  marks: { session_id: string; learner_id: string; subject_id: string; score: number | string | null }[]
  /** One stream, or null for the whole grade. */
  classId: string | null
  schoolName?: string
  /** Show girls or boys only. Positions stay those of the full list. */
  gender?: GenderChoice
}

export interface Level { level: string; points: number }

export interface CombinedRow {
  id: string
  name: string
  className: string
  rank: number
  /** Average per subject key (CombinedResult.subjects); missing when the learner has no mark in it. */
  subjects: Record<string, { average: number; level: Level | null; partial: boolean }>
  total: number
  average: number
  totalPoints: number
  level: Level | null
  /** Average of each exam, in the order of the chosen exams; null when missed. */
  examAverages: (number | null)[]
  examsSat: number
  /** Last exam sat minus the first one; null with fewer than two. */
  change: number | null
}

export interface CombinedResult {
  exams: Exam[]
  /** Everyone on the list, before the gender filter. */
  listed: { gender?: string | null }[]
  subjects: { key: string; name: string; average: number; level: Level | null; examAverages: (number | null)[] }[]
  rows: CombinedRow[]
  /** In the class, but with no mark in any of the chosen exams. */
  withoutMarks: string[]
  classAverage: number
  examAverages: { average: number | null; learners: number }[]
  /** Set for schools whose positions are levels (St Belvia). */
  positionsOutOf: number | null
  /** Marks are points from 1 to 4, not out of 100. */
  pointsEntry: boolean
}

const examKey = (s: ExamSession) => `${s.year}|${s.term}|${s.exam_type_id}`
const termNumber = (term: string) => Number(/\d+/.exec(term)?.[0] ?? 0)
const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length
// Sums of fractions differ in the last digits, which would break equal positions.
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** The different exams in these sessions, oldest first. */
export function examsOf(sessions: ExamSession[]): Exam[] {
  const exams = new Map<string, Exam>()
  for (const s of sessions) {
    if (!s.exam_type_id) continue
    exams.set(examKey(s), {
      key: examKey(s), name: s.exam_types?.name || 'Exam', term: s.term, year: s.year,
      order: s.exam_types?.display_order ?? Number.MAX_SAFE_INTEGER,
    })
  }
  return [...exams.values()].sort((a, b) =>
    a.year - b.year || termNumber(a.term) - termNumber(b.term) || a.order - b.order || a.name.localeCompare(b.name))
}

/** The streams of one grade: "Grade 1" must not include "Grade 10". */
export function classesInGrade<T extends { name: string }>(classes: T[], gradeName: string): T[] {
  const grade = subjectKey(gradeName)
  return classes.filter((c) => subjectKey(c.name) === grade || subjectKey(c.name).startsWith(`${grade} `))
}

export function combineExams(input: CombinedInput): CombinedResult {
  const { exams, classes, classId, schoolName } = input
  const className = new Map(classes.map((c) => [c.id, c.name]))
  const examIndex = new Map(exams.map((e, i) => [e.key, i]))
  const sessions = new Map<string, { exam: number; classId: string }>()
  for (const s of input.sessions) {
    const exam = examIndex.get(examKey(s))
    if (exam !== undefined && className.has(s.class_id)) sessions.set(s.id, { exam, classId: s.class_id })
  }
  // The same subject gets one name across the streams, in the school's order.
  const aligned = alignSubjects(input.subjects, classId)
  const subjectNames = new Map(aligned.subjects.map((s) => [s.id, subjectKey(s.name)]))
  const displayName = new Map(aligned.names.map((name) => [subjectKey(name), name]))
  const learners = new Map(input.learners.map((l) => [l.id, l]))

  // Scores: learner > exam > subject.
  const scores = new Map<string, Map<string, number>[]>()
  const satIn = new Map<string, string>() // class of the latest exam sat
  const latest = new Map<string, number>()
  for (const m of input.marks) {
    const session = sessions.get(m.session_id)
    const subject = subjectNames.get(m.subject_id)
    const learner = learners.get(m.learner_id)
    const score = m.score === null || m.score === '' ? NaN : Number(m.score)
    if (!session || !subject || !learner || Number.isNaN(score)) continue
    if (!scores.has(m.learner_id)) scores.set(m.learner_id, exams.map(() => new Map()))
    const exam = scores.get(m.learner_id)![session.exam]
    // The same paper entered in two streams: the learner's own class wins.
    if (!exam.has(subject) || session.classId === learner.class_id) exam.set(subject, score)
    const before = latest.get(m.learner_id) ?? -1
    if (session.exam > before || (session.exam === before && session.classId === learner.class_id)) {
      latest.set(m.learner_id, session.exam)
      satIn.set(m.learner_id, session.classId)
    }
  }

  // Each learner is listed once: in their class now, or, if they have left the
  // grade (promoted, completed), in the class where they last sat one of these.
  const year = exams.length > 0 ? exams[exams.length - 1].year : null
  const listed: { learner: CombinedLearner; classId: string }[] = []
  for (const learner of learners.values()) {
    const inGrade = className.has(learner.class_id)
    const current = inGrade && belongsToSession(learner, year, new Set())
    const home = current ? learner.class_id : satIn.get(learner.id)
    if (home && (!classId || home === classId)) listed.push({ learner, classId: home })
  }

  const gradeFor = classId ? className.get(classId) : classes[0]?.name
  const pointsEntry = (schoolName || '').toLowerCase().includes('kimwanga') && !isUpperClass(gradeFor || '')

  const gender = input.gender ?? 'all'
  const withoutMarks: string[] = []
  const ranked: CombinedRow[] = []
  // How many of the chosen exams had each subject, for the learner's "partial" sign.
  const examsWithSubject = new Map<string, Set<number>>()
  for (const { learner } of listed) {
    scores.get(learner.id)?.forEach((exam, i) => {
      for (const subject of exam.keys()) {
        if (!examsWithSubject.has(subject)) examsWithSubject.set(subject, new Set())
        examsWithSubject.get(subject)!.add(i)
      }
    })
  }
  const subjectKeys = [...displayName.keys()].filter((key) => examsWithSubject.has(key))

  for (const { learner, classId: home } of listed) {
    const perExam = scores.get(learner.id)
    if (!perExam) {
      if (matchesGender(learner.gender, gender)) withoutMarks.push(learner.name)
      continue
    }
    const name = className.get(home) || ''
    const row: CombinedRow = {
      id: learner.id, name: learner.name, className: name, rank: 0, subjects: {}, total: 0, average: 0, totalPoints: 0, level: null,
      examAverages: perExam.map((e) => (e.size > 0 ? mean([...e.values()]) : null)),
      examsSat: perExam.filter((e) => e.size > 0).length,
      change: null,
    }
    let count = 0
    for (const subject of subjectKeys) {
      const got = perExam.map((e) => e.get(subject)).filter((s): s is number => s !== undefined)
      if (got.length === 0) continue
      const average = mean(got)
      const level = getSubjectLevelPoints(average, name, schoolName)
      row.subjects[subject] = { average, level, partial: got.length < examsWithSubject.get(subject)!.size }
      row.total += average
      row.totalPoints += level?.points ?? 0
      count++
    }
    row.total = round2(row.total)
    row.average = row.total / count
    // St Mary's Nambale has bands of whole totals, with gaps between them.
    row.level = getLevelByTotal(row.total, count, name, schoolName) ?? getLevelByTotal(Math.round(row.total), count, name, schoolName)
    const sat = row.examAverages.filter((a): a is number => a !== null)
    if (sat.length > 1) row.change = Math.round((sat[sat.length - 1] - sat[0]) * 10) / 10 || 0
    ranked.push(row)
  }

  ranked.sort((a, b) => b.total - a.total || b.totalPoints - a.totalPoints || a.name.localeCompare(b.name))
  ranked.forEach((row, i) => {
    const above = ranked[i - 1]
    row.rank = above && above.total === row.total && above.totalPoints === row.totalPoints ? above.rank : i + 1
  })
  const banded = isBandedPositionSchool(schoolName)
  if (banded) for (const row of ranked) row.rank = getPositionFromLevel(row.level?.level) ?? row.rank
  // Filter last, so the positions above are out of everyone.
  const rows = ranked.filter((row) => matchesGender(learners.get(row.id)!.gender, gender))

  return {
    exams,
    listed: listed.map((l) => l.learner),
    subjects: subjectKeys.filter((key) => rows.some((r) => r.subjects[key])).map((key) => {
      const average = mean(rows.filter((r) => r.subjects[key]).map((r) => r.subjects[key].average))
      return {
        key,
        name: displayName.get(key) ?? key,
        average,
        level: getSubjectLevelPoints(average, gradeFor, schoolName),
        examAverages: exams.map((_, i) => {
          const got = rows.map((r) => scores.get(r.id)![i].get(key)).filter((s): s is number => s !== undefined)
          return got.length > 0 ? mean(got) : null
        }),
      }
    }),
    rows,
    withoutMarks: withoutMarks.sort((a, b) => a.localeCompare(b)),
    classAverage: rows.length > 0 ? mean(rows.map((r) => r.average)) : 0,
    examAverages: exams.map((_, i) => {
      const got = rows.map((r) => r.examAverages[i]).filter((a): a is number => a !== null)
      return { average: got.length > 0 ? mean(got) : null, learners: got.length }
    }),
    positionsOutOf: banded ? getPositionCount(gradeFor) : null,
    pointsEntry,
  }
}

/** The biggest movers between a learner's first and last chosen exam. */
export function movers(rows: CombinedRow[], count = 5): { improved: CombinedRow[]; dropped: CombinedRow[] } {
  const moved = rows.filter((r) => r.change !== null && r.change !== 0)
  const sorted = [...moved].sort((a, b) => b.change! - a.change! || a.name.localeCompare(b.name))
  return {
    improved: sorted.filter((r) => r.change! > 0).slice(0, count),
    dropped: sorted.filter((r) => r.change! < 0).reverse().slice(0, count),
  }
}
