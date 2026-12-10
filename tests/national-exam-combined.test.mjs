import { test } from 'node:test'
import assert from 'node:assert/strict'
import { combineStreams, whatsappNumber, nationalExamWhatsAppMessage } from '../lib/national-exams.ts'

const full = (p) => ({ ENG: p, KIS: p, MAT: p, ISC: p, SST: p, REL: p, PTS: p, AGN: p, CAS: p })

test('combined: ranks across streams, ties share a position, stream positions separate', () => {
  const res = combineStreams('KJSEA', [
    { classId: 'a', className: 'Grade 9 A', learners: [
      { id: '1', name: 'Amina', assessmentNumber: null, points: full(8) },
      { id: '2', name: 'Brian', assessmentNumber: null, points: full(5) },
      { id: '3', name: 'NoResults', assessmentNumber: null, points: {} },
    ] },
    { classId: 'b', className: 'Grade 9 B', learners: [
      { id: '4', name: 'Chebet', assessmentNumber: null, points: full(5) },
      { id: '5', name: 'Daudi', assessmentNumber: null, points: full(6) },
    ] },
  ])
  assert.deepEqual(res.rows.map((r) => [r.name, r.position, r.streamPosition]), [
    ['Amina', 1, 1], ['Daudi', 2, 1], ['Brian', 3, 2], ['Chebet', 3, 2],
  ])
  assert.equal(res.candidates, 4, 'learners with no results are not candidates')
  const b = res.streams.find((s) => s.classId === 'b')
  assert.equal(b.candidates, 2)
  assert.equal(b.meanPoints, 5.5)
  assert.equal(b.areaMeans.MAT, 5.5)
  assert.equal(res.levelCounts.EE1, 1)
})

test('combined: a learner listed under two streams counts once, where the results are', () => {
  const res = combineStreams('KJSEA', [
    { classId: 'a', className: 'A', learners: [{ id: 'x', name: 'Moved', assessmentNumber: null, points: full(7) }] },
    { classId: 'b', className: 'B', learners: [{ id: 'x', name: 'Moved', assessmentNumber: null, points: {} }] },
  ])
  assert.equal(res.rows.length, 1)
  assert.equal(res.rows[0].classId, 'a')
})

test('whatsapp number: Kenyan formats only', () => {
  assert.equal(whatsappNumber('0712 345 678'), '254712345678')
  assert.equal(whatsappNumber('+254 112 345 678'), '254112345678')
  assert.equal(whatsappNumber('712345678'), '254712345678')
  assert.equal(whatsappNumber('12345'), null)
  assert.equal(whatsappNumber(null), null)
})

test('parent message: levels and points, no positions, incomplete noted', () => {
  const msg = nationalExamWhatsAppMessage({
    exam: 'KJSEA', year: 2026, schoolName: 'Amagoro School', className: 'Grade 9 Blue',
    learnerName: 'Amina W', assessmentNumber: '12345678', points: { ENG: 7, MAT: 6, KIS: 1 },
  })
  assert.match(msg, /\*AMAGORO SCHOOL\*/)
  assert.match(msg, /KJSEA 2026 RESULTS/)
  assert.match(msg, /English: \*EE2\* \(7 pts\)/)
  assert.match(msg, /Mathematics: \*ME1\* \(6 pts\)/)
  assert.match(msg, /Kiswahili \/ KSL: \*BE2\* \(1 pt\)/)
  assert.match(msg, /Assessment No:\* 12345678/)
  assert.match(msg, /Total: \*14 of 72\* points/)
  assert.match(msg, /Results received: 3 of 9 learning areas/)
  assert.doesNotMatch(msg, /Social Studies/, 'areas without a result are left out')
  assert.doesNotMatch(msg, /[Pp]osition/, 'no positions for national exams')
  assert.doesNotMatch(msg, /\u2014/, 'no em dashes')
})

test('parent message: KPSEA complete results, no incomplete line, no assessment line when missing', () => {
  const msg = nationalExamWhatsAppMessage({
    exam: 'KPSEA', year: 2026, schoolName: 'S', className: 'Grade 6', learnerName: 'L', assessmentNumber: null,
    points: { ENG: 4, KIS: 3, MAT: 3, ISC: 2, CSS: 4 },
  })
  assert.match(msg, /Total: \*16 of 20\* points/)
  assert.doesNotMatch(msg, /Results received/)
  assert.doesNotMatch(msg, /Assessment No/)
})
