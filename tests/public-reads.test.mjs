import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PUBLIC_SCHOOL_COLUMNS } from '../lib/school-fields.ts'

const columns = (list) => list.split(',').map((c) => c.trim()).sort()
const allowed = columns(PUBLIC_SCHOOL_COLUMNS)

function* sourceFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sourceFiles(path)
    else if (/\.tsx?$/.test(entry.name)) yield path
  }
}

test('migration 031 opens exactly the school columns the pages ask for', () => {
  const sql = readFileSync('scripts/031_close_remaining_public_reads.sql', 'utf8')
  assert.deepEqual(columns(/GRANT SELECT \(([^)]+)\)\s+ON public\.schools/.exec(sql)[1]), allowed)
  for (const secret of ['payment_amount', 'payment_phone_number', 'subscription_expires_at', 'email', 'phone']) {
    assert.ok(!allowed.includes(secret), secret)
  }
})

test('no page asks the database for a closed school column', () => {
  let reads = 0
  for (const file of ['app', 'components', 'lib'].flatMap((d) => [...sourceFiles(d)])) {
    const code = readFileSync(file, 'utf8')
    if (!code.includes('@/lib/supabase/client')) continue
    for (const m of code.matchAll(/from\(["']schools["']\)\s*\.select\(([^)]*)\)/g)) {
      reads++
      if (m[1].trim() === 'PUBLIC_SCHOOL_COLUMNS') continue
      for (const c of columns(m[1].replace(/["'`]/g, ''))) assert.ok(allowed.includes(c), `${file} reads schools.${c}`)
    }
  }
  assert.ok(reads >= 10, `only ${reads} reads found`)
})
