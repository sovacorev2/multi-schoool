import test from 'node:test'
import assert from 'node:assert/strict'
import { alignSubjects, findClashes, isStandardCode, OTHER, standardChoices, standardSubjects, subjectLevel, subjectsByLevel, suggestCode } from '../lib/standard-subjects.ts'

const row = (id, class_id, name, standard_code = null, sort_order = null) => ({ id, class_id, name, standard_code, sort_order })
const nameOf = (r, id) => r.subjects.find((s) => s.id === id).name

test('recognises the spellings schools really use', () => {
  const real = {
    MAT: ['MATHS', 'MATHETHICS', '3 MATH', 'NUMBER WORK', 'MATHEMATICAL ACTIVITIES GRADE 2'],
    KIS: ['KISW', 'KIWAHILI', '1 KISWAHILI', 'SHUGHULI ZA KISWAHILI'],
    KUS: ['KUSOMA', 'KUS', '9 KUSOMA'],
    ENG: ['ENG', 'ENGLISH LANGUAGE ACTIVITIES'],
    LAN: ['LANGUGE', 'LANGUAGE ACTIVITIES'],
    ENV: ['ENVIROMENTAL', 'ENVI', '7 ENVIRONMENTAL'],
    REL: ['CRE', 'C. R. E', 'CRE/IRE', 'IRE', 'HRE', '4 CRE', 'REA', 'REL', 'RELIGIOUS EDUCATION,', 'CRISTIAN RELIGIOUS EDUCATION'],
    CA: ['C/A', 'CASS', 'CA&S', 'CREATICE ARTS', 'PSCHOMOTOR ACTIVITIES', 'CREATIVE ARTS $ SPORTS'],
    SCI: ['I/SCI', 'INT/SCIENCE', 'SCIENCE $ TECHNOLOGY', 'SCI&TECH'],
    PTS: ['P/TEC', 'PRETEC.STUDIES', 'PRE -TECHNICAL'],
    AGN: ['AGR/NU', 'AGRICULTURE $NUTRITION'],
    SST: ['SST', 'SOCIAL STUDIES,'],
    READ: ['4 READING', 'READING LITREACY'],
    LIT: ['LITERACY ACTIVITIES'],
    SST_REL: ['SSRE', 'SST/RE', 'SOCIAL/CRE', 'SOCIAL STUDIES AND CRE'],
    ENV_REL: ['ENVIRONMENTAL & R.E ACTIVITIES', 'ENVIRONMENTAL $RELIGIOUS'],
    SCI_AGN: ['SCI/AGRICULTURE'],
    CA_SST_REL: ['CASSRE'],
  }
  for (const [code, names] of Object.entries(real)) for (const n of names) assert.equal(suggestCode(n), code, n)
  for (const n of ['INTEGRATED LEARNING AREAS', 'GRA', 'LUG', 'PPI', 'LIBRARY', 'FRENCH', 'HOME SCIENCE', 'COMPUTER SCIENCE', '', '  ', '12'])
    assert.equal(suggestCode(n), null, n)
})

test('the standard names of every level match themselves', () => {
  for (const level of ['pre', 'lower', 'upper', 'junior']) {
    const list = standardSubjects(level)
    assert.equal(new Set(list.map((s) => s.code)).size, list.length)
    for (const s of list) {
      assert.equal(suggestCode(s.label), s.code, s.label)
      assert.match(s.code, /^[A-Z]+(_[A-Z]+)*$/)
      assert.ok(isStandardCode(s.code))
    }
  }
  assert.equal(isStandardCode(OTHER), false)
  const { own, rest } = standardChoices('lower')
  assert.ok(rest.some((s) => s.code === 'PTS') && !rest.some((s) => own.some((o) => o.code === s.code)))
})

test('levels come from the class name', () => {
  const cases = { PP1: 'pre', 'PP 2 EAST': 'pre', PlayGroup: 'pre', 'Grade 1': 'lower', 'GRD3': 'lower', 'Grade 4 B': 'upper', 'Grade 9 BLUE': 'junior', 'Grade 10': 'other', 'Form 2': 'other' }
  for (const [name, level] of Object.entries(cases)) assert.equal(subjectLevel(name), level, name)
})

