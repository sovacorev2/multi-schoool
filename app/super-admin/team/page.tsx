'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { SuperAdminLogin } from '@/components/super-admin-login'
import { inviteStaff, listStaff, removeStaff, sendStaffLink, setStaffSuspended, turnOffSharedPassword } from '@/app/actions/staff'
import { LINK_HOURS, STAFF_DOMAIN, type StaffMember, type SuperAdminSession } from '@/lib/staff'

const STATUS = {
  invited: { label: 'Invited', className: 'bg-amber-100 text-amber-800' },
  active: { label: 'Active', className: 'bg-green-100 text-green-800' },
  suspended: { label: 'Suspended', className: 'bg-red-100 text-red-800' },
}

const lastLogin = (at: string | null) =>
  at ? `Last login ${new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Has not logged in yet'

export default function SuperAdminTeamPage() {
  const [session, setSession] = useState<SuperAdminSession | null>(null)
  const [staff, setStaff] = useState<StaffMember[] | null>(null)
  const [sharedPasswordOn, setSharedPasswordOn] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const result = await listStaff()
    if (result.success) {
      setStaff(result.staff)
      setSharedPasswordOn(result.sharedPasswordOn)
    } else setMessage({ ok: false, text: result.error })
  }, [])

  useEffect(() => { if (session?.isOwner) load() }, [session, load])

  /** Runs one change, shows how it went, then reloads the list. */
  const run = async (action: () => Promise<{ success: boolean; error?: string }>, done: string) => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await action()
      setMessage(result.success ? { ok: true, text: done } : { ok: false, text: result.error || 'That did not work' })
      await load()
      return result.success
    } catch {
      setMessage({ ok: false, text: 'Could not reach the server. Check your internet and try again.' })
      return false
    } finally {
      setBusy(false)
    }
  }

  const invite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (await run(() => inviteStaff(name, email), `Invite sent to ${email.trim().toLowerCase()}`)) {
      setName('')
      setEmail('')
    }
  }

  const remove = (p: StaffMember) => {
    if (confirm(`Remove ${p.name}? They will need a new invite to come back.`)) run(() => removeStaff(p.id), `${p.name} was removed`)
  }

  const turnOff = () => {
    if (confirm('Turn off the shared password? Anyone using it is logged out straight away, and it cannot be turned back on from here.')) {
      run(turnOffSharedPassword, 'The shared password is off')
    }
  }

  if (!session) return <SuperAdminLogin onLogin={setSession} />

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <h1 className="text-lg font-bold text-gray-900">ShuleTech Team</h1>
          <a href="/super-admin"><Button variant="outline" size="sm">Back to Schools</Button></a>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {!session.isOwner ? (
          <Card>
            <CardContent className="p-6 text-gray-700">Only the account owner, logged in with their own email, can manage the team.</CardContent>
          </Card>
        ) : (
          <>
            {message && (
              <div role="status" className={`px-4 py-3 rounded-lg text-sm border ${message.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
                {message.text}
              </div>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Invite someone</CardTitle>
                <CardDescription>
                  They get an email with a link to set their own password. The link works once, for {LINK_HOURS} hours. Everyone you invite can manage every school.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={invite}>
                  <div>
                    <Label htmlFor="staff-name">Name</Label>
                    <Input id="staff-name" required className="mt-1" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="staff-email">Email</Label>
                    <Input id="staff-email" type="email" required className="mt-1" placeholder={`name@${STAFF_DOMAIN}`} value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <Button type="submit" disabled={busy}>Send invite</Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>People</CardTitle></CardHeader>
              <CardContent>
                {!staff ? (
                  <p className="text-gray-500">Loading...</p>
                ) : (
                  <ul className="divide-y">
                    {staff.map((p) => (
                      <li key={p.id} className="py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900">
                            {p.name}{p.role === 'owner' ? ' (owner)' : ''}
                            <span className={`ml-2 px-2 py-0.5 rounded text-xs font-medium ${STATUS[p.status].className}`}>{STATUS[p.status].label}</span>
                          </p>
                          <p className="text-sm text-gray-600 break-words">{p.email}</p>
                          <p className="text-xs text-gray-500">{lastLogin(p.last_login_at)}</p>
                        </div>
                        {p.role === 'staff' && (
                          <div className="flex flex-wrap gap-2">
                            {p.status === 'suspended' ? (
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setStaffSuspended(p.id, false), `${p.name} is no longer suspended`)}>Restore</Button>
                            ) : (
                              <>
                                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => sendStaffLink(p.id), `Link sent to ${p.email}`)}>Send link</Button>
                                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setStaffSuspended(p.id, true), `${p.name} is suspended and logged out`)}>Suspend</Button>
                              </>
                            )}
                            <Button size="sm" variant="destructive" disabled={busy} onClick={() => remove(p)}>Remove</Button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {staff && (
              <Card>
                <CardHeader>
                  <CardTitle>Shared password</CardTitle>
                  <CardDescription>
                    {sharedPasswordOn
                      ? 'The old shared password still works for anyone who knows it. Turn it off once everyone has their own login.'
                      : 'Turned off. Everyone logs in with their own email.'}
                  </CardDescription>
                </CardHeader>
                {sharedPasswordOn && (
                  <CardContent>
                    <Button variant="destructive" disabled={busy} onClick={turnOff}>Turn off the shared password</Button>
                  </CardContent>
                )}
              </Card>
            )}
          </>
        )}
      </main>
    </div>
  )
}
