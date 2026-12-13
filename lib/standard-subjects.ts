// The standard subject list, and how a school's own subjects line up with it.
//
//  - `subjects.name` is how the school writes the subject. It is what shows on
//    marklists and reports, and it is never changed by a match.
//  - `subjects.standard_code` says which standard subject it is, once the
//    school admin has confirmed it (OTHER = not on the list, null = not yet
//    confirmed). Streams are compared by this code, so "MATHS" and
//    "MATHEMATICS" become one column.
//  - Two subjects of one class are never joined, whatever their codes say.
//  - CRE, IRE and HRE are all Religious Education.
//  - `subjects.sort_order` is the school's own order; without one, A to Z.

import { gradeNumberFromClassName } from './national-exams.ts'

export const OTHER = 'OTHER'

export type SubjectLevel = 'pre' | 'lower' | 'upper' | 'junior' | 'other'

export const SUBJECT_LEVELS: { level: SubjectLevel; label: string }[] = [
  { level: 'pre', label: 'Pre-School' },
  { level: 'lower', label: 'Grades 1 to 3' },
  { level: 'upper', label: 'Grades 4 to 6' },
  { level: 'junior', label: 'Grades 7 to 9' },
  { level: 'other', label: 'Other classes' },
]

export interface StandardSubject { code: string; label: string; joint?: boolean }

const SST_RE: StandardSubject = { code: 'SST_REL', label: 'Social Studies & Religious Education', joint: true }
const ENV_RE: StandardSubject = { code: 'ENV_REL', label: 'Environmental Activities & Religious Education', joint: true }
const SCI_AGR: StandardSubject = { code: 'SCI_AGN', label: 'Science & Agriculture', joint: true }
const CA_SST_RE: StandardSubject = { code: 'CA_SST_REL', label: 'Creative Arts, Social Studies & Religious Education', joint: true }

const LISTS: Record<Exclude<SubjectLevel, 'other'>, StandardSubject[]> = {
  pre: [
    { code: 'LAN', label: 'Language Activities' },
    { code: 'MAT', label: 'Mathematical Activities' },
    { code: 'ENV', label: 'Environmental Activities' },
    { code: 'CA', label: 'Creative Activities' },
    { code: 'REL', label: 'Religious Education' },
    { code: 'KIS', label: 'Kiswahili' },
    { code: 'ENG', label: 'English' },
    { code: 'READ', label: 'Reading' },
    { code: 'LIT', label: 'Literacy' },
    { code: 'KUS', label: 'Kusoma' },
    ENV_RE,
  ],
  lower: [
    { code: 'ENG', label: 'English' },
    { code: 'KIS', label: 'Kiswahili' },
    { code: 'MAT', label: 'Mathematics' },
    { code: 'ENV', label: 'Environmental Activities' },
    { code: 'CA', label: 'Creative Activities' },
    { code: 'REL', label: 'Religious Education' },
    { code: 'READ', label: 'Reading' },
    { code: 'KUS', label: 'Kusoma' },
    { code: 'IND', label: 'Indigenous Language' },
    ENV_RE,
  ],
  upper: [
    { code: 'ENG', label: 'English' },
    { code: 'KIS', label: 'Kiswahili' },
    { code: 'MAT', label: 'Mathematics' },
    { code: 'SCI', label: 'Science & Technology' },
    { code: 'AGN', label: 'Agriculture & Nutrition' },
    { code: 'SST', label: 'Social Studies' },
    { code: 'CA', label: 'Creative Arts' },
    { code: 'REL', label: 'Religious Education' },
    SST_RE, SCI_AGR, CA_SST_RE,
  ],
  junior: [
    { code: 'ENG', label: 'English' },
    { code: 'KIS', label: 'Kiswahili' },
    { code: 'MAT', label: 'Mathematics' },
    { code: 'SCI', label: 'Integrated Science' },
    { code: 'PTS', label: 'Pre-Technical Studies' },
    { code: 'AGN', label: 'Agriculture & Nutrition' },
    { code: 'SST', label: 'Social Studies' },
    { code: 'CA', label: 'Creative Arts & Sports' },
    { code: 'REL', label: 'Religious Education' },
    SST_RE, SCI_AGR, CA_SST_RE,
  ],
}

// Every standard subject once, for classes whose level is not known and for a
// school that teaches a subject outside its usual level.
const ALL: StandardSubject[] = [...new Map(
  [...LISTS.upper, ...LISTS.junior, ...LISTS.lower, ...LISTS.pre].reverse().map((s) => [s.code, s]),
).values()].reverse()

/** The subjects of a level, in their usual order. */
export function standardSubjects(level: SubjectLevel): StandardSubject[] {
  return level === 'other' ? ALL : LISTS[level]
}

