// KNEC national assessments (KJSEA for Grade 9, KPSEA for Grade 6).
//
// These results are NOT raw marks. KNEC reports each learning area as a
// performance level:
//   KJSEA: 8 levels, EE1 (8 points) down to BE2 (1 point)
//   KPSEA: 4 levels, EE (4) / ME (3) / AE (2) / BE (1)
// They are stored as points in their own tables (national_exam_*) and never
// pass through the 0-100 mark grading in lib/grading-utils.ts, which would
// read "7 points" as 7% and grade it BE2.
//
// Pure functions only (no database, no React) so they can be unit tested.

import { whatsappLinkLines } from './results-message.ts'

export type NationalExamCode = 'KJSEA' | 'KPSEA'

export interface PerformanceLevel {
  level: string
  points: number
  label: string
}

export interface LearningArea {
  code: string
  name: string
}

export interface NationalExamDefinition {
  code: NationalExamCode
  name: string
  grade: number
  maxPoints: number
  levels: PerformanceLevel[] // highest first
  learningAreas: LearningArea[]
}

const KJSEA_LEVELS: PerformanceLevel[] = [
  { level: 'EE1', points: 8, label: 'Exceptional' },
  { level: 'EE2', points: 7, label: 'Very Good' },
  { level: 'ME1', points: 6, label: 'Good' },
  { level: 'ME2', points: 5, label: 'Fair' },
  { level: 'AE1', points: 4, label: 'Needs Improvement' },
  { level: 'AE2', points: 3, label: 'Below Average' },
  { level: 'BE1', points: 2, label: 'Well Below Average' },
  { level: 'BE2', points: 1, label: 'Minimal' },
]

const KPSEA_LEVELS: PerformanceLevel[] = [
  { level: 'EE', points: 4, label: 'Exceeding Expectations' },
  { level: 'ME', points: 3, label: 'Meeting Expectations' },
  { level: 'AE', points: 2, label: 'Approaching Expectations' },
  { level: 'BE', points: 1, label: 'Below Expectations' },
]

// Learning-area codes are stored in the database, so never rename an
// existing code; add new ones instead. Names are display-only.
export const NATIONAL_EXAMS: Record<NationalExamCode, NationalExamDefinition> = {
  KJSEA: {
    code: 'KJSEA',
    name: 'Kenya Junior School Education Assessment',
    grade: 9,
    maxPoints: 8,
    levels: KJSEA_LEVELS,
    learningAreas: [
      { code: 'ENG', name: 'English' },
      { code: 'KIS', name: 'Kiswahili / KSL' },
      { code: 'MAT', name: 'Mathematics' },
      { code: 'ISC', name: 'Integrated Science' },
      { code: 'SST', name: 'Social Studies' },
      { code: 'REL', name: 'Religious Education' },
      { code: 'PTS', name: 'Pre-Technical Studies' },
      { code: 'AGN', name: 'Agriculture & Nutrition' },
      { code: 'CAS', name: 'Creative Arts & Sports' },
    ],
  },
  KPSEA: {
    code: 'KPSEA',
    name: 'Kenya Primary School Education Assessment',
    grade: 6,
    maxPoints: 4,
    levels: KPSEA_LEVELS,
    learningAreas: [
      { code: 'ENG', name: 'English' },
      { code: 'KIS', name: 'Kiswahili / KSL' },
      { code: 'MAT', name: 'Mathematics' },
      { code: 'ISC', name: 'Integrated Science' },
      { code: 'CSS', name: 'Creative Arts & Social Studies' },
    ],
  },
}

export const NATIONAL_EXAM_CODES = Object.keys(NATIONAL_EXAMS) as NationalExamCode[]

export function isNationalExamCode(value: unknown): value is NationalExamCode {
  return typeof value === 'string' && (NATIONAL_EXAM_CODES as string[]).includes(value)
}

export function isValidLearningArea(exam: NationalExamCode, areaCode: string): boolean {
  return NATIONAL_EXAMS[exam].learningAreas.some((a) => a.code === areaCode)
}

/** Points to level, e.g. KJSEA 7 -> EE2. Null for anything out of range. */
export function levelForPoints(exam: NationalExamCode, points: number | null | undefined): PerformanceLevel | null {
  if (points === null || points === undefined || !Number.isInteger(points)) return null
  return NATIONAL_EXAMS[exam].levels.find((l) => l.points === points) ?? null
}

export type ParsedEntry = { ok: true; points: number | null } | { ok: false; error: string }

