import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTermHistory, termLabel } from '../lib/term-history.ts'

const exam = (term, id, name, display_order) => ({ term, exam_type_id: id, exam_types: { name, display_order } })
const mark = (learner_id, score, sessions) => ({ learner_id, score, sessions })
const [opener1, mid1, end1, opener2] = [
  exam('Term 1', 'o', 'OPENER EXAM', 1), exam('Term 1', 'm', 'MID TERM', 2),
  exam('Term 1', 'e', 'END TERM', 3), exam('Term 2', 'o', 'OPENER EXAM', 1),
]

test('exams run in the order they were sat, whatever order the marks arrive in', () => {
  const h = buildTermHistory([mark('a', 40, opener2), mark('a', 30, end1), mark('a', 10, opener1), mark('a', 20, mid1)])
  assert.deepEqual(h.a.map((e) => [e.term, e.exam_type, e.average]), [
    ['Term 1', 'OPENER EXAM', 10], ['Term 1', 'MID TERM', 20], ['Term 1', 'END TERM', 30], ['Term 2', 'OPENER EXAM', 40],
  ])
})

test('each learner gets their own average over the subjects they sat', () => {
  const h = buildTermHistory([mark('a', 60, mid1), mark('a', 80, mid1), mark('a', null, mid1), mark('b', 50, mid1)])
  assert.equal(h.a[0].average, 70)
  assert.equal(h.a[0].count, 2)
  assert.equal(h.b[0].average, 50)
})

test('marks with no exam are ignored', () => {
  assert.deepEqual(buildTermHistory([mark('a', 60, null), mark('a', 60, { term: 'Term 1', exam_type_id: null, exam_types: null })]), {})
})

test('a term heading never says "Term" twice', () => {
  assert.equal(termLabel('Term 3'), 'Term 3')
  assert.equal(termLabel('3'), 'Term 3')
  assert.equal(termLabel(2), 'Term 2')
  assert.equal(termLabel(null), 'Term')
})