/** The level's own subjects first, then the rest of the list. */
export function standardChoices(level: SubjectLevel): { own: StandardSubject[]; rest: StandardSubject[] } {
  const own = standardSubjects(level)
  return { own, rest: ALL.filter((s) => !own.some((o) => o.code === s.code)) }
}

export function isStandardCode(code: unknown): code is string {
  return typeof code === 'string' && ALL.some((s) => s.code === code)
}

export function standardLabel(code: string, level: SubjectLevel = 'other'): string {
  return (standardSubjects(level).find((s) => s.code === code) ?? ALL.find((s) => s.code === code))?.label ?? code
}

export function subjectLevel(className: string): SubjectLevel {
  const grade = gradeNumberFromClassName(className)
  if (grade !== null) return grade >= 1 && grade <= 3 ? 'lower' : grade >= 4 && grade <= 6 ? 'upper' : grade >= 7 && grade <= 9 ? 'junior' : 'other'
  return /^(play\s*group|pp\s*[12]|pre[\s-]*(primary|school)|nursery|baby|kinder)/i.test(className.trim()) ? 'pre' : 'other'
}

/** Spelling differences that never matter: case and extra spaces. */
export const subjectKey = (name: string) => name.trim().replace(/\s+/g, ' ').toUpperCase()

const JOINT_CODES: Record<string, string> = {
  'REL+SST': 'SST_REL',
  'ENV+REL': 'ENV_REL',
  'AGN+SCI': 'SCI_AGN',
  'CA+REL+SST': 'CA_SST_REL',
}

/**
 * The standard subject a typed name most likely is, or null. Only a
 * suggestion: the school admin confirms it. Built from the spellings schools
 * already use ("P/TEC", "KISW", "ENVIROMENTAL", "4 CRE", "SST/RE").
 */
export function suggestCode(name: string): string | null {
  const text = subjectKey(name).replace(/^\d+[\s.)-]+/, '').replace(/\s+GRADE \d+$/, '')
  const k = text.replace(/[^A-Z]/g, '')
  const words = text.split(/[^A-Z]+/).filter(Boolean)
  if (!k || /HOMESCI|COMPUTER/.test(k)) return null
  // Written as one word: "SSRE", "CASSRE".
  if (k === 'SSRE' || k === 'SSTRE' || k === 'SSTCRE') return 'SST_REL'
  if (k === 'CASSRE' || k === 'CASSTRE') return 'CA_SST_REL'

  const found: string[] = []
  const is = (code: string, test: boolean) => { if (test) found.push(code) }
  is('ENG', /^ENG/.test(k))
  is('KIS', /^KIS|KIWAHILI|KISWAHILI/.test(k))
  is('MAT', /^MAT|NUMBERWORK/.test(k))
  is('LAN', /^LANG/.test(k))
  is('ENV', /^ENV/.test(k))
  is('SCI', /SCI/.test(k) && !/SOCIALSCI/.test(k))
  is('PTS', /PRETEC|^PTEC/.test(k) || k === 'PTS')
  is('AGN', /AGR/.test(k))
  is('SST', /SOCIAL/.test(k) || words.includes('SST') || k === 'SS')
  is('CA', /^CREAT|CREATIVE|^CREACTIVE|^CA$|^CASS?$|^CASPORTS|^PSY?CHOMOTOR/.test(k))
  is('REL', /RELI?G|CRISTIAN|CHRISTIAN|ISLAMIC|HINDU/.test(k) || /^(REA?|REL|CRE|IRE|HRE)(ACTIVIT(Y|IES))?$/.test(k)
    || words.some((w) => ['CRE', 'IRE', 'HRE', 'RE'].includes(w)) || /\bR\.\s?E\b/.test(text))
  is('KUS', /^KUS/.test(k))
  is('IND', /INDIGENOUS|MOTHERTONGUE/.test(k))
  if (/READING/.test(k)) found.push('READ')
  else is('LIT', /^LITE?R/.test(k))

  if (found.length === 1) return found[0]
  return JOINT_CODES[[...found].sort().join('+')] ?? null
}

export interface SubjectRow {
  id: string
  name: string
  class_id: string
  standard_code?: string | null
  sort_order?: number | null
}

/** The columns the functions below need. */
export const SUBJECT_COLUMNS = 'id, name, class_id, standard_code, sort_order'

/**
 * Gives the same subject the same name in every class of the list, in the
 * school's order, so whole-grade pages can match by name.
 *
 * The name shown is the one most of the classes use (or the one `preferClassId`
 * uses). Use it on the classes of one grade or level, not a whole school.
 * Subjects of the same class always keep different names.
 */
