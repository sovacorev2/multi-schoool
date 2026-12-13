'use client'

// "Release to parents" on the marklist and on the KJSEA/KPSEA results, and
// the links that go into the results messages once an exam is released.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, Link2, MessageSquare, Smartphone } from 'lucide-react'
import {
  getExamRelease, getNationalRelease, setExamsReleased, setNationalReleased, type Release,
} from '@/app/actions/parent-portal'
import { ParentLinks } from '@/components/parent-links'
import { ParentNotes } from '@/components/parent-notes'
import { ParentVisits } from '@/components/parent-visits'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export interface ReleaseState {
  /** null while loading */
  release: Release | null
  error: string | null
  busy: boolean
  setReleased: (released: boolean) => Promise<void>
  /** the full address of a learner's page, or null if their message should have none */
  linkFor: (learnerId: string) => string | null
}

function useRelease(key: string, load: () => Promise<Release>, save: (released: boolean) => Promise<{ success: boolean; error?: string }>): ReleaseState {
  const [state, setState] = useState<{ key: string; release: Release } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const actions = useRef({ load, save })
  actions.current = { load, save }
  const latest = useRef(key)
  latest.current = key

  const refresh = useCallback(async () => {
    if (!key) return
    try {
      const release = await actions.current.load()
      if (latest.current === key) setState({ key, release })
    } catch (err) {
      console.error('[parent-release]', err)
      if (latest.current === key) setError('Could not check if parents can see this exam. Refresh the page.')
    }
  }, [key])

  useEffect(() => {
    setError(null)
    refresh()
  }, [refresh])

  const setReleased = async (released: boolean) => {
    setBusy(true)
    setError(null)
    try {
      const res = await actions.current.save(released)
      if (!res.success) setError(res.error || 'Nothing was changed. Please try again.')
      await refresh()
    } catch (err) {
      console.error('[parent-release]', err)
      setError('Could not save. Check your connection and try again.')
    }
    setBusy(false)
  }

  // Never the answer for the exam that was chosen before this one.
  const release = state?.key === key ? state.release : null
  return {
    release, error, busy, setReleased,
    linkFor: (learnerId) => {
      const path = release?.releasedAt ? release.links[learnerId] : undefined
      return path ? `${window.location.origin}${path}` : null
    },
  }
}

export function useExamRelease(sessionId: string): ReleaseState {
  return useRelease(sessionId, () => getExamRelease(sessionId), (released) => setExamsReleased([sessionId], released))
}

