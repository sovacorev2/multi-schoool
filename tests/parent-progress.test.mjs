import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { childProgress } from '../lib/parent-progress.ts'
import { LANGUAGES, PARENT_TEXT, pickLanguage } from '../lib/parent-text.ts'
import { cleanNote, NOTE_MAX_LENGTH, openedSince } from '../lib/parent-portal.ts'
import { reminderSms, reminderWhatsapp } from '../lib/results-message.ts'

const s = (name, score, level = 'ME1', code = null) => ({ name, score, level, code })

test('subjects are compared with the exam before, by code first and then by name', () => {
  const p = childProgress(
    { average: 60, subjects: [s('MATHS', 70, 'ME1', 'MATHEMATICS'), s('English ', 50), s('CRE', 60)] },
    { average: 55.04, subjects: [s('Mathematics', 58, '', 'MATHEMATICS'), s('ENGLISH', 57.5), s('Music', 10)] },
  )
  assert.deepEqual(p.bySubject, { MATHS: 12, 'English ': -7.5 }) // CRE is new, so it has no change
  assert.deepEqual([p.average, p.sharedSubjects], [2.3, 2]) // (12 - 7.5) / 2, over the two subjects sat in both
  assert.deepEqual([p.improved, p.dropped], [{ name: 'MATHS', diff: 12 }, { name: 'English ', diff: -7.5 }])
})

test('two subjects the school marked as OTHER are not the same subject', () => {
  const p = childProgress({ average: 1, subjects: [s('CHESS', 50, 'ME2', 'OTHER')] }, { average: 1, subjects: [s('MUSIC', 10, '', 'OTHER')] })
  assert.deepEqual(p.bySubject, {})
})

test('the same subjects: the change is the difference between the two averages shown', () => {
  const p = childProgress({ average: 60.04, subjects: [s('A', 60), s('B', 60.08)] }, { average: 55.01, subjects: [s('A', 50), s('B', 60.02)] })
  assert.deepEqual([p.average, p.sharedSubjects], [5, null])
})

test('nothing in common: nothing is claimed; points out of 4 become a percentage', () => {
  const p = childProgress({ average: 80, subjects: [s('A', 80)] }, { average: 20, subjects: [s('B', 20)] })
  assert.deepEqual([p.average, p.sharedSubjects], [null, null])
  assert.equal(childProgress({ average: 75, subjects: [s('A', 3)] }, { average: 50, subjects: [s('A', 2), s('B', 2)] }, 4).average, 25)
})

test('no earlier exam: no change is claimed', () => {
  const p = childProgress({ average: 60, subjects: [s('A', 80, 'EE2'), s('B', 35, 'AE1')] }, null)
  assert.equal(p.average, null)
  assert.deepEqual([p.bySubject, p.improved, p.dropped], [{}, null, null])
  assert.deepEqual([p.strongest[0].name, p.support[0].name, p.allMeeting], ['A', 'B', false])
})

test('support names the two lowest below expectation, and small changes are not news', () => {
  const p = childProgress(
    { average: 30, subjects: [s('A', 30, 'AE2'), s('B', 5, 'BE2'), s('C', 20, 'BE1'), s('D', 60)] },
    { average: 30, subjects: [s('A', 26, ''), s('D', 64, '')] },
  )
  assert.deepEqual(p.support.map((x) => x.name), ['B', 'C'])
  assert.deepEqual([p.average, p.improved, p.dropped], [0, null, null])
})

test('the same mark everywhere, or one subject, has no strongest', () => {
  assert.deepEqual(childProgress({ average: 50, subjects: [s('A', 50), s('B', 50)] }, null).strongest, [])
  assert.deepEqual(childProgress({ average: 50, subjects: [s('A', 50)] }, null).strongest, [])
  assert.equal(childProgress({ average: 50, subjects: [s('A', 50), s('B', 50)] }, null).allMeeting, true)
  assert.equal(childProgress({ average: 0, subjects: [] }, null).allMeeting, false)
})

