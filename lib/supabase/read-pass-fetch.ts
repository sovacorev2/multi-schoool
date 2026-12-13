// Browser side of the school pass (lib/server/read-pass.ts): adds the pass to
// every table read, so the pages keep their normal supabase.from(...) calls.

/** The same for everyone, logged in or not; no pass needed. (classes_public
 * shows the class teacher's name only to a pass of that school.) */
const PUBLIC_TABLES = new Set(['schools', 'exam_types'])
const REFRESH_BEFORE_MS = 60_000
/** How long "not logged in" is remembered. A login is noticed at once. */
const NO_PASS_MS = 30_000
/** After the database refuses a pass, read without one for this long. */
const REFUSED_MS = 60_000

interface Pass {
  token: string | null
  /** changes on every login and logout (cookie login_rev) */
  rev: string
  until: number
}

export interface ReadPassOptions {
  supabaseUrl: string
  fetcher?: typeof fetch
  /** current value of the login_rev cookie */
  loginRev?: () => string
  pathname?: () => string
  now?: () => number
}

function cookieLoginRev(): string {
  return document.cookie.match(/(?:^|; )login_rev=([^;]*)/)?.[1] ?? ''
}

export function createReadPassFetch({
  supabaseUrl,
  fetcher = (input, init) => fetch(input, init),
  loginRev = cookieLoginRev,
  pathname = () => window.location.pathname,
  now = () => Date.now(),
}: ReadPassOptions): typeof fetch {
  const restUrl = `${supabaseUrl}/rest/v1/`
  let pass: Pass | null = null
  let pending: { rev: string; result: Promise<Pass> } | null = null

  async function requestPass(rev: string): Promise<Pass> {
    try {
      const res = await fetcher('/api/read-pass', { cache: 'no-store', credentials: 'same-origin' })
      if (res.ok) {
        const { token, expiresIn } = (await res.json()) as { token: string | null; expiresIn: number }
        return { token, rev, until: now() + (token ? expiresIn * 1000 - REFRESH_BEFORE_MS : NO_PASS_MS) }
      }
    } catch (err) {
      console.error('[read-pass] could not get a pass:', err)
    }
    // A failed request is not remembered: the next read asks again.
    return { token: null, rev, until: 0 }
  }

  async function currentPass(): Promise<string | null> {
    const rev = loginRev()
    if (pass && pass.rev === rev && pass.until > now()) return pass.token
    if (!pending || pending.rev !== rev) pending = { rev, result: requestPass(rev) }
    const mine = pending
    const result = await mine.result
    if (pending === mine) {
      pass = result
      pending = null
    }
    return result.token
  }

  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith(restUrl)) return fetcher(input, init)
    const table = url.slice(restUrl.length).split(/[?/]/)[0]
    // The requisition pages have their own Supabase login.
    if (PUBLIC_TABLES.has(table) || /^\/requisition(\/|$)/.test(pathname())) return fetcher(input, init)

    const token = await currentPass()
    if (!token) return fetcher(input, init)

    const headers = new Headers(init?.headers)
    headers.set('Authorization', `Bearer ${token}`)
    const res = await fetcher(input, { ...init, headers })
    if (res.status !== 401) return res

    // PGRST3xx means the pass itself was refused (wrong secret or expired),
    // not that the rows are closed. Read as before rather than break the page.
    const body = (await res.clone().json().catch(() => null)) as { code?: string } | null
    if (!body?.code?.startsWith('PGRST3')) return res
    console.error('[read-pass] the database refused the pass:', body.code)
    pass = { token: null, rev: loginRev(), until: now() + REFUSED_MS }
    return fetcher(input, init)
  }
}
