import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cleanStaffEmail, staffPasswordProblem } from '../lib/staff.ts'

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('only ShuleTech addresses are accepted', () => {
  assert.equal(cleanStaffEmail(' Levis.Mokaya@ShuleTechSolutions.co.ke '), 'levis.mokaya@shuletechsolutions.co.ke')
  for (const bad of [
    'levis@gmail.com', 'levis@shuletechsolutions.co.ke.evil.com', 'levis@evil-shuletechsolutions.co.ke', 'levis@shuletechsolutionsxco.ke',
    'a@evil.com,levis@shuletechsolutions.co.ke', 'levis@shuletechsolutions.co.ke\nbcc: x@evil.com', '@shuletechsolutions.co.ke', '', null, {},
  ]) assert.equal(cleanStaffEmail(bad), null, String(bad))
})

test('weak, short and over-long passwords are refused', () => {
  assert.equal(staffPasswordProblem('river lamp seven'), null)
  for (const bad of ['short1', 'aaaaaaaaaaaa', 'shuletech2026', 'Password12345', 'x1y2'.repeat(19), undefined]) assert.ok(staffPasswordProblem(bad), String(bad))
  // bcrypt counts bytes, not letters
  assert.ok(staffPasswordProblem('\u00e9\u00e8\u00ea\u00eb'.repeat(10)))
})

test('every team action checks for the owner before anything else', () => {
  const ownerPart = read('app/actions/staff.ts').split('// Owner only from here on.')[1]
  const actions = ownerPart.split(/\n(?=export async function )/).slice(1)
  assert.equal(actions.length, 6)
  for (const a of actions) assert.match(a, /^export async function \w+\([^)]*\)[^\n]*\{\n  (const me = await owner\(\)\n  if \(!me\)|if \(!\(await owner\(\)\)\))/)
})

test('no super admin page carries a password or opens itself', () => {
  for (const f of ['app/super-admin/page.tsx', 'app/super-admin/resources/page.tsx', 'app/super-admin/sms-management/page.tsx', 'app/super-admin/team/page.tsx']) {
    const src = read(f)
    assert.doesNotMatch(src, /password === |setIsAuthenticated/, f)
    assert.match(src, /if \(!session\) return <SuperAdminLogin/, f)
  }
})

test('new classes start without a password', () => {
  for (const f of ['app/actions/classes.ts', 'app/actions/school-admin.ts']) assert.doesNotMatch(read(f), /hashPassword\('welcome'\)|DEFAULT_CLASS_PASSWORD/, f)
})
