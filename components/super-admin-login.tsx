'use client'

// The login screen for every /super-admin page. A login that is still valid is
// picked up without asking again.

import { useEffect, useState } from 'react'
import { Eye, EyeOff, Shield } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { verifySuperAdminPassword } from '@/app/actions/auth'
import { getSuperAdminSession, requestPasswordLink, staffLogin } from '@/app/actions/staff'
import { LINK_HOURS, STAFF_DOMAIN, type SuperAdminSession } from '@/lib/staff'

type Mode = 'own' | 'shared' | 'link'

export function SuperAdminLogin({ onLogin }: { onLogin: (session: SuperAdminSession) => void }) {
  const [checking, setChecking] = useState(true)
  const [sharedPasswordOn, setSharedPasswordOn] = useState(false)
  const [mode, setMode] = useState<Mode>('own')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const enter = async () => {
    const session = await getSuperAdminSession()
    setSharedPasswordOn(session.sharedPasswordOn)
    if (session.loggedIn) onLogin(session)
    return session.loggedIn
  }

  useEffect(() => {
    enter().catch(() => undefined).finally(() => setChecking(false))
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const change = (next: Mode) => {
    setMode(next)
    setPassword('')
    setError('')
    setNotice('')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (mode === 'link') {
        const result = await requestPasswordLink(email)
        if (result.success) setNotice(`If that address has a login, we have emailed it a link. The link works once, for ${LINK_HOURS} hours.`)
        else setError(result.error || 'Could not send the link')
        return
      }
      const result = mode === 'own' ? await staffLogin(email, password) : await verifySuperAdminPassword(password)
      if (!result.success) setError(result.error || 'Could not log in')
      else if (!(await enter())) setError('Could not log in. Please try again.')
    } catch {
      setError('Could not reach the server. Check your internet and try again.')
    } finally {
      setBusy(false)
    }
  }

  if (checking) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-4 border-white border-t-transparent rounded-full" aria-label="Loading" />
      </div>
    )
  }

  const linkClass = 'text-sm text-blue-700 hover:underline'
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8">
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-gradient-to-br from-blue-600 to-indigo-700 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
            <Shield className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Super Admin</h1>
          <p className="text-gray-500 mt-1">
            {mode === 'link' ? 'We will email you a link to set your password' : 'ShuleTech Management Portal'}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-5">
          {mode !== 'shared' && (
            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email" type="email" autoComplete="username" required className="mt-1"
                value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`name@${STAFF_DOMAIN}`}
              />
            </div>
          )}
          {mode !== 'link' && (
            <div>
              <Label htmlFor="password">{mode === 'shared' ? 'Shared password' : 'Password'}</Label>
              <div className="relative mt-1">
                <Input
                  id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required className="pr-10"
                  value={password} onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button" onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}
          {error && <p role="alert" className="text-red-600 text-sm">{error}</p>}
          {notice && <p role="status" className="text-green-700 text-sm">{notice}</p>}
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Please wait...' : mode === 'link' ? 'Email me a link' : 'Log in'}
          </Button>
        </form>

        <div className="mt-6 flex flex-col items-center gap-2">
          {mode === 'own' && <button type="button" className={linkClass} onClick={() => change('link')}>First time, or forgot your password?</button>}
          {mode !== 'own' && <button type="button" className={linkClass} onClick={() => change('own')}>Log in with my email</button>}
          {mode === 'own' && sharedPasswordOn && <button type="button" className={linkClass} onClick={() => change('shared')}>Use the shared password</button>}
        </div>
      </div>
    </div>
  )
}
