'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { getVisits, noteWhatsappReminder, remindBySms, type ParentVisit, type Visits } from '@/app/actions/parent-reminders'
import { Button } from '@/components/ui/button'

const people = (n: number) => `${n} ${n === 1 ? 'parent' : 'parents'}`
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** Which parents have opened a released exam, and reminding the others. */
export function ParentVisits({ sessionId }: { sessionId: string }) {
  const [visits, setVisits] = useState<Visits | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [sending, setSending] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await getVisits(sessionId, window.location.origin)
      if (res.ok) setVisits(res.visits)
      else setError(res.error)
    } catch (err) {
      console.error('[parent-visits]', err)
      setError('Could not check who has opened it. Check your connection and try again.')
    }
  }, [sessionId])
  useEffect(() => { load() }, [load])

  if (!visits) {
    return error
      ? <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>
      : <p className="flex items-center gap-2 p-4 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Checking...</p>
  }

  const waiting = visits.parents.filter((p) => p.state === 'waiting')
  const opened = visits.parents.filter((p) => p.state === 'opened')
  const unreachable = visits.parents.filter((p) => p.state === 'none' || p.state === 'blocked')

  const whatsapp = (p: ParentVisit) => {
    if (!p.whatsapp) return
    window.open(`https://wa.me/${p.whatsapp.phone}?text=${encodeURIComponent(p.whatsapp.text)}`, '_blank')
    noteWhatsappReminder(sessionId, p.learnerId).then(load).catch((err) => console.error('[parent-visits]', err))
  }

  const smsAll = async () => {
    setAsking(false)
    setError(null)
    setNotice(null)
    let sent = 0
    let skipped = 0
    let failed = 0
    let inARow = 0
    let reason = ''
    for (const [i, p] of waiting.entries()) {
      setSending(`Sending ${i + 1} of ${waiting.length}...`)
      try {
        const res = await remindBySms(sessionId, p.learnerId)
        if (res.result === 'failed') {
          failed++
          inARow++
          reason = res.error
        } else {
          inARow = 0
          if (res.result === 'sent') sent++
          else skipped++
        }
      } catch (err) {
        console.error('[parent-visits]', err)
        failed++
        inARow++
        reason = 'The connection was lost.'
      }
      // The same problem every time: stop instead of trying the whole class.
      if (inARow === 3) break
    }
    setSending(null)
    if (sent + skipped > 0) setNotice(`${people(sent)} reminded by SMS.${skipped > 0 ? ` ${skipped} skipped: already opened it, or reminded today.` : ''}`)
    if (failed > 0) setError(`${failed} could not be sent${inARow === 3 ? ', so sending stopped' : ''}. ${reason}`)
    await load()
  }

  return (
    <div className="space-y-4 text-sm">
      <div>
        <p className="text-base font-semibold text-gray-900">{opened.length} of {people(visits.parents.length)} opened it</p>
        <div className="mt-1.5 h-2 rounded-full bg-gray-200" aria-hidden="true">
          <div className="h-2 rounded-full bg-emerald-700" style={{ width: `${visits.parents.length ? (opened.length / visits.parents.length) * 100 : 0}%` }} />
        </div>
      </div>
      <div aria-live="polite" className="space-y-2">
        {error && <p className="rounded-md bg-red-50 p-3 text-red-800">{error}</p>}
        {notice && <p className="rounded-md bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
      </div>

      {waiting.length > 0 && (
        <section aria-label="Not opened yet">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-gray-900">Not opened yet ({waiting.length})</h3>
            {visits.sms && !asking && <Button size="sm" disabled={!!sending} onClick={() => setAsking(true)}>{sending ?? 'Remind all by SMS'}</Button>}
          </div>
          {asking && (
            <div className="mt-2 space-y-2 rounded-md bg-gray-100 p-3">
              <p className="font-medium text-gray-900">Send an SMS to {people(waiting.length)}?</p>
              <p className="text-gray-700">Each SMS is charged as usual. Anyone reminded today is skipped.</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={smsAll}>Send</Button>
                <Button size="sm" variant="outline" onClick={() => setAsking(false)}>Cancel</Button>
              </div>
            </div>
          )}
          <ul className="mt-2 divide-y rounded-lg border">
            {waiting.map((p) => (
              <li key={p.learnerId} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="break-words font-medium text-gray-900">{p.name}</p>
                  <p className="text-gray-600">{p.remindedAt ? `Reminded on ${day(p.remindedAt)}` : 'Not reminded'}</p>
                </div>
                <Button size="sm" variant="outline" className="shrink-0" disabled={!!sending} onClick={() => whatsapp(p)} aria-label={`Remind the parent of ${p.name} on WhatsApp`}>WhatsApp</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {unreachable.length > 0 && (
        <section aria-label="Cannot open it">
          <h3 className="font-semibold text-gray-900">Cannot open it ({unreachable.length})</h3>
          <ul className="mt-2 divide-y rounded-lg border">
            {unreachable.map((p) => (
              <li key={p.learnerId} className="p-3">
                <p className="break-words font-medium text-gray-900">{p.name}</p>
                <p className="text-amber-800">{p.state === 'blocked' ? 'Too many wrong tries. Make a new link under Parent links.' : 'No Kenyan mobile number saved for the parent.'}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {opened.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold text-gray-900">Opened ({opened.length})</summary>
          <ul className="mt-2 space-y-1 text-gray-700">
            {opened.map((p) => (
              <li key={p.learnerId} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" /> {p.name}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
