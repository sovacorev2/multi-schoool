import test from 'node:test'
import assert from 'node:assert/strict'
import { classesInGrade, combineExams, examsOf, movers } from '../lib/combined-exams.ts'
import { combinedExamsCsv, combinedExamsHtml } from '../lib/combined-exams-print.ts'

const EAST = 'east', WEST = 'west'
const classes = [{ id: EAST, name: 'Grade 8 EAST' }, { id: WEST, name: 'Grade 8 WEST' }]
const subjects = [
  { id: 'em', name: 'Maths', class_id: EAST }, { id: 'ee', name: 'English', class_id: EAST },
  { id: 'wm', name: 'MATHS ', class_id: WEST }, { id: 'we', name: 'English', class_id: WEST },
]
const type = { opener: { name: 'OPENER', display_order: 1 }, mid: { name: 'MID TERM', display_order: 2 } }
const session = (id, class_id, kind, term = 'Term 1', year = 2026) => ({ id, class_id, exam_type_id: kind, term, year, exam_types: type[kind] })
const sessions = [
  session('e3', EAST, 'opener', 'Term 2'), session('e2', EAST, 'mid'), session('e1', EAST, 'opener'),
  session('w1', WEST, 'opener'), session('w2', WEST, 'mid'),
]
const learner = (id, class_id = EAST, extra = {}) => ({ id, name: id, class_id, status: 'active', class_since_year: null, ...extra })
const mark = (session_id, learner_id, subject_id, score) => ({ session_id, learner_id, subject_id, score })
const run = (over) => combineExams({ exams: examsOf(sessions).slice(0, 2), classes, sessions, subjects, learners: [], marks: [], classId: EAST, ...over })
const row = (r, id) => r.rows.find((x) => x.id === id)

test('exams are listed once, oldest first', () => {
  assert.deepEqual(examsOf(sessions).map((e) => `${e.name} ${e.term}`), ['OPENER Term 1', 'MID TERM Term 1', 'OPENER Term 2'])
})

test('Grade 1 does not include Grade 10', () => {
  const names = (g) => classesInGrade([{ name: 'Grade 1' }, { name: 'grade 1 RED' }, { name: 'Grade 10' }], g).map((c) => c.name)
  assert.deepEqual(names('Grade 1'), ['Grade 1', 'grade 1 RED'])
})

test('every exam counts equally, per subject', () => {
  const r = run({ learners: [learner('Ann')], marks: [mark('e1', 'Ann', 'em', 40), mark('e2', 'Ann', 'em', '60'), mark('e1', 'Ann', 'ee', 80), mark('e2', 'Ann', 'ee', 90)] })
  const ann = row(r, 'Ann')
  assert.equal(ann.subjects.MATHS.average, 50)
  assert.equal(ann.subjects.ENGLISH.average, 85)
  assert.equal(ann.total, 135)
  assert.equal(ann.average, 67.5)
  assert.equal(ann.level.level, 'ME1')
  assert.deepEqual(ann.examAverages, [60, 75])
  assert.equal(ann.change, 15)
  assert.equal(r.classAverage, 67.5)
})

test('a missed exam is not a zero, and is shown', () => {
  const r = run({
    learners: [learner('Ann'), learner('Ben')],
    marks: [mark('e1', 'Ann', 'em', 50), mark('e2', 'Ann', 'em', 60), mark('e2', 'Ben', 'em', 70)],
  })
  const ben = row(r, 'Ben')
  assert.equal(ben.average, 70)
  assert.equal(ben.rank, 1)
  assert.equal(ben.examsSat, 1)
  assert.equal(ben.change, null)
  assert.equal(ben.subjects.MATHS.partial, true)
  assert.equal(row(r, 'Ann').subjects.MATHS.partial, false)
  assert.deepEqual(r.examAverages, [{ average: 50, learners: 1 }, { average: 65, learners: 2 }])
})

test('a real zero counts, an empty mark does not', () => {
  const r = run({ learners: [learner('Ann')], marks: [mark('e1', 'Ann', 'em', 0), mark('e2', 'Ann', 'em', 60), mark('e1', 'Ann', 'ee', null), mark('e2', 'Ann', 'ee', 50)] })
  assert.equal(row(r, 'Ann').subjects.MATHS.average, 30)
  assert.equal(row(r, 'Ann').subjects.ENGLISH.average, 50)
})

