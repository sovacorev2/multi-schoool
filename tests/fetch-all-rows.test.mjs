import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchAllRows } from '../lib/fetch-all-rows.ts'

const NO_WAIT = [0, 0]

/** A table of `total` rows; `fails[from]` = how many times that page fails first. */
function table(total, fails = {}) {
  const asked = []
  const query = async (from, to) => {
    asked.push(from)
    if (fails[from] > 0) {
      fails[from]--
      return { data: null, error: { code: '57014' } }
    }
    return { data: Array.from({ length: total }, (_, i) => i).slice(from, to + 1), error: null }
  }
  return { asked, query }
}

test('every page is read, each row once', async () => {
  const t = table(25)
  assert.deepEqual(await fetchAllRows(t.query, 10, NO_WAIT), Array.from({ length: 25 }, (_, i) => i))
  assert.deepEqual(t.asked, [0, 10, 20])
})

test('a page that fails is read again, with nothing lost or repeated', async () => {
  const t = table(25, { 10: 2 })
  assert.deepEqual(await fetchAllRows(t.query, 10, NO_WAIT), Array.from({ length: 25 }, (_, i) => i))
  assert.deepEqual(t.asked, [0, 10, 10, 10, 20])
})

test('a page that keeps failing is an error, never a short list', async t => {
  t.mock.method(console, 'error', () => {})
  await assert.rejects(fetchAllRows(table(25, { 10: 9 }).query, 10, NO_WAIT), /could not be loaded/)
  await assert.rejects(fetchAllRows(table(25, { 0: 9 }).query, 10, NO_WAIT), /could not be loaded/)
})
