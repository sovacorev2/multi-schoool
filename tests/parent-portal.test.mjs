import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { rankClass, usesPointsEntry } from '../lib/class-results.ts'
import { smsResultsMessage, whatsappResultsMessage } from '../lib/results-message.ts'
import { nationalExamWhatsAppMessage } from '../lib/national-exams.ts'
import { fourDigits, isLinkToken, linkProblem, newestFirst, newLinkToken, offerInstall, resultsAppName } from '../lib/parent-portal.ts'

const learners = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
const subjects = [{ id: 'm' }, { id: 'e' }]
const marks = (o) => Object.entries(o).flatMap(([l, [m, e]]) => [{ learner_id: l, subject_id: 'm', score: m }, { learner_id: l, subject_id: 'e', score: e }])
const rank = (o, extra = {}) => rankClass({ learners, subjects, marks: marks(o), className: 'Grade 8 EAST', schoolName: 'Any School', pointsEntry: false, ...extra })

test('class positions: ties share, no marks means no position, text marks are summed', () => {
  const r = rank({ a: [50, 50], b: ['90', '10'], c: [50, 50], d: [null, null] })
  assert.deepEqual(r.map((x) => x.total), [100, 100, 100])
  assert.ok(!r.some((x) => x.learner.id === 'd'))
  const [a, c] = ['a', 'c'].map((id) => r.find((x) => x.learner.id === id).rank)
  assert.equal(a, c)
})

test('a missing mark does not lower the average, and zero is a mark', () => {
  const r = rank({ a: [80, null], b: [80, 0], c: [null, null], d: [null, null] })
  assert.deepEqual(r.map((x) => [x.learner.id, x.average, x.subjectsWithMarks]), [['b', 40, 2], ['a', 80, 1]]) // same total; the extra subject earns a point
})

test('Kimwanga lower classes: points out of 4', () => {
  assert.ok(usesPointsEntry('kimwangarc', 'Grade 6') && usesPointsEntry('KIMWANGARC', 'PP1'))
  assert.ok(!usesPointsEntry('kimwangarc', 'Grade 7') && !usesPointsEntry('ts', 'Grade 6') && !usesPointsEntry(null, null))
  const [r] = rank({ a: [4, 2] }, { className: 'Grade 6', schoolName: 'Kimwanga RC', pointsEntry: true })
  assert.deepEqual([r.total, r.average, r.totalPoints], [6, 75, 6])
})

test('St Belvia: one position per level', () => {
  const r = rank({ a: [95, 95], b: [92, 92], c: [10, 5], d: [null, null] }, { schoolName: 'ST BELVIA' })
  assert.deepEqual(r.map((x) => x.rank), [1, 1, 8])
})

const message = {
  schoolName: 'Test School', className: 'Grade 8 EAST', examName: 'MID TERM', term: 'Term 1', year: 2026, learnerName: 'Ann',
  subjects: [{ id: 'm', name: 'MATHS' }, { id: 'e', name: 'ENGLISH' }], marks: { m: 50, e: null }, total: 50, average: 50, subjectsWithMarks: 1,
  rank: 2, classSize: 30, overall: null, link: null,
}

test('messages: no link until released, and otherwise the wording stays as it was', () => {
  const sms = smsResultsMessage(message)
  assert.match(sms, /^TEST SCHOOL - EXAM RESULTS\nStudent: Ann\nClass: Grade 8 EAST \| MID TERM Term 1 2026\nMATHS: 50% \([A-Z0-9]+\)\nTotal: 50 \| Mean: 50\.0% \| Level: [A-Z0-9]+ \| Pos: 2\/30\nPowered by Shuletech$/)
  const link = 'https://x.test/p/abc'
  assert.equal(smsResultsMessage({ ...message, link }).replace(`All results: ${link}\n`, ''), sms)
  const wa = whatsappResultsMessage(message)
  assert.ok(!/online/.test(wa) && !/ENGLISH/.test(wa))
  const withLink = whatsappResultsMessage({ ...message, link, overall: { rank: 5, total: 90, gradeName: 'Grade 8' } })
  assert.ok(withLink.includes(`\n${link}\n`) && withLink.includes('last 4 digits') && withLink.includes('Overall Position (Grade 8): *5 of 90*'))
  const kj = { exam: 'KJSEA', year: 2026, schoolName: 'S', className: 'Grade 9', learnerName: 'Ann', assessmentNumber: null, points: { ENG: 7 } }
  assert.ok(!nationalExamWhatsAppMessage(kj).includes('http') && nationalExamWhatsAppMessage({ ...kj, link }).includes(link))
})