export function useNationalRelease(classId: string, exam: string, year: number): ReleaseState {
  return useRelease(`${classId}|${exam}|${year}`, () => getNationalRelease(classId, exam, year), (released) => setNationalReleased(classId, exam, year, released))
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Release or take back, for one class. Shows nothing where parent pages are off. */
export function ReleasePanel({ state, title, classId, sessionId, warning }: {
  state: ReleaseState
  title: string
  classId: string
  /** a school exam; KJSEA and KPSEA have no messages or reminders */
  sessionId?: string
  warning?: string | null
}) {
  const { release, error, busy } = state
  const [asking, setAsking] = useState<'release' | 'undo' | null>(null)
  const [showing, setShowing] = useState<'links' | 'notes' | 'visits' | null>(null)
  if (!release?.on) return null
  const released = !!release.releasedAt

  const act = async () => {
    const releasing = asking === 'release'
    await state.setReleased(releasing)
    setAsking(null)
  }

  return (
    <section aria-label="Parents" className={`rounded-lg border p-3 text-sm print:hidden ${released ? 'border-emerald-300 bg-emerald-50' : 'bg-white'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-gray-700" aria-hidden="true" />
          <div>
            <p className="font-medium text-gray-900">{released ? 'Parents can see this exam' : 'Parents cannot see this exam yet'}</p>
            <p className="text-gray-700">
              {released
                ? `Released on ${day(release.releasedAt!)}${release.releasedBy ? ` by ${release.releasedBy}` : ''}. Results messages now carry each parent's link.`
                : release.canRelease
                  ? 'Release it when the marks are final, then send the results. Each message will carry a link.'
                  : 'The class teacher or the school admin releases it.'}
            </p>
          </div>
        </div>
        {release.canRelease && (
          <div className="flex flex-wrap gap-2">
            {sessionId && <Button size="sm" variant="outline" onClick={() => setShowing('notes')}><MessageSquare className="mr-1 h-4 w-4" /> Message to parents</Button>}
            {sessionId && released && <Button size="sm" variant="outline" onClick={() => setShowing('visits')}><Eye className="mr-1 h-4 w-4" /> Who has opened</Button>}
            <Button size="sm" variant="outline" onClick={() => setShowing('links')}><Link2 className="mr-1 h-4 w-4" /> Parent links</Button>
            {released
              ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking('undo')}>Take back</Button>
              : <Button size="sm" className="bg-emerald-700 text-white hover:bg-emerald-800" disabled={busy} onClick={() => setAsking('release')}>Release to parents</Button>}
          </div>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}

      <Dialog open={asking !== null} onOpenChange={(open) => !open && !busy && setAsking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{asking === 'undo' ? 'Take back from parents?' : 'Release to parents?'}</DialogTitle>
            <DialogDescription>
              {asking === 'undo'
                ? `Parents will no longer see ${title} on their page. Messages already sent cannot be taken back.`
                : `Parents will see ${title} on their page. If you correct a mark later, they see the new one.`}
            </DialogDescription>
          </DialogHeader>
          {asking === 'release' && warning && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">{warning}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setAsking(null)}>Cancel</Button>
            <Button disabled={busy} onClick={act} className={asking === 'undo' ? '' : 'bg-emerald-700 text-white hover:bg-emerald-800'}>
              {busy ? 'Saving...' : asking === 'undo' ? 'Take back' : 'Release'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {sessionId && <ParentToolDialog tool={showing === 'links' ? null : showing} title={title} sessionId={sessionId} onClose={() => setShowing(null)} />}

      <Dialog open={showing === 'links'} onOpenChange={(open) => !open && setShowing(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Parent links</DialogTitle>
            <DialogDescription>One private link for each child. It stays the same every term.</DialogDescription>
          </DialogHeader>
          {showing === 'links' && <ParentLinks classId={classId} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}

/** The message to parents, or who has opened the exam. Also used in Admin Portal > Parents. */
export function ParentToolDialog({ tool, title, sessionId, onClose }: { tool: 'notes' | 'visits' | null; title: string; sessionId: string; onClose: () => void }) {
  return (
    <Dialog open={tool !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tool === 'visits' ? 'Who has opened the results' : 'Message to parents'}</DialogTitle>
          <DialogDescription>
            {tool === 'visits' ? `Parents who have opened their page since you released ${title}.` : `Parents see it above the results of ${title}, once released.`}
          </DialogDescription>
        </DialogHeader>
        {tool === 'notes' && <ParentNotes sessionId={sessionId} />}
        {tool === 'visits' && <ParentVisits sessionId={sessionId} />}
      </DialogContent>
    </Dialog>
  )
}

/** The panel on the marklist, with a warning when marks are still missing. */
export function ParentRelease({ release, className, results, subjects, classId, sessionId }: {
  release: ReleaseState
  className: string
  results: { marks: Record<string, number | null>; subjectsWithMarks: number }[]
  subjects: { id: string; name: string }[]
  classId: string
  sessionId: string
}) {
  const empty = subjects.filter((s) => results.every((r) => r.marks[s.id] === null || r.marks[s.id] === undefined))
  const short = results.filter((r) => r.subjectsWithMarks < subjects.length - empty.length).length
  const warning = results.length === 0 || (empty.length === 0 && short === 0) ? null : [
    empty.length > 0 && `No marks yet: ${empty.map((s) => s.name).join(', ')}.`,
    short > 0 && `${short} ${short === 1 ? 'learner is' : 'learners are'} missing a mark${empty.length > 0 ? ' in another subject' : ''}.`,
  ].filter(Boolean).join(' ')
  return <ReleasePanel state={release} title={`this exam for ${className}`} classId={classId} sessionId={sessionId} warning={warning} />
}
