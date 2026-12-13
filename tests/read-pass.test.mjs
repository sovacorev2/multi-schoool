import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createReadPass, schoolOfIdentity, READ_PASS_SECONDS } from '../lib/server/read-pass.ts'
import { createReadPassFetch } from '../lib/supabase/read-pass-fetch.ts'

const nobody = { adminSchoolId: null, superAdmin: false, classLogin: null, pinTeacher: null }

test('the pass names the school of the login, and only that one', () => {
  assert.equal(schoolOfIdentity(nobody), null)
  assert.equal(schoolOfIdentity({ ...nobody, superAdmin: true }), null)
  assert.equal(schoolOfIdentity({ ...nobody, adminSchoolId: 'A' }), 'A')
  assert.equal(schoolOfIdentity({ ...nobody, pinTeacher: { teacherId: 't', schoolId: 'B', name: 'x' } }), 'B')
  assert.equal(schoolOfIdentity({ ...nobody, classLogin: { classId: 'c', schoolId: 'C', teacherId: null } }), 'C')
  assert.equal(schoolOfIdentity({ ...nobody, classLogin: { classId: 'c', schoolId: null, teacherId: null } }, 'D'), 'D')
  assert.equal(schoolOfIdentity(nobody, 'D'), null, 'a class school alone is not a login')
})

test('the pass is signed, short-lived and cannot raise rights', () => {
  delete process.env.SUPABASE_JWT_SECRET
  assert.equal(createReadPass('A'), null)
  process.env.SUPABASE_JWT_SECRET = 'test-secret'
  const [h, p, sig] = createReadPass('A', 1000).split('.')
  assert.equal(sig, createHmac('sha256', 'test-secret').update(`${h}.${p}`).digest('base64url'))
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'HS256', typ: 'JWT' })
  assert.deepEqual(JSON.parse(Buffer.from(p, 'base64url')), { role: 'anon', school_id: 'A', exp: 1000 + READ_PASS_SECONDS })
})

let calls, rev, time, path, token, dbReply, realError
const DB = 'https://db.example'
const make = () =>
  createReadPassFetch({
    supabaseUrl: DB,
    loginRev: () => rev,
    pathname: () => path,
    now: () => time,
    fetcher: async (url, init) => {
      if (url === '/api/read-pass') {
        calls.push('PASS')
        return Response.json({ token, expiresIn: token ? 900 : 0 })
      }
      const auth = new Headers(init?.headers).get('Authorization')
      calls.push(auth)
      return dbReply(auth)
    },
  })
const read = (f, table) => f(`${DB}/rest/v1/${table}?select=id`, { headers: { apikey: 'k', Authorization: 'Bearer public' } })

beforeEach(() => {
  ;[calls, rev, time, path, token] = [[], '1', 0, '/dashboard/marks', 'T1']
  dbReply = () => Response.json([])
  realError = console.error
  console.error = () => {}
})
afterEach(() => { console.error = realError })

test('reads carry the pass, and many reads share one request for it', async () => {
  const f = make()
  await Promise.all([read(f, 'learners'), read(f, 'marks'), read(f, 'sessions')])
  assert.deepEqual(calls, ['PASS', 'Bearer T1', 'Bearer T1', 'Bearer T1'])
})

test('login page tables, other addresses and the requisition pages are left alone', async () => {
  const f = make()
  for (const t of ['schools', 'classes_public', 'exam_types']) await read(f, t)
  await f(`${DB}/auth/v1/user`, { headers: { Authorization: 'Bearer public' } })
  path = '/requisition/new'
  await read(f, 'profiles')
  assert.deepEqual(calls, Array(5).fill('Bearer public'))
})

test('a new login gets a new pass at once', async () => {
  const f = make()
  token = null
  await read(f, 'learners')
  ;[rev, token] = ['2', 'T2']
  await read(f, 'learners')
  ;[rev, token] = ['3', 'T3']
  await read(f, 'learners')
  assert.deepEqual(calls, ['PASS', 'Bearer public', 'PASS', 'Bearer T2', 'PASS', 'Bearer T3'])
})

test('the pass is renewed before it runs out', async () => {
  const f = make()
  await read(f, 'marks')
  ;[time, token] = [839_000, 'T2']
  await read(f, 'marks')
  time = 841_000
  await read(f, 'marks')
  assert.deepEqual(calls, ['PASS', 'Bearer T1', 'Bearer T1', 'PASS', 'Bearer T2'])
})

test('a pass the database refuses falls back to a normal read', async () => {
  const f = make()
  dbReply = (auth) => (auth === 'Bearer public' ? Response.json([{ id: 1 }]) : Response.json({ code: 'PGRST301' }, { status: 401 }))
  assert.deepEqual(await (await read(f, 'marks')).json(), [{ id: 1 }])
  await read(f, 'marks')
  assert.deepEqual(calls, ['PASS', 'Bearer T1', 'Bearer public', 'Bearer public'])
})

test('a closed table stays closed: no second try without the pass', async () => {
  const f = make()
  dbReply = () => Response.json({ code: '42501' }, { status: 401 })
  const res = await read(f, 'activity_logs')
  assert.equal(res.status, 401)
  assert.equal((await res.json()).code, '42501')
  assert.deepEqual(calls, ['PASS', 'Bearer T1'])
})