test('Kiswahili has every text English has, and none is left in English', () => {
  const call = (v) => (typeof v === 'function' ? v('2', 'X') : typeof v === 'object' ? JSON.stringify(v) : v)
  assert.deepEqual(Object.keys(PARENT_TEXT.sw).sort(), Object.keys(PARENT_TEXT.en).sort())
  for (const k of Object.keys(PARENT_TEXT.en)) assert.notEqual(call(PARENT_TEXT.sw[k]), k === 'term' ? 'Term 1' : call(PARENT_TEXT.en[k]), k === 'term' ? '' : k)
  assert.equal(PARENT_TEXT.sw.term('Term 3'), 'Muhula 3')
  assert.match(PARENT_TEXT.en.wrongDigits(1), /1 try left/)
  assert.ok(!/left/.test(PARENT_TEXT.en.wrongDigits(9)))
  assert.deepEqual(LANGUAGES, ['en', 'sw'])
  const enInstall = PARENT_TEXT.en.install, swInstall = PARENT_TEXT.sw.install
  assert.deepEqual(Object.keys(swInstall).sort(), Object.keys(enInstall).sort())
  for (const k of Object.keys(enInstall.steps)) {
    assert.equal(swInstall.steps[k].length, enInstall.steps[k].length, k)
    assert.ok(swInstall.steps[k].every((s, i) => s !== enInstall.steps[k][i]), k)
  }
})

test("language: the parent's choice, then the phone's, then English", () => {
  assert.equal(pickLanguage('en', 'sw-KE'), 'en')
  assert.equal(pickLanguage(undefined, 'sw-KE,en;q=0.8'), 'sw')
  assert.equal(pickLanguage('xx', 'en-US,sw;q=0.5'), 'en')
  assert.equal(pickLanguage(undefined, null), 'en')
})

test('teacher messages: tidied, removed when empty, refused when too long', () => {
  assert.equal(cleanNote('  Well done.\r\n\r\n\r\n\r\nKeep reading. '), 'Well done.\n\nKeep reading.')
  assert.equal(cleanNote('   '), '')
  assert.equal(cleanNote('x'.repeat(NOTE_MAX_LENGTH)).length, NOTE_MAX_LENGTH)
  for (const bad of ['x'.repeat(NOTE_MAX_LENGTH + 1), null, 5, {}]) assert.equal(cleanNote(bad), null)
})

test('opened means opened after the release', () => {
  assert.equal(openedSince('2026-12-01T10:00:00Z', '2026-12-01T10:00:00.000+00:00'), true)
  assert.equal(openedSince('2026-12-01T09:59:59Z', '2026-12-01T10:00:00Z'), false)
  assert.equal(openedSince(null, '2026-12-01T10:00:00Z'), false)
})

test('reminders carry the link and no marks', () => {
  const r = { schoolName: 'Test School', learnerName: 'Ann', exam: 'MID TERM EXAM, Term 1 2026', link: 'https://x.test/p/abc' }
  const sms = reminderSms(r)
  assert.ok(sms.includes(r.link) && sms.length <= 320, String(sms.length))
  assert.ok(/^[\x20-\x7E\n]*$/.test(sms)) // other letters double the price
  const wa = reminderWhatsapp(r)
  assert.ok(wa.includes(`\n${r.link}\n`) && /Matokeo ya Ann/.test(wa))
  assert.ok(!/%|Position|Mean/.test(sms + wa))
})

test('messages and reminders are closed to browsers', () => {
  const sql = readFileSync('scripts/038_parent_notes_and_reminders.sql', 'utf8')
  assert.match(sql, /REVOKE ALL ON public\.parent_class_notes, public\.parent_learner_notes, public\.parent_reminders FROM PUBLIC, anon, authenticated/)
  assert.ok(!/CREATE POLICY/i.test(sql))
  assert.equal([...sql.matchAll(/BETWEEN 1 AND (\d+)/g)].every((m) => Number(m[1]) === NOTE_MAX_LENGTH), true)
})
