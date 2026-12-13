'use client'

export const dynamic = 'force-dynamic'

// Admin Portal > Parents: release exams to parents (all classes at once or one
// by one), show or hide positions, and manage each child's link.

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import { useSchool } from '@/lib/school-context'
import { getParentsPage, setExamsReleased, setParentPositions, type ParentsPage, type ReleaseExam } from '@/app/actions/parent-portal'
import { ParentLinks } from '@/components/parent-links'
import { ParentToolDialog } from '@/components/parent-release'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'

interface ExamGroup {
  key: string
  title: string
  classes: ReleaseExam[]
}

function groupExams(exams: ReleaseExam[]): ExamGroup[] {
  const groups = new Map<string, ExamGroup>()
  for (const e of exams) {
    const key = `${e.term}|${e.exam}`
    if (!groups.has(key)) groups.set(key, { key, title: `${e.exam}, ${e.term} ${e.year}`, classes: [] })
    groups.get(key)!.classes.push(e)
  }
  for (const g of groups.values()) g.classes.sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }))
  return [...groups.values()].sort((a, b) => b.key.localeCompare(a.key, undefined, { numeric: true }))
}

export default function ParentsAdminPage() {
  const { currentSchool } = useSchool()
  const schoolId = currentSchool?.id
  const [data, setData] = useState<ParentsPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [year, setYear] = useState<number | undefined>()
  const [linksFor, setLinksFor] = useState('')
  /** waiting for a yes: the exams about to change */
  const [asking, setAsking] = useState<{ key: string; exams: ReleaseExam[]; released: boolean } | null>(null)

  const [tool, setTool] = useState<{ tool: 'notes' | 'visits'; exam: ReleaseExam } | null>(null)

  const load = useCallback(async () => {
    if (!schoolId) return
    try {
      const res = await getParentsPage(schoolId, year)
      if (res.ok) setData(res.data)
      else setError(res.error)
    } catch (err) {
      console.error('[parents]', err)
      setError('Could not load the exams. Check your connection and refresh the page.')
    }
  }, [schoolId, year])

  useEffect(() => { load() }, [load])

  const act = async (run: () => Promise<{ success: boolean; error?: string }>, done: string) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await run()
      if (res.success) setNotice(done)
      else setError(res.error || 'Nothing was changed. Please try again.')
    } catch (err) {
      console.error('[parents]', err)
      setError('Could not save. Check your connection and try again.')
    }
    setAsking(null)
    await load()
    setBusy(false)
  }

  if (!data) {
    return error
      ? <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>
      : <p className="flex items-center gap-2 p-6 text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</p>
  }

  const confirmBox = (key: string) => {
    if (asking?.key !== key) return null
    const unfinished = asking.exams.filter((e) => e.subjectsUnfinished > 0)
    const names = asking.exams.length === 1 ? asking.exams[0].className : `${asking.exams.length} classes`
    return (
      <div className="space-y-2 rounded-md bg-gray-100 p-3 text-sm">
        <p className="font-medium text-gray-900">{asking.released ? `Show this exam to the parents of ${names}?` : `Take this exam back from the parents of ${names}?`}</p>
        {asking.released && unfinished.length > 0 && (
          <p className="text-amber-900">Marks are still missing in {unfinished.map((e) => e.className).join(', ')}.</p>
        )}
        <div className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => act(() => setExamsReleased(asking.exams.map((e) => e.sessionId), asking.released), asking.released ? `Released to the parents of ${names}. You can now send the results.` : `Taken back from the parents of ${names}.`)}>
            {busy ? 'Saving...' : asking.released ? 'Release' : 'Take back'}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(null)}>Cancel</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Parents</h2>
        <p className="text-gray-700">Each child has a private page of results. Parents open it from the link in the results message.</p>
      </div>
      <div aria-live="polite" className="space-y-2">
        {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
        {notice && <Alert><CheckCircle2 className="h-4 w-4" /><AlertDescription>{notice}</AlertDescription></Alert>}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Release exams</CardTitle>
          <CardDescription>Parents see an exam only after you release it. Class teachers can also release their own class from the marklist. KJSEA and KPSEA are released on their results page.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {data.years.length > 1 && (
            <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
              Year
              <select value={data.year} disabled={busy} onChange={(e) => { setAsking(null); setYear(Number(e.target.value)) }} className="h-10 rounded-md border border-input bg-white px-3 font-normal">
                {data.years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          )}
          {data.exams.length === 0 && <p className="text-gray-600">No marks have been entered for {data.year}.</p>}
          {groupExams(data.exams).map((g) => {
            const waiting = g.classes.filter((c) => !c.releasedAt)
            const out = g.classes.length - waiting.length
            return (
              <section key={g.key} aria-label={g.title} className="rounded-lg border">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div>
                    <h3 className="font-semibold text-gray-900">{g.title}</h3>
                    <p className="text-sm text-gray-600">{out === 0 ? 'Not released' : `Released for ${out} of ${g.classes.length} ${g.classes.length === 1 ? 'class' : 'classes'}`}</p>
                  </div>
                  {waiting.length > 1 && (
                    <Button size="sm" disabled={busy} className="bg-emerald-700 text-white hover:bg-emerald-800" onClick={() => setAsking({ key: g.key, exams: waiting, released: true })}>
                      Release {out === 0 ? 'all' : 'the other'} {waiting.length} classes
                    </Button>
                  )}
                </div>
                {asking?.key === g.key && <div className="px-3 pb-3">{confirmBox(g.key)}</div>}
                <ul className="divide-y border-t">
                  {g.classes.map((c) => (
                    <li key={c.sessionId} className="space-y-2 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-gray-900">{c.className}</p>
                          <p className="text-sm text-gray-600">
                            {c.learnersSat} {c.learnersSat === 1 ? 'learner' : 'learners'}
                            {c.subjectsUnfinished > 0 && <span className="text-amber-800"> · marks missing in {c.subjectsUnfinished} {c.subjectsUnfinished === 1 ? 'subject' : 'subjects'}</span>}
                            {c.releasedAt && ` · released ${new Date(c.releasedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${c.releasedBy ? ` by ${c.releasedBy}` : ''}`}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="outline" aria-label={`Message to the parents of ${c.className}`} onClick={() => setTool({ tool: 'notes', exam: c })}>Message</Button>
                          {c.releasedAt && <Button size="sm" variant="outline" aria-label={`Who has opened ${c.className}`} onClick={() => setTool({ tool: 'visits', exam: c })}>Who has opened</Button>}
                          <Button size="sm" variant="outline" disabled={busy} aria-label={`${c.releasedAt ? 'Take back' : 'Release'} ${c.className}`} onClick={() => setAsking({ key: c.sessionId, exams: [c], released: !c.releasedAt })}>
                            {c.releasedAt ? 'Take back' : 'Release'}
                          </Button>
                        </div>
                      </div>
                      {confirmBox(c.sessionId)}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </CardContent>
      </Card>

      {tool && (
        <ParentToolDialog
          tool={tool.tool} sessionId={tool.exam.sessionId} onClose={() => setTool(null)}
          title={`${tool.exam.exam}, ${tool.exam.term} ${tool.exam.year} for ${tool.exam.className}`}
        />
      )}

      <Card>
        <CardHeader><CardTitle>Positions</CardTitle></CardHeader>
        <CardContent>
          <label className="flex items-start gap-3">
            <Checkbox
              checked={data.positions} disabled={busy} className="mt-1"
              onCheckedChange={(v) => schoolId && act(() => setParentPositions(schoolId, v === true), v === true ? 'Parent pages now show positions.' : 'Parent pages no longer show positions.')}
            />
            <span>
              <span className="block font-medium text-gray-900">Show positions on the parent pages</span>
              <span className="block text-sm text-gray-600">The position in class, and in the whole grade once every class of the grade is released. The results messages are not changed by this.</span>
            </span>
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Links</CardTitle>
          <CardDescription>A link stays the same every term. If it reached the wrong person, make a new one and the old one stops working. Changing the parent&apos;s phone number also stops the old link.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
            Class
            <select value={linksFor} onChange={(e) => setLinksFor(e.target.value)} className="h-10 rounded-md border border-input bg-white px-3 font-normal">
              <option value="">Choose a class</option>
              {data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {linksFor && <ParentLinks classId={linksFor} />}
        </CardContent>
      </Card>
    </div>
  )
}