export function alignSubjects<T extends SubjectRow>(rows: T[], preferClassId?: string | null): { subjects: T[]; names: string[] } {
  const coded = (r: T) => !!r.standard_code && r.standard_code !== OTHER

  // A subject nobody has confirmed still joins the ones spelled the same.
  const codesByName = new Map<string, Set<string>>()
  const taken = new Set<string>()
  for (const r of rows) {
    if (!coded(r)) continue
    const key = subjectKey(r.name)
    codesByName.set(key, (codesByName.get(key) ?? new Set()).add(r.standard_code!))
    taken.add(`${r.class_id}|${r.standard_code}`)
  }
  const groups = new Map<string, T[]>()
  for (const r of rows) {
    const name = subjectKey(r.name)
    const codes = codesByName.get(name)
    const sameName = !coded(r) && codes?.size === 1 ? [...codes][0] : null
    let group = coded(r) ? `code:${r.standard_code}` : sameName && !taken.has(`${r.class_id}|${sameName}`) ? `code:${sameName}` : `name:${name}`
    // Never join two subjects of one class.
    if (groups.get(group)?.some((other) => other.class_id === r.class_id)) group = `row:${r.id}`
    groups.set(group, [...(groups.get(group) ?? []), r])
  }

  // Names are given to the by-name groups first: theirs cannot change.
  const used = new Set<string>()
  const list = [...groups].sort(([a], [b]) => Number(a.startsWith('code:')) - Number(b.startsWith('code:'))).map(([id, members]) => {
    const counts = new Map<string, number>()
    for (const m of members) {
      const own = preferClassId && m.class_id === preferClassId ? members.length : 0
      const name = m.name.trim().replace(/\s+/g, ' ')
      counts.set(name, (counts.get(name) ?? 0) + 1 + own)
    }
    const names = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n)
    if (id.startsWith('code:')) names.push(standardLabel(id.slice(5)).toUpperCase())
    let name = names.find((n) => !used.has(subjectKey(n)))
    for (let i = 2; !name; i++) if (!used.has(subjectKey(`${names[0]} (${i})`))) name = `${names[0]} (${i})`
    used.add(subjectKey(name))
    const orders = members.map((m) => m.sort_order).filter((o): o is number => typeof o === 'number')
    return { name, members, order: orders.length > 0 ? Math.min(...orders) : Infinity }
  })
  list.sort((a, b) => (a.order === b.order ? 0 : a.order - b.order) || a.name.localeCompare(b.name))
  return {
    subjects: list.flatMap((g) => g.members.map((m) => ({ ...m, name: g.name }))),
    names: list.map((g) => g.name),
  }
}

/** One spelling used in a level, and the classes that use it. */
export interface SubjectSpelling {
  name: string
  classIds: string[]
  /** What was confirmed, when every class agrees; otherwise null. */
  code: string | null
  suggested: string | null
}

export interface LevelSubjects {
  level: SubjectLevel
  spellings: SubjectSpelling[]
  /** The subjects of the level in the school's order, as the marklists line them up. */
  order: string[]
}

/** A school's subjects by level, for the admin to confirm and put in order. */
export function subjectsByLevel(classes: { id: string; name: string }[], rows: SubjectRow[]): LevelSubjects[] {
  const levelOf = new Map(classes.map((c) => [c.id, subjectLevel(c.name)]))
  return SUBJECT_LEVELS.map(({ level }) => {
    const own = rows.filter((r) => levelOf.get(r.class_id) === level)
    const byName = new Map<string, SubjectRow[]>()
    for (const r of own) byName.set(subjectKey(r.name), [...(byName.get(subjectKey(r.name)) ?? []), r])
    return {
      level,
      spellings: [...byName].map(([name, members]) => ({
        name,
        classIds: classes.filter((c) => members.some((m) => m.class_id === c.id)).map((c) => c.id),
        code: members.every((m) => m.standard_code === members[0].standard_code) ? members[0].standard_code ?? null : null,
        suggested: suggestCode(name),
      })).sort((a, b) => a.name.localeCompare(b.name)),
      order: alignSubjects(own).names,
    }
  }).filter((l) => l.spellings.length > 0)
}

export interface Clash { classId: string; code: string; names: string[] }

/** Classes where two subjects would become the same standard subject. */
export function findClashes(spellings: { name: string; classIds: string[]; code: string | null }[]): Clash[] {
  const seen = new Map<string, Clash>()
  for (const s of spellings) {
    if (!s.code || s.code === OTHER) continue
    for (const classId of s.classIds) {
      const key = `${classId}|${s.code}`
      const clash = seen.get(key) ?? { classId, code: s.code, names: [] }
      clash.names.push(s.name)
      seen.set(key, clash)
    }
  }
  return [...seen.values()].filter((c) => c.names.length > 1)
}
