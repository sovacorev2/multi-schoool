// Matching a file of parent phone numbers to the learners of a class. Pure:
// nothing is saved here, and nothing in here can create a learner.
import { whatsappNumber } from './national-exams.ts'

export interface PhoneLearner {
  id: string
  name: string
  admission_number: string | null
  parent_phone: string | null
}

export interface PhoneRow {
  /** row in the file, counting the heading as 1 */
  row: number
  name: string
  assessmentNumber: string
  typed: string
  /** 07xxxxxxxx, or null if what was typed is not a Kenyan mobile */
  phone: string | null
  learnerId: string | null
  /** why it has no learner */
  problem: 'not-found' | 'same-name' | 'repeated' | null
}

/** 07xxxxxxxx / 01xxxxxxxx however it was typed. Null if not a Kenyan mobile. */
export function localMobile(raw: string | null | undefined): string | null {
  const n = whatsappNumber(raw)
  return n ? `0${n.slice(3)}` : null
}

/** Reads CSV with commas, semicolons or tabs, and quoted cells. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.slice(0, src.search(/\r?\n|$/))
  const comma = [',', ';', '\t'].reduce((best, c) => (firstLine.split(c).length > firstLine.split(best).length ? c : best), ',')
  const rows: string[][] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (src[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"' && cell.trim() === '') { quoted = true; cell = '' }
    else if (c === comma) { cells.push(cell.trim()); cell = '' }
    else if (c === '\n') { cells.push(cell.trim()); rows.push(cells); cells = []; cell = '' }
    else if (c !== '\r') cell += c
  }
  if (cell || cells.length) { cells.push(cell.trim()); rows.push(cells) }
  return rows
}

// "Kamau  John" and "JOHN KAMAU" are the same learner.
const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean).sort().join(' ')
const numberKey = (s: string | null) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

export function matchPhones(text: string, learners: PhoneLearner[]): { ok: true; rows: PhoneRow[] } | { ok: false; error: string } {
  const [head, ...body] = parseCsv(text)
  const heads = (head || []).map((h) => h.toLowerCase().replace(/[^a-z]/g, ''))
  const find = (re: RegExp) => heads.findIndex((h) => re.test(h))
  const phoneAt = find(/phone|contact|mobile|^tel/)
  const numberAt = find(/assess|admission|^upi/)
  const nameAt = find(/^(full|student|learner)?s?name$/)
  if (phoneAt < 0) return { ok: false, error: 'The file needs a "Parent Phone" column.' }
  if (nameAt < 0 && numberAt < 0) return { ok: false, error: 'The file needs a "Name" or an "Assessment Number" column.' }

  const byNumber = new Map<string, PhoneLearner[]>()
  const byName = new Map<string, PhoneLearner[]>()
  const put = (map: Map<string, PhoneLearner[]>, key: string, l: PhoneLearner) => { if (key) map.set(key, [...(map.get(key) ?? []), l]) }
  for (const l of learners) {
    put(byNumber, numberKey(l.admission_number), l)
    put(byName, nameKey(l.name), l)
  }

  const taken = new Set<string>()
  const rows: PhoneRow[] = []
  body.forEach((cells, i) => {
    const typed = cells[phoneAt] ?? ''
    const name = nameAt >= 0 ? cells[nameAt] ?? '' : ''
    const assessmentNumber = numberAt >= 0 ? cells[numberAt] ?? '' : ''
    // A learner with no phone in the file has nothing to import.
    if (!typed || (!name && !assessmentNumber)) return
    const exact = byNumber.get(numberKey(assessmentNumber)) ?? []
    const found = exact.length === 1 ? exact : byName.get(nameKey(name)) ?? []
    let learnerId = found.length === 1 ? found[0].id : null
    let problem: PhoneRow['problem'] = found.length === 0 ? 'not-found' : found.length > 1 ? 'same-name' : null
    if (learnerId && taken.has(learnerId)) { learnerId = null; problem = 'repeated' }
    if (learnerId) taken.add(learnerId)
    rows.push({ row: i + 2, name, assessmentNumber, typed, phone: localMobile(typed), learnerId, problem })
  })
  return rows.length ? { ok: true, rows } : { ok: false, error: 'No phone numbers were found in the file.' }
}