/**
 * Parses what a teacher types into a cell. Accepts either the points
 * ("7") or the level printed on the KNEC result slip ("EE2", "ee2"). An
 * empty cell means "no result" (clears it). Anything else is rejected with a
 * message, never silently clamped, because a wrong national result is worse
 * than a blank one.
 */
export function parseEntry(exam: NationalExamCode, raw: string): ParsedEntry {
  const value = raw.trim().toUpperCase()
  if (value === '') return { ok: true, points: null }

  const def = NATIONAL_EXAMS[exam]
  const byLevel = def.levels.find((l) => l.level === value)
  if (byLevel) return { ok: true, points: byLevel.points }

  if (/^\d+$/.test(value)) {
    const n = Number(value)
    if (n >= 1 && n <= def.maxPoints) return { ok: true, points: n }
  }

  const levelNames = def.levels.map((l) => l.level).join(', ')
  return { ok: false, error: `Enter 1 to ${def.maxPoints} or a level (${levelNames})` }
}

export interface LearnerSummary {
  totalPoints: number
  areasEntered: number
  maxTotal: number
  meanPoints: number | null
  overallLevel: PerformanceLevel | null
  complete: boolean
}

/**
 * Totals for one learner. The overall level is the level of the mean points
 * rounded to the nearest whole point (e.g. KJSEA mean 6.44 -> 6 -> ME1). It
 * is a school-side summary for analysis, not a KNEC-issued grade.
 */
export function summarizeLearner(
  exam: NationalExamCode,
  pointsByArea: Record<string, number | null | undefined>
): LearnerSummary {
  const def = NATIONAL_EXAMS[exam]
  let total = 0
  let entered = 0
  for (const area of def.learningAreas) {
    const p = pointsByArea[area.code]
    if (typeof p === 'number' && levelForPoints(exam, p)) {
      total += p
      entered += 1
    }
  }
  const mean = entered > 0 ? total / entered : null
  return {
    totalPoints: total,
    areasEntered: entered,
    maxTotal: def.learningAreas.length * def.maxPoints,
    meanPoints: mean === null ? null : Math.round(mean * 100) / 100,
    overallLevel: mean === null ? null : levelForPoints(exam, Math.round(mean)),
    complete: entered === def.learningAreas.length,
  }
}

/**
 * Standard competition ranking by total points (1, 2, 2, 4). Learners with
 * no results at all get no position. Ties keep the same position.
 */
export function rankByTotal<T extends { id: string; totalPoints: number; areasEntered: number }>(
  rows: T[]
): Map<string, number> {
  const ranked = rows.filter((r) => r.areasEntered > 0).sort((a, b) => b.totalPoints - a.totalPoints)
  const positions = new Map<string, number>()
  ranked.forEach((row, index) => {
    const prev = ranked[index - 1]
    positions.set(row.id, prev && prev.totalPoints === row.totalPoints ? positions.get(prev.id)! : index + 1)
  })
  return positions
}

export interface AreaAnalysis {
  code: string
  name: string
  entered: number
  meanPoints: number | null
  meanLevel: PerformanceLevel | null
  levelCounts: Record<string, number>
}

/** Per-learning-area mean and how many learners got each level. */
export function analyzeAreas(
  exam: NationalExamCode,
  learners: Array<Record<string, number | null | undefined>>
): AreaAnalysis[] {
  const def = NATIONAL_EXAMS[exam]
  return def.learningAreas.map((area) => {
    const levelCounts: Record<string, number> = Object.fromEntries(def.levels.map((l) => [l.level, 0]))
    let sum = 0
    let n = 0
    for (const points of learners) {
      const p = points[area.code]
      const level = typeof p === 'number' ? levelForPoints(exam, p) : null
      if (level) {
        levelCounts[level.level] += 1
        sum += level.points
        n += 1
      }
    }
    const mean = n > 0 ? sum / n : null
    return {
      code: area.code,
      name: area.name,
      entered: n,
      meanPoints: mean === null ? null : Math.round(mean * 100) / 100,
      meanLevel: mean === null ? null : levelForPoints(exam, Math.round(mean)),
      levelCounts,
    }
  })
}

/**
 * Which grade a class belongs to, from its free-text name ("Grade 9",
 * "Grade 9 East", "GRD9", "grade9 B"). Null if it is not a numbered grade.
 * "Grade 10" must not be read as grade 1, so the number is matched whole.
 */
export function gradeNumberFromClassName(className: string): number | null {
  const m = className.trim().match(/^(?:grade|grd|g)\s*-?\s*(\d{1,2})(?!\d)/i)
  return m ? Number(m[1]) : null
}

