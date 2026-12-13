import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { parseMarkInput } from '../lib/marks-entry.ts'

// saveMarks runs against a small fake database; the login check is faked too.
const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true })
registerHooks({
  resolve: (spec, ctx, next) => {
    if (spec === '@/lib/supabase/server') return stub('export const createClient = async () => globalThis.fakeDb')
    if (spec === '@/lib/server/access') return stub(`
      export const isUuid = (v) => typeof v === 'string' && v.length === 36
      export const getClassAccess = async () => globalThis.fakeAccess
      export const canEditSubject = (a, id) => a.allSubjects || a.subjectIds.includes(id)
      export const logActivity = async () => {}`)
    if (spec === '@/lib/server/rate-limit') return stub('export const clientIp = async () => "ip"; export const consumeQuota = async () => true')
    return spec.startsWith('@/lib/') ? next(new URL(`../${spec.slice(2)}.ts`, import.meta.url).href, ctx) : next(spec, ctx)
  },
})
const { saveMarks } = await import('../app/actions/marks.ts')
const { getLevelByTotal } = await import('../lib/grading-utils.ts')

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const [SESSION, OTHER_SESSION, CLASS, L1, L2, MAT, ENG] = [1, 2, 3, 4, 5, 6, 7].map(id)
let db

function query(table) {
  const filters = []
  let action = 'select'
  const rows = () => db[table].filter((r) => filters.every((f) => f(r)))
  const q = {
    select: () => q,
    eq: (k, v) => (filters.push((r) => r[k] === v), q),
    in: (k, vs) => (filters.push((r) => vs.includes(r[k])), q),
    maybeSingle: async () => ({ data: rows()[0] ?? null }),
    delete: () => ((action = 'delete'), q),
    upsert: async (list) => {
      for (const n of list) {
        db[table] = db[table].filter((r) => !(r.session_id === n.session_id && r.learner_id === n.learner_id && r.subject_id === n.subject_id))
        db[table].push(n)
      }
      return { error: null }
    },
    then: (ok) => {
      const found = rows()
      if (action === 'delete') db[table] = db[table].filter((r) => !found.includes(r))
      ok({ data: found, error: null })
    },
  }
  return q
}
const mark = (s, l, sub, score) => ({ session_id: s, learner_id: l, subject_id: sub, score })
const left = () => db.marks.map((m) => `${m.session_id === SESSION ? 'this' : 'other'}:${m.learner_id === L1 ? 'L1' : 'L2'}:${m.subject_id === MAT ? 'MAT' : 'ENG'}:${m.score}`).sort()

beforeEach(() => {
  db = {
    sessions: [{ id: SESSION, class_id: CLASS, exam_type_id: null, term: 'Term 3', year: 2026, is_locked: false, deadline_datetime: null }],
    subjects: [{ id: MAT, class_id: CLASS }, { id: ENG, class_id: CLASS }],
    learners: [L1, L2].map((l) => ({ id: l, classes: { school_id: 'S' } })),
    teacher_deadline_overrides: [],
    marks: [mark(SESSION, L1, MAT, 47), mark(SESSION, L1, ENG, 60), mark(SESSION, L2, MAT, 55), mark(OTHER_SESSION, L1, MAT, 30)],
  }
  globalThis.fakeDb = { from: query }
  globalThis.fakeAccess = { schoolActive: true, schoolId: 'S', allSubjects: true, subjectIds: [] }
})

test('a typed mark is never changed to a different one', () => {
  assert.deepEqual(parseMarkInput('', 0, 100), { kind: 'empty' })
  for (const [raw, value] of [['0', 0], ['100', 100], ['85', 85], ['45.5', 46]]) assert.deepEqual(parseMarkInput(raw, 0, 100), { kind: 'valid', value })
  for (const raw of ['850', '101', '-5', 'abc']) assert.equal(parseMarkInput(raw, 0, 100).kind, 'invalid')
  for (const raw of ['0', '5']) assert.equal(parseMarkInput(raw, 1, 4).kind, 'invalid')
})

test('clearing a mark removes only that mark', async () => {
  const res = await saveMarks(SESSION, [{ learnerId: L1, subjectId: MAT, score: null }, { learnerId: L2, subjectId: MAT, score: 0 }])
  assert.equal(res.success, true)
  assert.deepEqual(left(), ['other:L1:MAT:30', 'this:L1:ENG:60', 'this:L2:MAT:0'])
})

test('clearing obeys the same rules as saving', async () => {
  const before = left()
  const clear = () => saveMarks(SESSION, [{ learnerId: L1, subjectId: MAT, score: null }])
  db.sessions[0].is_locked = true
  assert.equal((await clear()).success, false)
  db.sessions[0].is_locked = false
  globalThis.fakeAccess = { ...globalThis.fakeAccess, allSubjects: false, subjectIds: [ENG] }
  assert.equal((await clear()).success, false)
  globalThis.fakeAccess = null
  assert.equal((await clear()).success, false)
  assert.deepEqual(left(), before)
})

test('undefined or text scores are refused, not treated as cleared', async () => {
  const before = left()
  for (const score of [undefined, '', '47', 101, Number.NaN]) assert.equal((await saveMarks(SESSION, [{ learnerId: L1, subjectId: MAT, score }])).success, false)
  assert.deepEqual(left(), before)
})

test('overall level counts only the subjects with a mark', () => {
  assert.equal(getLevelByTotal(489, 8, 'Grade 9 EAST', 'X').level, 'ME1') // 61.1 average, one paper missing
  assert.equal(getLevelByTotal(489, 9, 'Grade 9 EAST', 'X').level, 'ME2')
  assert.equal(getLevelByTotal(0, 0, 'Grade 9 EAST', 'X'), null) // no marks: no level
})
