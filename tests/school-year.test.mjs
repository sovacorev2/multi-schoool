import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promotionYear, alreadyPlaced, canStartYear, yearOptions } from '../lib/school-year.ts'
import { belongsToSession } from '../lib/promotion.ts'

const d = (y, m, day = 4) => new Date(y, m - 1, day)

test('a promotion closes last year until August, this year from September', () => {
  assert.equal(promotionYear(d(2026, 12)), 2026)
  assert.equal(promotionYear(d(2027, 1)), 2026)
  assert.equal(promotionYear(d(2027, 8, 31)), 2026)
  assert.equal(promotionYear(d(2027, 9, 1)), 2027)
})

test('a learner promoted in January is on the new year\'s mark sheets and off the old ones', () => {
  const learner = { id: 'a', status: 'active', class_since_year: promotionYear(d(2027, 1)) + 1 }
  assert.equal(belongsToSession(learner, 2027, new Set()), true)
  assert.equal(belongsToSession(learner, 2026, new Set()), false)
})

test('nobody is promoted twice for the same year', () => {
  assert.equal(alreadyPlaced({ class_since_year: 2027 }, 2026), true)
  assert.equal(alreadyPlaced({ class_since_year: 2026 }, 2026), false) // changed stream during 2026
  assert.equal(alreadyPlaced({ class_since_year: null }, 2026), false)
  assert.equal(alreadyPlaced({ class_since_year: 2027 }, 2027), false) // a year later they can move again
})

test('a year can be started from October of the year before', () => {
  assert.equal(canStartYear(2027, d(2026, 9, 30)), false)
  assert.equal(canStartYear(2027, d(2026, 10, 1)), true)
  assert.equal(canStartYear(2027, d(2027, 1)), true)
  assert.equal(canStartYear(2028, d(2027, 1)), false)
})

test('the year filter always offers the selected year and every year with exams', () => {
  assert.deepEqual(yearOptions([{ year: 2026 }, { year: 2026 }], '2027'), [2027, 2026])
  assert.deepEqual(yearOptions([{ year: 2025 }, { year: 2026 }], '2026'), [2026, 2025])
  assert.deepEqual(yearOptions([], ''), [])
})