/** The national exam a class sits, if any (Grade 9 -> KJSEA, Grade 6 -> KPSEA). */
export function examForClassName(className: string): NationalExamCode | null {
  const grade = gradeNumberFromClassName(className)
  if (grade === null) return null
  return NATIONAL_EXAM_CODES.find((code) => NATIONAL_EXAMS[code].grade === grade) ?? null
}

/**
 * Which learning areas a school subject counts for, so a subject teacher can
 * enter their own area only. School subject names vary a lot ("PRE-TECHNICAL
 * STUDIES", "P/TECH", "Pretec.Studies", "SST/RE", "CASSRE"...), so this
 * matches keywords. A name that matches nothing gives no learning area (the
 * class teacher or admin enters it). One subject can count for several
 * areas (e.g. "SST/RE" = Social Studies and Religious Education).
 */
export function learningAreasForSubject(exam: NationalExamCode, subjectName: string): string[] {
  const upper = (subjectName || '').toUpperCase()
  const compact = upper.replace(/[^A-Z]/g, '')
  const tokens = upper.split(/[^A-Z]+/).filter(Boolean)
  if (!compact) return []

  const english = compact.includes('ENGLISH') || compact === 'ENG'
  const kiswahili = compact.includes('KISWAHILI') || tokens.includes('KSL') || compact === 'KIS' || compact === 'KISW'
  const maths = compact.includes('MATH')
  const preTech = compact.includes('PRETEC') || compact.includes('PTECH') || compact === 'PTS'
  const science = compact.includes('SCIENCE') && !compact.includes('SOCIAL') && !compact.includes('COMPUTER')
  const agriculture = compact.startsWith('AGR') || compact.includes('AGRICULTURE')
  const creative = compact.includes('CREATIVE') || compact.startsWith('CAS') || compact === 'CA'
  const social = compact.includes('SOCIAL') || tokens.includes('SST') || compact.startsWith('SSRE') || compact.includes('CASSRE') || compact === 'SS'
  const religion =
    compact.includes('RELIG') ||
    tokens.some((t) => t === 'CRE' || t === 'IRE' || t === 'HRE' || t === 'RE') ||
    compact === 'CRE' || compact === 'IRE' || compact === 'HRE' ||
    compact.endsWith('SSRE')

  const areas: string[] = []
  if (english) areas.push('ENG')
  if (kiswahili) areas.push('KIS')
  if (maths) areas.push('MAT')
  if (exam === 'KJSEA') {
    if (science) areas.push('ISC')
    if (social) areas.push('SST')
    if (religion) areas.push('REL')
    if (preTech) areas.push('PTS')
    if (agriculture) areas.push('AGN')
    if (creative) areas.push('CAS')
  } else {
    // KPSEA papers: Integrated Science covers science and agriculture;
    // Creative Arts & Social Studies covers creative arts, social studies and RE.
    if (science || agriculture) areas.push('ISC')
    if (creative || social || religion) areas.push('CSS')
  }
  return areas
}

// ---------------------------------------------------------------------------
// Combined marklist (every stream of the grade) and parent WhatsApp message
// ---------------------------------------------------------------------------

export interface StreamLearner {
  id: string
  name: string
  assessmentNumber: string | null
  points: Record<string, number>
}

export interface CombinedRow extends LearnerSummary {
  id: string
  name: string
  assessmentNumber: string | null
  points: Record<string, number>
  classId: string
  className: string
  /** across every stream */
  position: number | null
  /** within the learner's own stream */
  streamPosition: number | null
}

export interface StreamStats {
  classId: string
  className: string
  candidates: number
  meanPoints: number | null
  meanLevel: PerformanceLevel | null
  areaMeans: Record<string, number | null>
}

export interface CombinedResults {
  rows: CombinedRow[]
  streams: StreamStats[]
  candidates: number
  meanPoints: number | null
  meanLevel: PerformanceLevel | null
  levelCounts: Record<string, number>
  areas: AreaAnalysis[]
}

const mean2 = (values: number[]) => (values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100 : null)

/**
 * Ranks every stream of a grade together. Only learners with at least one
 * result are listed. A learner who appears under two streams (results
 * recorded under one, moved to the other) is counted once, under the stream
 * that holds their results.
 */
