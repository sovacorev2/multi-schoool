import test from 'node:test'
import assert from 'node:assert/strict'
import { examsOf } from '../lib/combined-exams.ts'
import { hasPathways, rankPathways } from '../lib/pathway-rankings.ts'
import { pathwaysCsv, pathwaysHtml } from '../lib/pathway-rankings-print.ts'
import { pathwayAreas } from '../lib/pathways.ts'

const CODES = ['ENG', 'KIS', 'MAT', 'SCI', 'PTS', 'AGN', 'SST', 'CA', 'REL']
const classes = [{ id: 'e', name: 'Grade 8 EAST' }, { id: 'w', name: 'Grade 8 WEST' }]
const EAST = ['ENGLISH', 'KISWAHILI', 'MATHS', 'INT/SCIENCE', 'P/TECH', 'AGR/NU', 'SST', 'CREATIVE ARTS', 'CRE']
const WEST = ['ENG', 'KISW', 'MATHEMATICS', 'INTEGRATED SCIENCE', 'PRE-TECHNICAL', 'AGRICULTURE', 'SOCIAL STUDIES', 'CAS', 'IRE']
const subjects = [...EAST.map((name, i) => ({ id: `e${i}`, class_id: 'e', name, standard_code: CODES[i] })), ...WEST.map((name, i) => ({ id: `w${i}`, class_id: 'w', name, standard_code: CODES[i] }))]
const session = (id, class_id, n) => ({ id, class_id, exam_type_id: `x${n}`, term: 'Term 1', year: 2026, exam_types: { name: `EXAM ${n}`, display_order: n } })
const sessions = [session('e-1', 'e', 1), session('e-2', 'e', 2), session('w-1', 'w', 1)]
const learner = (id, class_id = 'e', gender = 'F') => ({ id, name: id, class_id, gender, status: 'active', class_since_year: null })
// ENG KIS MAT SCI PTS AGN SST CA REL; null = no mark
const sat = (s, who, scores) => scores.flatMap((score, i) => (score === null ? [] : [{ session_id: s, learner_id: who, subject_id: `${s[0]}${i}`, score }]))
const run = (o) => rankPathways({ exams: examsOf(sessions).slice(0, 1), classes, sessions, subjects, learners: [], marks: [], classId: 'e', ...o })
const list = (r, name) => r.pathways.find((p) => p.name === name)

test('only Grades 7 to 9 have pathways', () => {
  assert.deepEqual(['Grade 7', 'Grade 9 BLUE', 'Grade 6', 'Grade 10', 'PP1', null].map(hasPathways), [true, true, false, false, false, false])
})

test('a subject counts as what the school confirmed, else by its name', () => {
  assert.deepEqual(pathwayAreas({ name: 'P/TECH' }), ['PTS'])
  assert.deepEqual(pathwayAreas({ name: 'BOOK WORK', standard_code: 'SCI' }), ['ISC'])
  assert.deepEqual(pathwayAreas({ name: 'SSRE', standard_code: 'SST_REL' }), ['SST', 'REL'])
  assert.deepEqual(pathwayAreas({ name: 'MATHS CLUB', standard_code: 'OTHER' }), [])
})

test('each pathway ranks on its own subjects, by average', () => {
  const r = run({ learners: [learner('Sci'), learner('Arts')], marks: [...sat('e-1', 'Sci', [40, 40, 90, 80, 70, 60, 40, 40, 40]), ...sat('e-1', 'Arts', [90, 80, 30, 50, 50, 30, 60, 100, 70])] })
  const stem = list(r, 'STEM')
  assert.deepEqual(stem.rows.map((x) => [x.rank, x.name, x.average]), [[1, 'Sci', 75], [2, 'Arts', 40]])
  assert.deepEqual(stem.rows[0].marks, [90, 80, 60, 70])
  assert.equal(stem.rows[0].points, 7 + 6 + 5 + 6)
  assert.deepEqual(list(r, 'Arts & Sports').rows.map((x) => [x.name, x.average]), [['Arts', 80], ['Sci', 50]])
  assert.deepEqual(list(r, 'Social Sciences').rows.map((x) => [x.name, x.average]), [['Arts', 70], ['Sci', 46]])
})

