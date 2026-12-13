import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { genderCode, genderLabel } from '../lib/gender.ts'
import { isAllowedTestPhone, isTestEmail, isTestSchool } from '../lib/test-school.ts'

// lib/pathways.ts imports "@/lib/..." the way Next.js does.
registerHooks({
  resolve: (spec, ctx, next) =>
    spec.startsWith('@/lib/') ? next(new URL(`../${spec.slice(2)}.ts`, import.meta.url).href, ctx) : next(spec, ctx),
})
const { calculatePathwayScores, getRecommendedPathway, PATHWAYS } = await import('../lib/pathways.ts')

test('gender: both stored styles count the same', () => {
  for (const v of ['M', 'm', 'Male', 'MALE', ' male ']) assert.equal(genderCode(v), 'M')
  for (const v of ['F', 'Female', 'female']) assert.equal(genderCode(v), 'F')
  for (const v of ['', null, undefined, 'X', 'boy']) assert.equal(genderCode(v), null)
  assert.equal(genderLabel('M'), 'Male')
  assert.equal(genderLabel('Female'), 'Female')
  assert.equal(genderLabel(null), '')
})

test('test school SMS only reach listed numbers', () => {
  assert.equal(isAllowedTestPhone('0712345678', '+254712345678, 0700000001'), true)
  assert.equal(isAllowedTestPhone('254712345679', '0712345678'), false)
  for (const list of ['', undefined, null, ',,']) assert.equal(isAllowedTestPhone('0712345678', list), false)
  for (const p of ['', null, '123']) assert.equal(isAllowedTestPhone(p, '123,0712345678'), false)
})

test('test school and test emails are recognised exactly', () => {
  assert.equal(isTestSchool('shuletech-academy'), true)
  for (const c of ['amagoro', '', null, 'shuletech-academy-2']) assert.equal(isTestSchool(c), false)
  assert.equal(isTestEmail('test.teacher1@example.com'), true)
  assert.equal(isTestEmail('a@example.com.evil.org'), false)
})

const SUBJECTS = ['ENGLISH', 'KISWAHILI', 'MATHS', 'INT/SCIENCE', 'SOCIAL STUDIES', 'C.R.E', 'P/TECH', 'AGR/NU', 'CREATIVE ARTS AND SPORTS']
  .map((name, i) => ({ id: String(i), name }))
const marksOf = (values) => Object.fromEntries(values.map((v, i) => [String(i), v]))
const by = (scores) => Object.fromEntries(scores.map((s) => [s.name, s]))

test('pathways use the subjects KNEC named (10 Dec 2026)', () => {
  const areas = Object.fromEntries(PATHWAYS.map((p) => [p.name, p.subjects.map((s) => s.area).sort()]))
  assert.deepEqual(areas, {
    STEM: ['AGN', 'ISC', 'MAT', 'PTS'],
    'Social Sciences': ['ENG', 'KIS', 'PTS', 'REL', 'SST'],
    'Arts & Sports': ['CAS', 'ENG', 'ISC', 'KIS'],
  })
  for (const p of PATHWAYS) assert.equal(p.maxPoints, p.subjects.length * 8)
})

test('pathway points, with real school subject names', () => {
  const s = by(calculatePathwayScores(marksOf([50, 50, 100, 100, 50, 50, 100, 100, 50]), SUBJECTS))
  assert.deepEqual([s.STEM.score, s.STEM.maxPoints], [32, 32])
  assert.deepEqual([s['Social Sciences'].score, s['Social Sciences'].maxPoints], [24, 40])
  assert.deepEqual([s['Arts & Sports'].score, s['Arts & Sports'].maxPoints], [20, 32])
})

test('best pathway is by percentage, not by the pathway with more subjects', () => {
  // Social Sciences has the most points (5 subjects) but STEM is stronger.
  const scores = calculatePathwayScores(marksOf([63, 63, 75, 75, 63, 63, 75, 75, 63]), SUBJECTS)
  assert.ok(by(scores)['Social Sciences'].score > by(scores).STEM.score)
  assert.equal(getRecommendedPathway(scores), 'STEM')
})

test('a missing mark is left out, not counted as zero; no marks gives no pathway', () => {
  const s = by(calculatePathwayScores(marksOf([50, 50, null, 100, 50, 50, 100, 100, 50]), SUBJECTS))
  assert.deepEqual([s.STEM.score, s.STEM.maxPoints, s.STEM.percentage], [24, 24, 100])
  assert.equal(getRecommendedPathway(calculatePathwayScores({}, SUBJECTS)), null)
})
