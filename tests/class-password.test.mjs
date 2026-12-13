import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('a class password can only be written after an admin check', () => {
  const src = read('app/actions/auth.ts')
  const functions = src.split(/\n(?=(?:export )?async function )/)
  const writers = functions.filter((f) => /from\(['"]classes['"]\)\s*\.update\(\{ password:/.test(f))
  assert.ok(writers.length >= 3)
  for (const f of writers) {
    const name = /function (\w+)/.exec(f)[1]
    // upgradeClassPassword re-saves a password that was just typed correctly.
    if (name === 'upgradeClassPassword') assert.ok(!f.startsWith('export'))
    else assert.match(f, /checkAdminAuth\(cls\.school_id\)/, name)
  }
})

test('the class login page cannot create a password', () => {
  assert.doesNotMatch(read('app/auth/teacher/page.tsx'), /setup|confirmPassword/i)
})

test('the school portal never reads a resource file address directly', () => {
  assert.doesNotMatch(read('app/admin-portal/resources/page.tsx'), /select\([^)]*file_data_url/)
})