test('link codes are long, plain and never repeat', () => {
  const all = new Set(Array.from({ length: 5000 }, newLinkToken))
  assert.equal(all.size, 5000)
  for (const t of all) assert.ok(isLinkToken(t), t)
  for (const bad of ['', 'short', `${newLinkToken()}x`, `${newLinkToken().slice(1)}-`, null, 5, ['a']]) assert.ok(!isLinkToken(bad))
})

test('only 4 digits are accepted', () => {
  assert.equal(fourDigits(' 12 34'), '1234')
  for (const bad of ['123', '12345', 'abcd', '', null, 1234, { length: 4 }]) assert.equal(fourDigits(bad), null)
})

test('when a link shows nothing', () => {
  const good = { linkPhone: '254712345678', learnerPhone: '0712 345 678', learnerStatus: 'active', schoolActive: true, portalOn: true }
  assert.equal(linkProblem(good), null)
  assert.equal(linkProblem({ ...good, learnerPhone: '+254712345678' }), null) // same number, typed another way
  assert.equal(linkProblem({ ...good, learnerStatus: 'completed' }), null) // Grade 9 results come after they finish
  assert.equal(linkProblem({ ...good, learnerStatus: 'left' }), 'closed')
  assert.equal(linkProblem({ ...good, learnerPhone: '0712345679' }), 'closed')
  assert.equal(linkProblem({ ...good, learnerPhone: null }), 'closed')
  assert.equal(linkProblem({ ...good, schoolActive: false }), 'paused')
  assert.equal(linkProblem({ ...good, portalOn: false }), 'paused')
})

test('exams are listed newest first', () => {
  const e = (year, term, order) => ({ year, term, order, exam: 'X' })
  assert.deepEqual(newestFirst([e(2026, 'Term 1', 3), e(2026, 'Term 3', 1), e(2025, 'Term 3', 3), e(2026, 'Term 3', 2)]).map((x) => [x.year, x.term, x.order]),
    [[2026, 'Term 3', 2], [2026, 'Term 3', 1], [2026, 'Term 1', 3], [2025, 'Term 3', 3]])
})

test('the install card: at once, a week after "Not now", and never after installing', () => {
  const now = Date.UTC(2026, 11, 14), day = 24 * 3600_000
  assert.equal(offerInstall(null, now), true)
  assert.equal(offerInstall('rubbish', now), true)
  assert.equal(offerInstall(String(now - 6 * day), now), false)
  assert.equal(offerInstall(String(now - 7 * day), now), true)
  assert.equal(offerInstall('installed', now), false)
})

test('each child is an app with their own name', () => {
  assert.equal(resultsAppName(' Ann  Wanjiku', 'en'), 'Ann results')
  assert.equal(resultsAppName('Ann Wanjiku', 'sw'), 'Matokeo: Ann')
})

test('parent pages are never stored on the phone or read by the browser', () => {
  assert.match(readFileSync('public/sw.js', 'utf8'), /startsWith\('\/p\/'\)\) return/)
  const sql = readFileSync('scripts/037_parent_portal.sql', 'utf8')
  assert.match(sql, /REVOKE ALL ON public\.national_exam_releases, public\.parent_links FROM PUBLIC, anon, authenticated/)
  assert.ok(!/CREATE POLICY/i.test(sql))
})
