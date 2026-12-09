import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeKenyanMobile } from '../lib/server/sms.ts'

test('Kenyan mobile formats normalise to 254...', () => {
  assert.equal(normalizeKenyanMobile('0712345678'), '254712345678')
  assert.equal(normalizeKenyanMobile('712345678'), '254712345678')
  assert.equal(normalizeKenyanMobile('+254 712 345 678'), '254712345678')
  assert.equal(normalizeKenyanMobile('254112345678'), '254112345678')
})

test('anything else is rejected', () => {
  assert.equal(normalizeKenyanMobile(''), null)
  assert.equal(normalizeKenyanMobile(null), null)
  assert.equal(normalizeKenyanMobile('0201234567'), null) // landline
  assert.equal(normalizeKenyanMobile('+1 415 555 0100'), null)
  assert.equal(normalizeKenyanMobile('07123'), null)
})
