import { test } from 'node:test'
import assert from 'node:assert/strict'
import { averageText, completedCsv, completedHtml, groupCompleted, nationalText, searchCompleted } from '../lib/completed-learners.ts'

const L = (name, className, more = {}) => ({ id: name, name, className, admissionNumber: null, gender: null, parentPhone: null, average: null, level: null, national: null, ...more })
const zed = L('Zed', 'Grade 9 EAST', { admissionNumber: 'A77', gender: 'M', parentPhone: '0712 345678', average: 61.04, level: 'ME1', national: { exam: 'KJSEA', points: 50, outOf: 72, level: 'ME1' } })
const classes = groupCompleted([zed, L('Ann', 'Grade 9 EAST'), L('Bo', 'Grade 10')], { 'Grade 9 EAST': 'END TERM, Term 3' })

test('one list per class, top class first, learners by name', () => {
  assert.deepEqual(classes.map((c) => [c.className, c.lastExam, c.learners.map((l) => l.name)]), [['Grade 10', null, ['Bo']], ['Grade 9 EAST', 'END TERM, Term 3', ['Ann', 'Zed']]])
})

test('streams of a grade stay in order', () => {
  const order = groupCompleted([L('a', 'Grade 9 WEST'), L('b', 'Grade 6'), L('c', 'Grade 9 EAST')], {}).map((c) => c.className)
  assert.deepEqual(order, ['Grade 9 EAST', 'Grade 9 WEST', 'Grade 6'])
})

test('search by name, admission number or phone, however the phone is written', () => {
  const names = (q) => searchCompleted(classes, q).flatMap((c) => c.learners.map((l) => l.name))
  assert.deepEqual(names(' '), ['Bo', 'Ann', 'Zed'])
  for (const q of ['zE', 'a77', '0712345', '+254 712 345', '345678']) assert.deepEqual(names(q), ['Zed'], q)
  assert.deepEqual(names('nobody'), [])
  assert.deepEqual(names('+'), [])
})

test('missing results show a dash, never a zero', () => {
  assert.deepEqual([averageText(zed), nationalText(zed)], ['61% ME1', 'KJSEA 50 of 72, ME1'])
  assert.deepEqual([averageText(classes[0].learners[0]), nationalText(classes[0].learners[0])], ['-', '-'])
})

test('Excel and paper: phone keeps its digits, names cannot run as code', () => {
  const bad = groupCompleted([zed, L('=HYPERLINK("x")', 'Grade 9'), L('<img src=x>', 'Grade 9')], {})
  const csv = completedCsv(bad, 2026)
  assert.ok(csv.includes('"254712345678"') && csv.includes(`"'=HYPERLINK(""x"")"`))
  assert.equal(csv.split('\r\n').length, 4)
  const html = completedHtml(bad, { school: 'A & B', year: 2026 })
  assert.ok(html.includes('&lt;img src=x&gt;') && !html.includes('<img') && html.includes('A &amp; B'))
})