export function combineStreams(
  exam: NationalExamCode,
  streams: { classId: string; className: string; learners: StreamLearner[] }[]
): CombinedResults {
  const def = NATIONAL_EXAMS[exam]
  const byId = new Map<string, CombinedRow>()
  for (const s of streams) {
    for (const l of s.learners) {
      const summary = summarizeLearner(exam, l.points)
      if (summary.areasEntered === 0) continue
      const existing = byId.get(l.id)
      if (existing && existing.areasEntered >= summary.areasEntered) continue
      byId.set(l.id, {
        ...summary,
        id: l.id,
        name: l.name,
        assessmentNumber: l.assessmentNumber,
        points: l.points,
        classId: s.classId,
        className: s.className,
        position: null,
        streamPosition: null,
      })
    }
  }
  const all = [...byId.values()]
  const overall = rankByTotal(all)
  for (const r of all) r.position = overall.get(r.id) ?? null
  for (const s of streams) {
    const mine = all.filter((r) => r.classId === s.classId)
    const pos = rankByTotal(mine)
    for (const r of mine) r.streamPosition = pos.get(r.id) ?? null
  }
  all.sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name))

  const levelCounts: Record<string, number> = Object.fromEntries(def.levels.map((l) => [l.level, 0]))
  for (const r of all) if (r.overallLevel) levelCounts[r.overallLevel.level] += 1
  const overallMean = mean2(all.map((r) => r.meanPoints).filter((m): m is number => m !== null))

  return {
    rows: all,
    streams: streams.map((s) => {
      const mine = all.filter((r) => r.classId === s.classId)
      const m = mean2(mine.map((r) => r.meanPoints).filter((x): x is number => x !== null))
      const areaMeans: Record<string, number | null> = {}
      for (const a of analyzeAreas(exam, mine.map((r) => r.points))) areaMeans[a.code] = a.meanPoints
      return { classId: s.classId, className: s.className, candidates: mine.length, meanPoints: m, meanLevel: m === null ? null : levelForPoints(exam, Math.round(m)), areaMeans }
    }),
    candidates: all.length,
    meanPoints: overallMean,
    meanLevel: overallMean === null ? null : levelForPoints(exam, Math.round(overallMean)),
    levelCounts,
    areas: analyzeAreas(exam, all.map((r) => r.points)),
  }
}

/** Kenyan mobile for a wa.me link: 07xx / 7xx / +2547xx / 2547xx -> 2547xxxxxxxx. Null if not a Kenyan mobile. */
export function whatsappNumber(raw: string | null | undefined): string | null {
  let n = String(raw ?? '').replace(/\D/g, '')
  if (n.startsWith('254')) n = n.slice(3)
  else if (n.startsWith('0')) n = n.slice(1)
  return /^[17]\d{8}$/.test(n) ? `254${n}` : null
}

/**
 * The parent message for one learner's KJSEA/KPSEA results. Deliberately no
 * positions (national results are not ranked for parents). Learning areas
 * without a result are left out, and the message says how many are in.
 */
export function nationalExamWhatsAppMessage(input: {
  exam: NationalExamCode
  year: number
  schoolName: string
  className: string
  learnerName: string
  assessmentNumber: string | null
  points: Record<string, number | null | undefined>
  /** the child's private page, when these results are released to parents */
  link?: string | null
}): string {
  const { exam, year, schoolName, className, learnerName, assessmentNumber, points, link } = input
  const def = NATIONAL_EXAMS[exam]
  const s = summarizeLearner(exam, points)
  const lines = def.learningAreas
    .map((a) => {
      const level = levelForPoints(exam, points[a.code] ?? null)
      return level ? `• ${a.name}: *${level.level}* (${level.points} ${level.points === 1 ? 'pt' : 'pts'})` : null
    })
    .filter(Boolean)
    .join('\n')
  return (
    `*${(schoolName || 'SCHOOL').toUpperCase()}*\n` +
    `-------------------\n` +
    `*${def.code} ${year} RESULTS*\n\n` +
    `Dear Parent/Guardian,\n\n` +
    `Here are the ${def.name} (${def.code}) ${year} results for:\n\n` +
    `*Learner:* ${learnerName}\n` +
    `*Class:* ${className}\n` +
    (assessmentNumber ? `*Assessment No:* ${assessmentNumber}\n` : '') +
    `\n*LEARNING AREAS*\n` +
    `-------------------\n` +
    `${lines}\n\n` +
    `*SUMMARY*\n` +
    `-------------------\n` +
    `• Total: *${s.totalPoints} of ${s.maxTotal}* points\n` +
    `• Mean: *${s.meanPoints ?? '-'}* points\n` +
    `• Overall level: *${s.overallLevel ? `${s.overallLevel.level} (${s.overallLevel.label})` : '-'}*\n` +
    (s.complete ? '' : `• Results received: ${s.areasEntered} of ${def.learningAreas.length} learning areas\n`) +
    `\n${link ? whatsappLinkLines(link) : ''}Thank you for your continued support in your child's education.\n\n` +
    `_${schoolName || 'School'}_\n` +
    `_Powered by Shuletech_`
  )
}
