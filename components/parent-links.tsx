'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { listClassLinks, renewLink, type ClassLink } from '@/app/actions/parent-portal'
import { Button } from '@/components/ui/button'

const stateText = (l: ClassLink): string =>
  l.state === 'none' ? (l.phone ? 'The phone number is not a Kenyan mobile' : 'No phone number')
    : l.state === 'blocked' ? 'Stopped: too many wrong tries'
      : l.state === 'opened' ? `Last opened ${new Date(l.lastOpenedAt!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
        : 'Not opened yet'

/** The links of one class: copy one, or cancel it and make a new one. */
export function ParentLinks({ classId }: { classId: string }) {
  const [links, setLinks] = useState<ClassLink[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await listClassLinks(classId)
      if (res.ok) setLinks(res.links)
      else setError(res.error)
    } catch (err) {
      console.error('[parent-links]', err)
      setError('Could not load the links. Check your connection and try again.')
    }
  }, [classId])

  useEffect(() => {
    setLinks(null)
    setError(null)
    setNotice(null)
    load()
  }, [load])

  const copy = async (l: ClassLink) => {
    const address = `${window.location.origin}${l.path}`
    setError(null)
    try {
      await navigator.clipboard.writeText(address)
      setNotice(`Copied the link for ${l.name}. Send it only to their parent.`)
    } catch {
      setNotice(`Link for ${l.name}: ${address}`)
    }
  }

  const renew = async (l: ClassLink) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await renewLink(l.learnerId)
      if (res.success) setNotice(`${l.name} has a new link. The old one no longer works, so send the new one to their parent.`)
      else setError(res.error || 'Could not make a new link.')
      await load()
    } catch (err) {
      console.error('[parent-links]', err)
      setError('Could not save. Check your connection and try again.')
    }
    setAsking(null)
    setBusy(false)
  }

  return (
    <div className="space-y-3">
      <div aria-live="polite">
        {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {notice && <p className="break-words rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      </div>
      {!links && !error && <p className="flex items-center gap-2 p-4 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading the links...</p>}
      {links?.length === 0 && <p className="p-4 text-sm text-gray-600">This class has no learners.</p>}
      {links && links.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {links.map((l) => (
            <li key={l.learnerId} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="break-words font-medium text-gray-900">{l.name}</p>
                <p className={`text-sm ${l.state === 'blocked' || l.state === 'none' ? 'text-amber-800' : 'text-gray-600'}`}>
                  {l.phone && `${l.phone} · `}{stateText(l)}
                </p>
              </div>
              {l.state !== 'none' && (asking === l.learnerId ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>The old link will stop working.</span>
                  <Button size="sm" disabled={busy} onClick={() => renew(l)}>{busy ? 'Saving...' : 'Make a new link'}</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(null)}>Cancel</Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {l.state !== 'blocked' && <Button size="sm" variant="outline" onClick={() => copy(l)} aria-label={`Copy the link for ${l.name}`}>Copy link</Button>}
                  <Button size="sm" variant="outline" onClick={() => setAsking(l.learnerId)} aria-label={`New link for ${l.name}`}>New link</Button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