test('a missing subject: not ranked there, but ranked where complete', () => {
  const r = run({ learners: [learner('NoAgn'), learner('Nothing')], marks: sat('e-1', 'NoAgn', [50, 50, 50, 50, 50, null, 50, 50, 50]) })
  assert.deepEqual(list(r, 'STEM').rows, [])
  assert.deepEqual(list(r, 'STEM').incomplete.map((x) => [x.name, x.missing]), [['NoAgn', ['Agriculture & Nutrition']]])
  assert.equal(list(r, 'Arts & Sports').rows.length, 1)
  assert.deepEqual(r.withoutMarks, ['Nothing'])
})

test('a zero is a mark, not a missing one', () => {
  const r = run({ learners: [learner('Zero')], marks: sat('e-1', 'Zero', [0, 0, 0, 0, 0, 0, 0, 0, 0]) })
  assert.equal(list(r, 'STEM').rows[0].average, 0)
  assert.equal(list(r, 'STEM').incomplete.length, 0)
})

test('several exams: the average, and a missed exam is not a zero', () => {
  const r = run({ exams: examsOf(sessions), learners: [learner('Both'), learner('One')], marks: [...sat('e-1', 'Both', Array(9).fill(40)), ...sat('e-2', 'Both', Array(9).fill(60)), ...sat('e-2', 'One', Array(9).fill(55))] })
  assert.deepEqual(list(r, 'STEM').rows.map((x) => [x.rank, x.name, x.average]), [[1, 'One', 55], [2, 'Both', 50]])
})

test('whole grade: streams with different spellings, shared positions, gender', () => {
  const r = { classId: null, learners: [learner('Ann'), learner('Wes', 'w', 'M'), learner('Zoe')], marks: [...sat('e-1', 'Ann', Array(9).fill(60)), ...sat('w-1', 'Wes', Array(9).fill(60)), ...sat('e-1', 'Zoe', Array(9).fill(50))] }
  assert.deepEqual(list(run(r), 'STEM').rows.map((x) => [x.rank, x.name, x.className]), [[1, 'Ann', 'Grade 8 EAST'], [1, 'Wes', 'Grade 8 WEST'], [3, 'Zoe', 'Grade 8 EAST']])
  // Nothing confirmed yet: names are enough
  assert.equal(list(run({ ...r, subjects: subjects.map(({ standard_code, ...s }) => s) }), 'STEM').rows.length, 3)
  const girls = run({ ...r, gender: 'F' })
  assert.deepEqual(list(girls, 'STEM').rows.map((x) => [x.rank, x.name]), [[1, 'Ann'], [3, 'Zoe']])
  assert.equal(girls.listed.length, 3)
})

test('print and spreadsheet say it is an estimate, and names cannot run code', () => {
  const r = run({ learners: [learner('<img src=x>'), learner('=1+1')], marks: [...sat('e-1', '<img src=x>', Array(9).fill(60)), ...sat('e-1', '=1+1', [50, 50, null, 50, 50, 50, 50, 50, 50])] })
  const html = pathwaysHtml(r, { school: 'S & T', scope: 'Grade 8 EAST', showClass: false })
  assert.ok(!html.includes('<img') && html.includes('S &amp; T'))
  assert.equal(html.match(/School estimate only/g).length, 3)
  assert.ok(html.includes('=1+1 (Mathematics)'))
  const csv = pathwaysCsv(r)
  assert.ok(csv.includes('STEM (school estimate)') && csv.includes(`"Incomplete","'=1+1","Grade 8 EAST","Missing: Mathematics"`))
})