test('equal learners share a position, the next one is skipped', () => {
  const thirds = (id) => [mark('e1', id, 'em', 33), mark('e2', id, 'em', 34), mark('e1', id, 'ee', 70), mark('e2', id, 'ee', 71)]
  const r = run({
    learners: ['Top', 'Ann', 'Ben', 'Low'].map((n) => learner(n)),
    marks: [mark('e1', 'Top', 'em', 99), mark('e1', 'Top', 'ee', 99), ...thirds('Ann'), ...thirds('Ben'), mark('e1', 'Low', 'em', 5)],
  })
  assert.deepEqual(r.rows.map((x) => [x.name, x.rank]), [['Top', 1], ['Ann', 2], ['Ben', 2], ['Low', 4]])
})

test('a learner who changed stream keeps the exam sat in the old one', () => {
  const data = { learners: [learner('Moved', WEST)], marks: [mark('e1', 'Moved', 'em', 40), mark('w2', 'Moved', 'wm', 80)] }
  const west = row(run({ ...data, classId: WEST }), 'Moved')
  assert.equal(west.examsSat, 2)
  assert.equal(west.subjects.MATHS.average, 60)
  assert.equal(row(run({ ...data, classId: EAST }), 'Moved'), undefined)
  assert.equal(run({ ...data, classId: null }).rows.length, 1)
})

test('promoted learners stay on the old exams; new arrivals are not listed', () => {
  const r = run({
    learners: [learner('Promoted', 'grade9', { class_since_year: 2027 }), learner('New', EAST, { class_since_year: 2027 }), learner('Absent'), learner('Left', EAST, { status: 'completed' })],
    marks: [mark('e1', 'Promoted', 'em', 55)],
  })
  assert.deepEqual(r.rows.map((x) => x.name), ['Promoted'])
  assert.deepEqual(r.withoutMarks, ['Absent'])
})

test('the same paper in two streams is counted once, from the learner\'s own class', () => {
  const r = run({ learners: [learner('Ann')], marks: [mark('w1', 'Ann', 'wm', 10), mark('e1', 'Ann', 'em', 60)] })
  assert.equal(row(r, 'Ann').subjects.MATHS.average, 60)
})

test('St Belvia positions are levels', () => {
  const r = run({ schoolName: 'St Belvia', learners: [learner('Ann'), learner('Ben')], marks: [mark('e1', 'Ann', 'em', 95), mark('e1', 'Ben', 'em', 91)] })
  assert.deepEqual(r.rows.map((x) => x.rank), [1, 1])
  assert.equal(r.positionsOutOf, 8)
})

test('St Mary\'s Nambale: a total between two bands still has a level', () => {
  const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => ({ id: n, name: n, class_id: EAST }))
  const marks = six.flatMap((s, i) => [mark('e1', 'Ann', s.id, 75), mark('e2', 'Ann', s.id, i === 0 ? 76 : 75)])
  const r = run({ schoolName: "St Mary's Nambale", classes: [{ id: EAST, name: 'Grade 5 EAST' }], subjects: six, learners: [learner('Ann')], marks })
  assert.equal(row(r, 'Ann').total, 450.5)
  assert.ok(row(r, 'Ann').level)
})

test('points schools keep points from 1 to 4', () => {
  const r = run({ schoolName: 'Kimwanga RC', classes: [{ id: EAST, name: 'Grade 2' }], learners: [learner('Ann')], marks: [mark('e1', 'Ann', 'em', 3), mark('e2', 'Ann', 'em', 4)] })
  assert.equal(r.pointsEntry, true)
  assert.equal(row(r, 'Ann').subjects.MATHS.level.level, 'EE')
  assert.equal(row(r, 'Ann').level.level, 'EE')
})

