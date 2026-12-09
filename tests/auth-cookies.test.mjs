import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createSignedValue, readSignedValue } from '../lib/auth-cookies.ts'

beforeEach(() => {
  process.env.AUTH_COOKIE_SECRET = 'test-secret-one'
  delete process.env.SUPABASE_SERVICE_ROLE_KEY
})

test('round trip returns the payload', () => {
  const v = createSignedValue({ role: 'admin', schoolId: 'school-1' })
  assert.deepEqual(readSignedValue(v), { role: 'admin', schoolId: 'school-1' })
})

test('the old unsigned cookie format is rejected', () => {
  assert.equal(readSignedValue(JSON.stringify({ authenticated: true, role: 'admin' })), null)
  assert.equal(readSignedValue('{"classId":"x","authenticated":true}'), null)
})

test('tampering with the payload is detected', () => {
  const v = createSignedValue({ role: 'admin', schoolId: 'school-1' })
  const [, sig] = v.split('.')
  const forged = Buffer.from(JSON.stringify({ role: 'admin', schoolId: 'school-2', exp: 9999999999 })).toString('base64url')
  assert.equal(readSignedValue(`${forged}.${sig}`), null)
  assert.equal(readSignedValue(v.slice(0, -2) + 'xx'), null)
})

test('a cookie signed with another secret is rejected', () => {
  const v = createSignedValue({ role: 'super_admin' })
  process.env.AUTH_COOKIE_SECRET = 'different-secret'
  assert.equal(readSignedValue(v), null)
})

test('expired cookies are rejected', () => {
  const v = createSignedValue({ role: 'class', classId: 'c1', schoolId: null }, -1)
  assert.equal(readSignedValue(v), null)
})

test('falls back to the service-role key, and fails closed with no secret', () => {
  delete process.env.AUTH_COOKIE_SECRET
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key'
  const v = createSignedValue({ role: 'admin', schoolId: 's' })
  assert.deepEqual(readSignedValue(v), { role: 'admin', schoolId: 's' })

  delete process.env.SUPABASE_SERVICE_ROLE_KEY
  assert.equal(createSignedValue({ role: 'admin', schoolId: 's' }), null)
  assert.equal(readSignedValue(v), null)
})

test('garbage input never throws', () => {
  for (const bad of [undefined, null, '', '.', 'abc', 'a.b.c', '....']) {
    assert.equal(readSignedValue(bad), null)
  }
})
