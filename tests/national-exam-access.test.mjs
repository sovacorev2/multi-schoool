import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nationalExamScope } from '../lib/national-exam-access.ts'
import { learningAreasForSubject } from '../lib/national-exams.ts'

test('admin and class teacher: every learning area', () => {
  for (const pinManaged of [true, false]) {
    assert.equal(nationalExamScope({ role: 'admin', pinManaged, isClassTeacher: false }), 'all')
    assert.equal(nationalExamScope({ role: 'teacher', pinManaged, isClassTeacher: true }), 'all')
    assert.equal(nationalExamScope({ role: 'class', pinManaged, isClassTeacher: true }), 'all')
  }
})

test('subject teacher (PIN): own learning areas only', () => {
  for (const pinManaged of [true, false]) assert.equal(nationalExamScope({ role: 'teacher', pinManaged, isClassTeacher: false }), 'own')
})

test('PIN school: the shared class password does not unlock every area', () => {
  assert.equal(nationalExamScope({ role: 'class', pinManaged: true, isClassTeacher: false }), 'own')
})

test('school without PINs: class password counts as the class teacher', () => {
  assert.equal(nationalExamScope({ role: 'class', pinManaged: false, isClassTeacher: false }), 'all')
})

// Real Grade 9 subject names found on the live system (Dec 2026).
const KJSEA_CASES = {
  ENG: ['ENGLISH'], KIS: ['KISWAHILI'], MAT: ['MATHEMATICS', 'MATHS'],
  ISC: ['INTEGRATED SCIENCE', 'INT/SCIENCE', 'INTERGRATED SCIENCE', 'I/SCIENCE', 'INT.SCIENCE'],
  SST: ['SOCIAL STUDIES'],
  REL: ['RELIGIOUS EDUCATION', 'CHRISTIAN RELIGIOUS EDUCATION', 'CRE', 'RELIGIOUS STUDIES', 'C.R.E'],
  PTS: ['PRE-TECHNICAL STUDIES', 'PRETECHNICAL STUDIES', 'PRE-TECHNICAL', 'P/TECH', 'PRETECHNICAL', 'PRETEC.STUDIES', 'PRE-TECH', 'PRE TECHNICAL', 'PRE -TECHNICAL'],
  AGN: ['AGRICULTURE', 'AGR/NU', 'AGRICULTURE AND NUTRITION', 'AGRICULTURE & NUTRITION'],
  CAS: ['CREATIVE ARTS', 'CREATIVE ARTS AND SPORTS', 'CAS', 'CREATIVE ARTS & SPORTS', 'CASS'],
}

test('KJSEA: every real Grade 9 subject name maps to exactly its learning area', () => {
  for (const [code, names] of Object.entries(KJSEA_CASES)) {
    for (const n of names) assert.deepEqual(learningAreasForSubject('KJSEA', n), [code], n)
  }
})

test('KPSEA: real Grade 6 subject names', () => {
  const cases = {
    ENG: ['ENGLISH', 'ENGLISH ACTIVITIES'], KIS: ['KISWAHILI', 'KISWAHILI ACTIVITIES'], MAT: ['MATHEMATICS', 'MATHS', 'MATHEMATICS ACTIVITIES'],
    ISC: ['SCIENCE', 'SCIENCE & TECHNOLOGY', 'SCIENCE & TECH', 'SCIENCE AND TECHNOLOGY', 'SCIENCE&TECHNOLOGY', 'SCIENCE/TECH', 'INTERGRATED SCIENCE',
      'AGRICULTURE', 'AGRICULTURE & NUTRITION', 'AGRICULTURE AND NUTRITION', 'AGR/NU', 'AGRICULTURE/NUTRITION', 'AGRICULTURE $NUTRITION', 'AGRICULTURE & NUTRITION ACTIVITIES'],
    CSS: ['SOCIAL STUDIES', 'CREATIVE ARTS', 'CHRISTIAN RELIGIOUS EDUCATION', 'RELIGIOUS EDUCATION', 'CREATIVE ACTIVITIES', 'CRE', 'CREATIVE ARTS AND SPORTS',
      'SSRE', 'RELIGIOUS STUDIES', 'RELIGIOUS ACTIVITIES', 'CAS', 'SST/RE', 'SST', 'SOCIAL STUDIES/CRE', 'SOCIAL STUDIES,', 'SOCIAL STUDIES ACTIVITIES',
      'RELIGIOUS EDUCATION,', 'RELIGIOUS EDUCATION ACTIVITIES', 'RELIGIOUS', 'CREATIVE ARTS & SPORTS ACTIVITIES', 'CREATIVE ARTS & SPORTS', 'CASSRE', 'C/A'],
  }
  for (const [code, names] of Object.entries(cases)) {
    for (const n of names) assert.deepEqual(learningAreasForSubject('KPSEA', n), [code], n)
  }
})

test('combined subjects count for each of their areas (KJSEA)', () => {
  assert.deepEqual(learningAreasForSubject('KJSEA', 'SST/RE'), ['SST', 'REL'])
  assert.deepEqual(learningAreasForSubject('KJSEA', 'SOCIAL STUDIES/CRE'), ['SST', 'REL'])
  assert.deepEqual(learningAreasForSubject('KJSEA', 'CASSRE'), ['SST', 'REL', 'CAS'])
})

test('unknown or unexamined subjects give no learning area', () => {
  for (const n of ['PPI', 'INTERGRATED ACTIVITIES', '', 'COMPUTER SCIENCE', 'FRENCH']) {
    assert.deepEqual(learningAreasForSubject('KJSEA', n), [], n)
    assert.deepEqual(learningAreasForSubject('KPSEA', n), [], n)
  }
})

test('Creative Arts is never read as CRE (Religious Education)', () => {
  assert.deepEqual(learningAreasForSubject('KJSEA', 'CREATIVE ARTS'), ['CAS'])
  assert.deepEqual(learningAreasForSubject('KJSEA', 'Creative Arts & Sports'), ['CAS'])
})
