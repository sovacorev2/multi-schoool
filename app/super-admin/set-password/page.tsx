'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { setStaffPassword } from '@/app/actions/staff'
import { MIN_STAFF_PASSWORD, staffPasswordProblem } from '@/lib/staff'

export default function SetStaffPasswordPage() {
  // null until the address has been read
  const [token, setToken] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    const read = () => {
      const found = new URLSearchParams(window.location.hash.slice(1)).get('token')
      if (found) {
        setToken(found)
        // Keep the link out of the browser history.
        window.history.replaceState(null, '', window.location.pathname)
      } else setToken((t) => t ?? '')
    }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = staffPasswordProblem(password) || (password !== confirm ? 'The two passwords do not match' : null)
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      const result = await setStaffPassword(token || '', password)
      if (result.success) setDone(true)
      else setError(result.error || 'Could not save the password')
    } catch {
      setError('Could not reach the server. Check your internet and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 space-y-5">
        <h1 className="text-2xl font-bold text-gray-900">Set your password</h1>
        {done ? (
          <>
            <p role="status" className="text-green-700">Your password is saved. You can log in with your email now.</p>
            <a href="/super-admin"><Button className="w-full">Go to login</Button></a>
          </>
        ) : token === '' ? (
          <>
            <p className="text-gray-700">This page only works from the link in your email. Open the link again, or ask for a new one on the login page.</p>
            <a href="/super-admin"><Button className="w-full">Go to login</Button></a>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <div>
              <Label htmlFor="new-password">New password</Label>
              <Input id="new-password" type="password" autoComplete="new-password" required className="mt-1" value={password} onChange={(e) => setPassword(e.target.value)} />
              <p className="text-xs text-gray-500 mt-1">At least {MIN_STAFF_PASSWORD} characters. Three or four unrelated words work well.</p>
            </div>
            <div>
              <Label htmlFor="confirm-password">Type it again</Label>
              <Input id="confirm-password" type="password" autoComplete="new-password" required className="mt-1" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-red-600 text-sm">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy || token === null}>{busy ? 'Saving...' : 'Save password'}</Button>
          </form>
        )}
      </div>
    </div>
  )
}