test('most improved and most dropped', () => {
  const l = (id, a, b) => [mark('e1', id, 'em', a), mark('e2', id, 'em', b)]
  const r = run({ learners: ['Up', 'More', 'Down', 'Same'].map((n) => learner(n)), marks: [...l('Up', 40, 50), ...l('More', 40, 70), ...l('Down', 60, 40), ...l('Same', 50, 50)] })
  const m = movers(r.rows)
  assert.deepEqual(m.improved.map((x) => x.name), ['More', 'Up'])
  assert.deepEqual(m.dropped.map((x) => x.name), ['Down'])
})

test('no exams or no marks does not crash', () => {
  const r = run({ learners: [learner('Ann')] })
  assert.deepEqual([r.rows.length, r.classAverage, r.subjects.length, r.withoutMarks.length], [0, 0, 0, 1])
  assert.equal(combineExams({ exams: [], classes: [], sessions: [], subjects: [], learners: [], marks: [], classId: null }).rows.length, 0)
})

test('print and spreadsheet: names cannot run code, the missed exam is marked', () => {
  const r = run({ learners: [learner('<img src=x>'), learner('=HYPERLINK("x")'), learner('Full')], marks: [mark('e1', '<img src=x>', 'em', 50), mark('e1', '=HYPERLINK("x")', 'em', 40), mark('e1', 'Full', 'em', 30), mark('e2', 'Full', 'em', 30)] })
  const html = combinedExamsHtml(r, { school: 'S & T', scope: 'Grade 8 EAST', showClass: false })
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('S &amp; T') && html.includes('1 of 2') && html.includes('50*'))
  const csv = combinedExamsCsv(r, false)
  assert.ok(csv.includes('"\'=HYPERLINK(""x"")"'))
  assert.equal(csv.split('\r\n').length, 4)
})

test('girls only: positions stay out of everyone, averages are the girls\' own', () => {
  const data = {
    learners: [learner('Ben', EAST, { gender: 'Male' }), learner('Ann', EAST, { gender: 'F' }), learner('Cate', EAST, { gender: 'female' }), learner('Unknown'), learner('Absent girl', EAST, { gender: 'F' }), learner('Absent boy', EAST, { gender: 'M' })],
    marks: [mark('e1', 'Ben', 'em', 90), mark('e1', 'Ann', 'em', 70), mark('e1', 'Unknown', 'em', 60), mark('e1', 'Cate', 'em', 50), mark('e1', 'Ben', 'ee', 90)],
  }
  const girls = run({ ...data, gender: 'F' })
  assert.deepEqual(girls.rows.map((r) => [r.name, r.rank]), [['Ann', 2], ['Cate', 4]])
  assert.equal(girls.classAverage, 60)
  assert.deepEqual(girls.subjects.map((s) => [s.name, s.average]), [['Maths', 60]])
  assert.deepEqual(girls.examAverages[0], { average: 60, learners: 2 })
  assert.deepEqual(girls.withoutMarks, ['Absent girl'])
  assert.equal(girls.listed.length, 6)
  assert.deepEqual(run({ ...data, gender: 'M' }).rows.map((r) => [r.name, r.rank]), [['Ben', 1]])
  assert.equal(run(data).rows.length, 4)
})

test('confirmed subjects share a column across streams, in the school order', () => {
  const coded = [
    { id: 'em', name: 'MATHS', class_id: EAST, standard_code: 'MAT', sort_order: 1 }, { id: 'ee', name: 'CRE', class_id: EAST, standard_code: 'REL', sort_order: 2 },
    { id: 'wm', name: 'MATHEMATICS', class_id: WEST, standard_code: 'MAT', sort_order: 1 }, { id: 'we', name: 'IRE', class_id: WEST, standard_code: 'REL', sort_order: 2 },
  ]
  // Moved from WEST to EAST between the two exams
  const marks = [mark('w1', 'Ann', 'wm', 40), mark('w1', 'Ann', 'we', 50), mark('e2', 'Ann', 'em', 60), mark('e2', 'Ann', 'ee', 70)]
  const r = run({ subjects: coded, learners: [learner('Ann')], marks })
  assert.deepEqual(r.subjects.map((s) => [s.name, s.average]), [['MATHS', 50], ['CRE', 60]])
  // Not confirmed: four separate subjects, as before
  assert.equal(run({ subjects: coded.map(({ standard_code, sort_order, ...s }) => s), learners: [learner('Ann')], marks }).subjects.length, 4)
})
