import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localMobile, matchPhones, parseCsv } from '../lib/phone-import.ts'

const learners = [
  { id: '1', name: 'JOHN KAMAU', admission_number: 'A001', parent_phone: null },
  { id: '2', name: 'Mary Wanjiku', admission_number: 'A002', parent_phone: '0700000000' },
  { id: '3', name: 'Peter Otieno', admission_number: null, parent_phone: null },
  { id: '4', name: 'Peter Otieno', admission_number: null, parent_phone: null },
]
const run = (text) => matchPhones(text, learners)

test('phone numbers are saved in one form, wrong ones are refused', () => {
  for (const p of ['0712345678', '712345678', '+254 712 345 678', '254712345678', '0712-345-678']) assert.equal(localMobile(p), '0712345678')
  for (const p of ['2.54712E+11', '07123', '0201234567', '', '0712345678/0722333444']) assert.equal(localMobile(p), null, p)
})

test('reads quoted cells, semicolons, Windows line ends and a hidden first character', () => {
  assert.deepEqual(parseCsv('\uFEFFName,Phone\r\n"Kamau, John","07 ""x"""\r\n'), [['Name', 'Phone'], ['Kamau, John', '07 "x"']])
  assert.deepEqual(parseCsv('Name;Phone\nA;1'), [['Name', 'Phone'], ['A', '1']])
})

test('matches by assessment number first, then by name in any order', () => {
  const r = run('Name,Assessment Number,Parent Phone\nSomeone Else,a001,0711111111\nWanjiku  MARY,,722222222')
  assert.deepEqual(r.rows.map((x) => [x.learnerId, x.phone]), [['1', '0711111111'], ['2', '0722222222']])
})

test('an unknown, shared or repeated name is never guessed', () => {
  const r = run('Name,Parent Phone\nJohn Kamao,0711111111\nPeter Otieno,0711111112\nJohn Kamau,0711111113\nJOHN KAMAU,0711111114')
  assert.deepEqual(r.rows.map((x) => [x.learnerId, x.problem]), [[null, 'not-found'], [null, 'same-name'], ['1', null], [null, 'repeated']])
})

test('rows without a phone are skipped, missing columns are explained', () => {
  assert.equal(run('Name,Parent Phone\nJohn Kamau,\n').ok, false)
  assert.match(run('Name,Gender\nJohn,M').error, /Parent Phone/)
  assert.match(run('Row,Parent Phone\n1,0711111111').error, /Name/)
})

test('importing phones cannot add a learner, and needs access to the class', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../app/actions/learners.ts', import.meta.url), 'utf8')
  const fn = src.split('export async function importParentPhones')[1].split('\n}')[0]
  assert.doesNotMatch(fn, /\.insert\(|\.upsert\(/)
  assert.ok(fn.indexOf('classAccessOrError(classId') > 0 && fn.indexOf('classAccessOrError(classId') < fn.indexOf('.update('))
})
