import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hashPassword, verifyStoredPassword, isBcryptHash } from '../lib/server/passwords.ts'

// The old reversible format, reproduced here only to prove it still logs in
// (and is flagged for upgrade to bcrypt).
function legacySimpleHash(password) {
  let hash = 0
  for (let i = 0; i < password.length; i++) {
    hash = ((hash << 5) - hash) + password.charCodeAt(i)
    hash = hash & hash
  }
  return hash.toString(16) + '_' + password.length + '_' + Buffer.from(password).toString('base64')
}

test('new passwords are stored as bcrypt and verify', async () => {
  const stored = await hashPassword('Grade9East!')
  assert.ok(isBcryptHash(stored))
  assert.notEqual(stored, 'Grade9East!')
  assert.deepEqual(await verifyStoredPassword('Grade9East!', stored), { ok: true, needsUpgrade: false })
  assert.deepEqual(await verifyStoredPassword('grade9east!', stored), { ok: false, needsUpgrade: false })
})

test('legacy simpleHash values still log in and ask for an upgrade', async () => {
  const stored = legacySimpleHash('teacher123')
  assert.deepEqual(await verifyStoredPassword('teacher123', stored), { ok: true, needsUpgrade: true })
  assert.deepEqual(await verifyStoredPassword('teacher124', stored), { ok: false, needsUpgrade: false })
})

test('plain-text values (old defaults) still log in and ask for an upgrade', async () => {
  assert.deepEqual(await verifyStoredPassword('welcome', 'welcome'), { ok: true, needsUpgrade: true })
  assert.deepEqual(await verifyStoredPassword('Welcome', 'welcome'), { ok: false, needsUpgrade: false })
})

test('empty or missing values never match', async () => {
  assert.equal((await verifyStoredPassword('', 'welcome')).ok, false)
  assert.equal((await verifyStoredPassword('welcome', null)).ok, false)
  assert.equal((await verifyStoredPassword('welcome', '')).ok, false)
})