test('before anything is confirmed, streams line up by name, A to Z', () => {
  const r = alignSubjects([row(1, 'a', 'MATHS'), row(2, 'b', 'Maths '), row(3, 'b', 'MATHEMATICS'), row(4, 'a', 'ENGLISH')])
  assert.deepEqual(r.names.map((n) => n.toUpperCase()), ['ENGLISH', 'MATHEMATICS', 'MATHS'])
  assert.equal(nameOf(r, 1), nameOf(r, 2))
})

test('confirmed subjects line up whatever the spelling, under the commonest name', () => {
  const rows = [row(1, 'a', 'MATHS', 'MAT'), row(2, 'b', 'MATHEMATICS', 'MAT'), row(3, 'c', 'MATHEMATICS', 'MAT'), row(4, 'a', 'CRE', 'REL'), row(5, 'b', 'IRE', 'REL'), row(6, 'c', 'CRE', 'REL')]
  assert.deepEqual(alignSubjects(rows).names, ['CRE', 'MATHEMATICS'])
  assert.deepEqual(alignSubjects(rows, 'a').names, ['CRE', 'MATHS'])
  assert.equal(rows[0].name, 'MATHS') // the rows passed in are not changed
})

test('a subject not yet confirmed still joins the ones spelled the same', () => {
  const r = alignSubjects([row(1, 'a', 'MATHS', 'MAT'), row(2, 'b', 'MATHS'), row(3, 'c', 'MATHEMATICS', 'MAT')])
  assert.equal(r.names.length, 1)
})

test('two subjects of one class are never joined', () => {
  // CRE is Religious Education in class a; IRE there is separate, though it is
  // the Religious Education of class b.
  const r = alignSubjects([row(1, 'a', 'CRE', 'REL'), row(2, 'a', 'IRE', OTHER), row(3, 'b', 'IRE', 'REL')])
  assert.notEqual(nameOf(r, 1), nameOf(r, 2))
  assert.equal(nameOf(r, 1), nameOf(r, 3))
  // Even if the data itself is wrong
  for (const bad of [
    [row(1, 'a', 'MATHS', 'MAT'), row(2, 'a', 'MATHEMATICS', 'MAT')],
    [row(1, 'a', 'Maths'), row(2, 'a', 'MATHS ')],
    [row(1, 'a', 'MATHEMATICS', 'MAT'), row(2, 'a', 'MATHS'), row(3, 'b', 'MATHS', 'MAT')],
  ]) {
    const x = alignSubjects(bad)
    assert.notEqual(nameOf(x, 1).toUpperCase().trim(), nameOf(x, 2).toUpperCase().trim())
  }
})

test("the school's order wins, then A to Z", () => {
  const r = alignSubjects([row(1, 'a', 'ENGLISH', 'ENG', 2), row(2, 'a', 'MATHS', 'MAT', 1), row(3, 'b', 'MATH', 'MAT', 1), row(4, 'a', 'ZOO'), row(5, 'a', 'ART')])
  assert.deepEqual(r.names, ['MATH', 'ENGLISH', 'ART', 'ZOO'])
})

test('subjects by level, with suggestions, and clashes for the admin to settle', () => {
  const classes = [{ id: 'a', name: 'Grade 7 A' }, { id: 'b', name: 'Grade 8' }, { id: 'p', name: 'PP1' }]
  const levels = subjectsByLevel(classes, [row(1, 'a', 'MATHS', 'MAT'), row(2, 'b', 'MATHS'), row(3, 'b', 'MATHEMATICS'), row(4, 'p', 'LIBRARY', OTHER)])
  assert.deepEqual(levels.map((l) => l.level), ['pre', 'junior'])
  assert.deepEqual(levels[0].spellings, [{ name: 'LIBRARY', classIds: ['p'], code: OTHER, suggested: null }])
  assert.deepEqual(levels[1].spellings.map((s) => [s.name, s.code, s.suggested]), [['MATHEMATICS', null, 'MAT'], ['MATHS', null, 'MAT']])
  const clashes = findClashes(levels[1].spellings.map((s) => ({ ...s, code: s.suggested })))
  assert.deepEqual(clashes, [{ classId: 'b', code: 'MAT', names: ['MATHEMATICS', 'MATHS'] }])
  assert.deepEqual(findClashes([{ name: 'A', classIds: ['b'], code: OTHER }, { name: 'B', classIds: ['b'], code: OTHER }]), [])
})
