'use client'

export const dynamic = 'force-dynamic'

// Admin Portal > Subjects: confirm which standard subject each of the school's
// subjects is, and choose the order they print in. One level at a time.

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Loader2 } from 'lucide-react'
import { useSchool } from '@/lib/school-context'
import { cacheInvalidatePrefix } from '@/lib/query-cache'
import { getSchoolSubjects, saveSubjectMatches, saveSubjectOrder, type SchoolSubjectList } from '@/app/actions/school-subjects'
import { findClashes, OTHER, standardChoices, standardLabel, SUBJECT_LEVELS, type LevelSubjects } from '@/lib/standard-subjects'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

type Save = (run: () => Promise<{ success: boolean; error?: string }>, done: string) => Promise<void>

const levelLabel = (l: LevelSubjects) => SUBJECT_LEVELS.find((s) => s.level === l.level)!.label
const waiting = (l: LevelSubjects) => l.spellings.filter((s) => !s.code).length

function Matches({ schoolId, level, classes, busy, save }: { schoolId: string; level: LevelSubjects; classes: Map<string, string>; busy: boolean; save: Save }) {
  // What is chosen for each name: confirmed before, else the suggestion, else nothing yet
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(level.spellings.map((s) => [s.name, s.code ?? s.suggested ?? ''])))
  const { own, rest } = standardChoices(level.level)
  const clashes = findClashes(level.spellings.map((s) => ({ ...s, code: chosen[s.name] || null })))
  const clashing = new Set(clashes.flatMap((c) => c.names))
  const empty = level.spellings.filter((s) => !chosen[s.name]).length
  const changed = level.spellings.some((s) => chosen[s.name] !== s.code)

  return (
    <div className="space-y-4">
      <ul className="divide-y rounded-lg border">
        {level.spellings.map((s) => (
          <li key={s.name} className={`grid gap-2 p-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center ${clashing.has(s.name) || !chosen[s.name] ? 'bg-amber-50' : ''}`}>
            <div className="min-w-0">
              <p className="font-medium text-gray-900 break-words">{s.name}</p>
              <p className="text-xs text-gray-600" title={s.classIds.map((id) => classes.get(id)).join(', ')}>
                {s.classIds.length > 3 ? `${s.classIds.length} classes` : s.classIds.map((id) => classes.get(id)).join(', ')}
                {!s.code && ' · not confirmed yet'}
              </p>
            </div>
            <span className="hidden text-sm text-gray-500 sm:block">is</span>
            <select
              aria-label={`Standard subject for ${s.name}`}
              className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm"
              value={chosen[s.name]}
              disabled={busy}
              onChange={(e) => setChosen({ ...chosen, [s.name]: e.target.value })}
            >
              <option value="" disabled>Choose one</option>
              {own.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
              <option value={OTHER}>Not on the list (our own subject)</option>
              {rest.length > 0 && (
                <optgroup label="From other levels">
                  {rest.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                </optgroup>
              )}
            </select>
          </li>
        ))}
      </ul>
      {clashes.map((c) => (
        <p key={c.classId + c.code} className="text-sm text-amber-800">
          {c.names.join(' and ')} are both in {classes.get(c.classId)}, so they cannot both be {standardLabel(c.code, level.level)}. Change one of them.
        </p>
      ))}
      {empty > 0 && <p className="text-sm text-amber-800">Choose one for the {empty === 1 ? 'name' : `${empty} names`} still empty.</p>}
      <Button
        disabled={busy || empty > 0 || clashes.length > 0 || !changed}
        onClick={() => save(
          () => saveSubjectMatches(schoolId, level.level, level.spellings.map((s) => ({ name: s.name, code: chosen[s.name] }))),
          `${levelLabel(level)}: subjects confirmed.`,
        )}
      >
        {changed ? 'Confirm these subjects' : 'Confirmed'}
      </Button>
    </div>
  )
}

function Order({ schoolId, level, busy, save }: { schoolId: string; level: LevelSubjects; busy: boolean; save: Save }) {
  const [names, setNames] = useState(level.order)
  const changed = names.some((n, i) => n !== level.order[i])
  const move = (from: number, to: number) => {
    const next = [...names]
    next.splice(to, 0, ...next.splice(from, 1))
    setNames(next)
  }
  return (
    <div className="space-y-4">
      <ol className="divide-y rounded-lg border max-w-xl">
        {names.map((name, i) => (
          <li key={name} className="flex items-center gap-2 p-2 pl-3">
            <span className="w-6 text-sm text-gray-500 tabular-nums">{i + 1}</span>
            <span className="flex-1 min-w-0 text-sm font-medium text-gray-900 break-words">{name}</span>
            <Button type="button" size="icon" variant="ghost" aria-label={`Move ${name} up`} disabled={busy || i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="w-4 h-4" /></Button>
            <Button type="button" size="icon" variant="ghost" aria-label={`Move ${name} down`} disabled={busy || i === names.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="w-4 h-4" /></Button>
          </li>
        ))}
      </ol>
      <Button disabled={busy || !changed} onClick={() => save(() => saveSubjectOrder(schoolId, level.level, names), `${levelLabel(level)}: order saved.`)}>Save this order</Button>
    </div>
  )
}

export default function SchoolSubjectsPage() {
  const { currentSchool } = useSchool()
  const schoolId = currentSchool?.id
  const [data, setData] = useState<SchoolSubjectList | null>(null)
  // Goes up with every reading, so the lists below start again from what is saved
  const [version, setVersion] = useState(0)
  const [levelName, setLevelName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isBusy, setIsBusy] = useState(false)

  const load = useCallback(async () => {
    if (!schoolId) return
    try {
      const res = await getSchoolSubjects(schoolId)
      if (res.ok) { setData(res.data); setVersion((v) => v + 1) } else setError(res.error)
    } catch (err) {
      console.error('[subjects]', err)
      setError('Could not load the subjects. Check your connection and refresh the page.')
    }
    setIsLoading(false)
  }, [schoolId])

  useEffect(() => { load() }, [load])

  const save: Save = async (run, done) => {
    setIsBusy(true)
    setError(null)
    setNotice(null)
    let saved = false
    try {
      const res = await run()
      saved = res.success
      if (res.success) setNotice(done)
      else setError(res.error || 'Nothing was saved. Please try again.')
    } catch (err) {
      console.error('[subjects]', err)
      setError('Could not save. Check your connection and try again.')
    }
    // The marklist pages keep subjects for five minutes; make them read again
    cacheInvalidatePrefix('subjects:')
    if (saved) await load()
    setIsBusy(false)
  }

  if (isLoading) {
    return <div className="flex items-center gap-2 text-muted-foreground p-6"><Loader2 className="w-4 h-4 animate-spin" /> Loading the subjects...</div>
  }

  const level = data?.levels.find((l) => l.level === levelName) ?? data?.levels[0]
  const classes = new Map(data?.classes.map((c) => [c.id, c.name]))

  return (
    <div className="space-y-6">
      <div className="sticky top-2 z-20 space-y-2 empty:hidden" role="status">
      {error && <Alert variant="destructive" className="bg-white shadow"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
      {notice && <Alert className="bg-white shadow"><CheckCircle2 className="h-4 w-4" /><AlertDescription>{notice}</AlertDescription></Alert>}
      </div>

      {data && !level && (
        <Card><CardContent className="p-6 text-gray-600">No class has a subject yet. Open a class and add its subjects first.</CardContent></Card>
      )}

      {data && level && schoolId && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Level">
            {data.levels.map((l) => (
              <Button key={l.level} variant={l === level ? 'default' : 'outline'} aria-pressed={l === level} disabled={isBusy} onClick={() => setLevelName(l.level)}>
                {levelLabel(l)}
                {waiting(l) > 0 && <span className="ml-2 rounded-full bg-amber-200 px-2 text-xs text-amber-900">{waiting(l)} to confirm</span>}
              </Button>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Which subject is each one?</CardTitle>
              <CardDescription>
                Your names stay exactly as you wrote them. This only tells the system that, for example, MATHS in one class and MATHEMATICS in another are the same subject, so whole-grade results line up. CRE, IRE and HRE are all Religious Education. Marks, teachers and timetables do not change.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Matches key={`${level.level}-${version}`} schoolId={schoolId} level={level} classes={classes} busy={isBusy} save={save} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Order on marklists and reports</CardTitle>
              <CardDescription>Move a subject up or down. Every class in {levelLabel(level)} follows this order.</CardDescription>
            </CardHeader>
            <CardContent>
              <Order key={`${level.level}-${version}`} schoolId={schoolId} level={level} busy={isBusy} save={save} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
