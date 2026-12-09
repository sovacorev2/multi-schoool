// Run with: npm test   (Node's built-in runner; Node 22.18+/24 runs .ts directly)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseEntry,
  levelForPoints,
  summarizeLearner,
  rankByTotal,
  analyzeAreas,
  gradeNumberFromClassName,
  examForClassName,
  isValidLearningArea,
  isNationalExamCode,
  NATIONAL_EXAMS,
} from '../lib/national-exams.ts'

test('KJSEA accepts points 1-8 and slip levels, case-insensitive', () => {
  assert.deepEqual(parseEntry('KJSEA', '8'), { ok: true, points: 8 })
  assert.deepEqual(parseEntry('KJSEA', ' 1 '), { ok: true, points: 1 })
  assert.deepEqual(parseEntry('KJSEA', 'ee2'), { ok: true, points: 7 })
  assert.deepEqual(parseEntry('KJSEA', 'BE2'), { ok: true, points: 1 })
  assert.deepEqual(parseEntry('KJSEA', ''), { ok: true, points: null })
})

test('KJSEA rejects out-of-range and junk instead of clamping', () => {
  for (const bad of ['0', '9', '75', '-1', '7.5', 'EE', 'abc', '1e1']) {
    const r = parseEntry('KJSEA', bad)
    assert.equal(r.ok, false, `expected "${bad}" to be rejected`)
  }
})

test('KPSEA accepts 1-4 and EE/ME/AE/BE only', () => {
  assert.deepEqual(parseEntry('KPSEA', '4'), { ok: true, points: 4 })
  assert.deepEqual(parseEntry('KPSEA', 'me'), { ok: true, points: 3 })
  assert.equal(parseEntry('KPSEA', '5').ok, false)
  assert.equal(parseEntry('KPSEA', 'EE1').ok, false)
})

test('levelForPoints maps both scales and rejects non-integers', () => {
  assert.equal(levelForPoints('KJSEA', 6)?.level, 'ME1')
  assert.equal(levelForPoints('KPSEA', 2)?.level, 'AE')
  assert.equal(levelForPoints('KJSEA', 6.5), null)
  assert.equal(levelForPoints('KPSEA', 8), null)
  assert.equal(levelForPoints('KJSEA', null), null)
})

test('summarizeLearner totals, mean and overall level', () => {
  const all8 = Object.fromEntries(NATIONAL_EXAMS.KJSEA.learningAreas.map((a) => [a.code, 8]))
  const s = summarizeLearner('KJSEA', all8)
  assert.equal(s.totalPoints, 72)
  assert.equal(s.maxTotal, 72)
  assert.equal(s.meanPoints, 8)
  assert.equal(s.overallLevel?.level, 'EE1')
  assert.equal(s.complete, true)

  const partial = summarizeLearner('KJSEA', { ENG: 7, MAT: 6, KIS: 6, XYZ: 8 })
  assert.equal(partial.totalPoints, 19, 'unknown area codes are ignored')
  assert.equal(partial.areasEntered, 3)
  assert.equal(partial.meanPoints, 6.33)
  assert.equal(partial.overallLevel?.level, 'ME1')
  assert.equal(partial.complete, false)

  const none = summarizeLearner('KPSEA', {})
  assert.equal(none.meanPoints, null)
  assert.equal(none.overallLevel, null)
})

test('rankByTotal uses competition ranking and skips learners with no results', () => {
  const pos = rankByTotal([
    { id: 'a', totalPoints: 60, areasEntered: 9 },
    { id: 'b', totalPoints: 70, areasEntered: 9 },
    { id: 'c', totalPoints: 60, areasEntered: 9 },
    { id: 'd', totalPoints: 50, areasEntered: 9 },
    { id: 'e', totalPoints: 0, areasEntered: 0 },
  ])
  assert.equal(pos.get('b'), 1)
  assert.equal(pos.get('a'), 2)
  assert.equal(pos.get('c'), 2)
  assert.equal(pos.get('d'), 4)
  assert.equal(pos.has('e'), false)
})

test('analyzeAreas counts levels and means per learning area', () => {
  const res = analyzeAreas('KPSEA', [{ ENG: 4, MAT: 1 }, { ENG: 3 }, { ENG: 4, MAT: 9 }])
  const eng = res.find((a) => a.code === 'ENG')
  assert.equal(eng.entered, 3)
  assert.equal(eng.meanPoints, 3.67)
  assert.equal(eng.meanLevel?.level, 'EE')
  assert.deepEqual(eng.levelCounts, { EE: 2, ME: 1, AE: 0, BE: 0 })
  const mat = res.find((a) => a.code === 'MAT')
  assert.equal(mat.entered, 1, 'out-of-range points are ignored')
})

test('class names map to the right grade and exam', () => {
  assert.equal(gradeNumberFromClassName('Grade 9'), 9)
  assert.equal(gradeNumberFromClassName('Grade 9 East'), 9)
  assert.equal(gradeNumberFromClassName('GRD9'), 9)
  assert.equal(gradeNumberFromClassName('grade9 B'), 9)
  assert.equal(gradeNumberFromClassName('Grade 10'), 10)
  assert.equal(gradeNumberFromClassName('PP2'), null)
  assert.equal(gradeNumberFromClassName('Playgroup'), null)
  assert.equal(examForClassName('Grade 9 West'), 'KJSEA')
  assert.equal(examForClassName('Grade 6'), 'KPSEA')
  assert.equal(examForClassName('Grade 1'), null)
  assert.equal(examForClassName('Grade 10'), null)
})

test('exam code and learning area guards', () => {
  assert.equal(isNationalExamCode('KJSEA'), true)
  assert.equal(isNationalExamCode('kjsea'), false)
  assert.equal(isNationalExamCode(undefined), false)
  assert.equal(isValidLearningArea('KJSEA', 'PTS'), true)
  assert.equal(isValidLearningArea('KPSEA', 'PTS'), false)
})
