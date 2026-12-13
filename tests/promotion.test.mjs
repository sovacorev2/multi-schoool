import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestNextClass, belongsToSession, sessionRoster, COMPLETED, classPromotions, pendingClasses, pendingText } from '../lib/promotion.ts'

const school = ['Playgroup', 'PP1', 'PP2', 'Grade 1', 'Grade 6', 'Grade 7 East', 'Grade 7 West', 'Grade 8 East', 'Grade 8 West', 'Grade 9']

test('next class follows the CBC ladder and keeps the stream', () => {
  assert.equal(suggestNextClass('Playgroup', school), 'PP1')
  assert.equal(suggestNextClass('PP1', school), 'PP2')
  assert.equal(suggestNextClass('PP2', school), 'Grade 1')
  assert.equal(suggestNextClass('Grade 7 East', school), 'Grade 8 East')
  assert.equal(suggestNextClass('grade 7  west', school), 'Grade 8 West')
  assert.equal(suggestNextClass('Grade 8 East', school), 'Grade 9')
})

test('top class completes; unknown or ambiguous needs the admin', () => {
  assert.equal(suggestNextClass('Grade 9', school), COMPLETED)
  assert.equal(suggestNextClass('Grade 6', school), null) // Grade 7 has two streams
  assert.equal(suggestNextClass('Grade 6', ['Grade 6', 'Grade 7']), 'Grade 7')
  assert.equal(suggestNextClass('Grade 6', ['Grade 5', 'Grade 6']), COMPLETED) // primary-only school
  assert.equal(suggestNextClass('Form 1', school), null)
  assert.equal(suggestNextClass('Grade 1', ['Grade 1']), COMPLETED)
})

test('past exams keep the learners who sat them', () => {
  const marked = new Set(['sat'])
  assert.equal(belongsToSession({ id: 'sat', status: 'completed' }, 2026, marked), true)
  assert.equal(belongsToSession({ id: 'left-no-marks', status: 'completed' }, 2026, marked), false)
  assert.equal(belongsToSession({ id: 'new', status: 'active', class_since_year: 2027 }, 2026, marked), false)
  assert.equal(belongsToSession({ id: 'new', status: 'active', class_since_year: 2027 }, 2027, marked), true)
  assert.equal(belongsToSession({ id: 'old', status: 'active', class_since_year: null }, 2026, marked), true)
  assert.equal(belongsToSession({ id: 'legacy' }, 2026, marked), true) // before migration 028
})

test('roster adds marked learners who moved out, sorted, no duplicates', () => {
  const roster = sessionRoster(
    [{ id: 'b', name: 'Brian' }, { id: 'n', name: 'New', class_since_year: 2027 }],
    [{ id: 'a', name: 'Amina' }, { id: 'b', name: 'Brian' }],
    2026,
    new Set(['a', 'b']),
  )
  assert.deepEqual(roster.map((l) => l.id), ['a', 'b'])
})

const year = 2026
const kids = (classId, n, since = null) => Array.from({ length: n }, (_, i) => ({ id: `${classId}-${since}-${i}`, name: `L${i}`, admission_number: null, class_id: classId, class_since_year: since }))
const classes = [{ id: 'g1', name: 'Grade 1' }, { id: 'g2', name: 'Grade 2' }, { id: 'g3', name: 'Grade 3' }, { id: 'g9', name: 'Grade 9' }]

test('one promoted class does not count for the whole school', () => {
  // Grade 2 went up to Grade 3; nobody else moved
  const { classes: state, placed } = classPromotions(classes, [...kids('g1', 3), ...kids('g3', 2), ...kids('g3', 4, 2027)], new Set(['g2']), year)
  assert.equal(placed, 4)
  assert.deepEqual(pendingClasses(state), [{ name: 'Grade 1', learners: 3 }, { name: 'Grade 3', learners: 2 }])
  assert.equal(pendingText(pendingClasses(state)), 'Grade 1 (3), Grade 3 (2)')
})

test('learners kept back do not make a promoted class pending; empty classes are not pending', () => {
  const { classes: state } = classPromotions(classes, kids('g1', 1), new Set(['g1']), year)
  assert.equal(state[0].promoted, true)
  assert.equal(state[0].learners.length, 1)
  assert.deepEqual(pendingClasses(state), [])
})

test('a promotion of an earlier year does not count for this one', () => {
  const { classes: state, placed } = classPromotions(classes, kids('g2', 2, 2026), new Set(), year)
  assert.equal(placed, 0)
  assert.deepEqual(pendingClasses(state), [{ name: 'Grade 2', learners: 2 }])
})
