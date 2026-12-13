'use client'

export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSchool } from '@/lib/school-context'
import { sortClassesByLevel } from '@/lib/class-sort-utils'
import { suggestNextClass, COMPLETED } from '@/lib/promotion'
import { promotionYear } from '@/lib/school-year'
import {
  getPromotionData,
  runPromotion,
  undoPromotion,
  type PromotionBatch,
  type PromotionClass,
  type PromotionMove,
} from '@/app/actions/promotion'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertCircle, ArrowUpCircle, CheckCircle2, ChevronDown, ChevronRight, Loader2, Undo2 } from 'lucide-react'

// Destination value for each class: a class id, COMPLETED, or STAY.
const STAY = 'STAY'

export default function PromotionsPage() {
  const { currentSchool } = useSchool()
  const [year, setYear] = useState(() => promotionYear())
  const [placed, setPlaced] = useState(0)
  const [classes, setClasses] = useState<PromotionClass[]>([])
  const [batches, setBatches] = useState<PromotionBatch[]>([])
  const [dest, setDest] = useState<Record<string, string>>({})
  // learners NOT moving (repeating), by learner id
  const [repeaters, setRepeaters] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [isLoading, setIsLoading] = useState(true)
  const [isRunning, setIsRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!currentSchool?.id) return
    setIsLoading(true)
    const res = await getPromotionData(currentSchool.id)
    if (!res.ok) {
      setError(res.error)
      setIsLoading(false)
      return
    }
    const sorted = sortClassesByLevel(res.classes) as PromotionClass[]
    const names = sorted.map((c) => c.name)
    const byName = new Map(sorted.map((c) => [c.name, c.id]))
    // After a run, whoever is still listed was kept back on purpose: do not
    // suggest moving them.
    const alreadyRun = res.batches.some((b) => b.academic_year === res.year && !b.undone_at)
    const defaults: Record<string, string> = {}
    for (const c of sorted) {
      if (alreadyRun) { defaults[c.id] = STAY; continue }
      const s = suggestNextClass(c.name, names)
      defaults[c.id] = s === COMPLETED ? COMPLETED : s ? byName.get(s) || STAY : STAY
    }
    setClasses(sorted)
    setBatches(res.batches)
    setYear(res.year)
    setPlaced(res.alreadyPlaced)
    setDest(defaults)
    setRepeaters(new Set())
    setError(null)
    setIsLoading(false)
  }, [currentSchool?.id])

  useEffect(() => { load() }, [load])

  const hasRun = batches.some((b) => b.academic_year === year && !b.undone_at)
  const needsChoice = useMemo(
    () => hasRun ? [] : classes.filter((c) => c.learners.length > 0 && dest[c.id] === STAY && suggestNextClass(c.name, classes.map((k) => k.name)) === null),
    [classes, dest, hasRun],
  )

  const plan = useMemo(() => {
    const moves: PromotionMove[] = []
    let up = 0, done = 0, stay = 0
    for (const c of classes) {
      const d = dest[c.id] || STAY
      for (const l of c.learners) {
        if (d === STAY || repeaters.has(l.id)) { stay++; continue }
        if (d === COMPLETED) { moves.push({ learnerId: l.id, toClassId: null, toStatus: 'completed' }); done++ }
        else { moves.push({ learnerId: l.id, toClassId: d, toStatus: 'active' }); up++ }
      }
    }
    return { moves, up, done, stay }
  }, [classes, dest, repeaters])

  const toggleRepeater = (id: string) =>
    setRepeaters((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const run = async () => {
    if (!currentSchool?.id || plan.moves.length === 0) return
    const ok = confirm(
      `Promote learners at the end of ${year}?\n\n` +
        `${plan.up} move up to their next class\n${plan.done} complete school (leave the class lists)\n${plan.stay} stay where they are\n\n` +
        `Marks and KJSEA/KPSEA results stay with each learner, and old marklists still show who sat each exam. You can undo this run afterwards.`,
    )
    if (!ok) return
    setIsRunning(true)
    setNotice(null)
    const res = await runPromotion(currentSchool.id, year, plan.moves)
    setIsRunning(false)
    if (!res.success) { setError(res.error || 'Promotion failed. Nothing was changed.'); return }
    setError(null)
    setNotice(`Done: ${res.moved} learners moved up, ${res.completed} completed.`)
    await load()
  }

  const undo = async (b: PromotionBatch) => {
    if (!currentSchool?.id) return
    if (!confirm(`Undo the ${b.academic_year} promotion run of ${new Date(b.created_at).toLocaleString()}?\n\nEvery learner goes back to the class they were in before (learners changed since then are left as they are).`)) return
    setIsRunning(true)
    const res = await undoPromotion(currentSchool.id, b.id)
    setIsRunning(false)
    if (!res.success) { setError(res.error || 'Undo failed'); return }
    setError(null)
    setNotice(`Undone: ${res.restored} learners restored${res.skipped ? `, ${res.skipped} skipped because they were changed after the run` : ''}.`)
    await load()
  }

  if (isLoading) {
    return <div className="flex items-center gap-2 text-muted-foreground p-6"><Loader2 className="w-4 h-4 animate-spin" /> Loading classes...</div>
  }

  return (
    <div className="space-y-6">
      <p className="text-sm">
        Promoting is one step of closing the year. See all the steps on <Link href="/admin-portal/new-year" className="font-medium text-blue-700 underline">New School Year</Link>.
      </p>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ArrowUpCircle className="w-5 h-5" /> End-of-year promotion</CardTitle>
          <CardDescription>
            Moves every class up in one step. Grade 9 (or your top class) completes school and leaves the class lists.
            Untick a learner to keep them in their class (repeating). Marks and national exam results stay with each learner,
            and past marklists keep showing the learners who sat each exam.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
          {notice && <Alert><CheckCircle2 className="h-4 w-4" /><AlertDescription>{notice}</AlertDescription></Alert>}

          <p className="text-sm">
            <span className="font-medium">Academic year ending: {year}.</span> Promoted learners are in their new class from {year + 1}.
          </p>
          {placed > 0 && (
            <p className="text-sm text-muted-foreground">
              {placed} learners are already in their {year + 1} class and are not listed.{hasRun && ' The learners below were kept in their class. To change the whole run, use Undo.'}
            </p>
          )}

          {needsChoice.length > 0 && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Choose where these classes go (they are set to stay): {needsChoice.map((c) => c.name).join(', ')}
              </AlertDescription>
            </Alert>
          )}

          <div className="border rounded-lg divide-y">
            {classes.map((c) => {
              const d = dest[c.id] || STAY
              const open = expanded.has(c.id)
              const staying = c.learners.filter((l) => repeaters.has(l.id)).length
              return (
                <div key={c.id} className="p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(c.id)}
                      className="flex items-center gap-1 font-medium min-w-[10rem] text-left"
                      disabled={c.learners.length === 0}
                    >
                      {c.learners.length > 0 ? (open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />) : <span className="w-4" />}
                      {c.name}
                    </button>
                    <span className="text-sm text-muted-foreground w-28">{c.learners.length} learners</span>
                    <span className="text-sm">goes to</span>
                    <select
                      aria-label={`Destination for ${c.name}`}
                      className="border rounded px-2 py-1 bg-background text-sm"
                      value={d}
                      onChange={(e) => setDest((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    >
                      <option value={STAY}>Stay (do not move)</option>
                      <option value={COMPLETED}>Completed (leaves school)</option>
                      {classes.filter((k) => k.id !== c.id).map((k) => (
                        <option key={k.id} value={k.id}>{k.name}</option>
                      ))}
                    </select>
                    {staying > 0 && d !== STAY && <span className="text-xs text-amber-700">{staying} repeating</span>}
                  </div>
                  {open && c.learners.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 pl-6">
                      {c.learners.map((l) => (
                        <label key={l.id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={!repeaters.has(l.id)} onChange={() => toggleRepeater(l.id)} disabled={d === STAY} />
                          <span className={repeaters.has(l.id) ? 'text-amber-700' : ''}>{l.name}</span>
                          {l.admission_number && <span className="text-xs text-muted-foreground">{l.admission_number}</span>}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 rounded-lg p-3">
            <div className="text-sm">
              <strong>{plan.up}</strong> move up, <strong>{plan.done}</strong> complete school, <strong>{plan.stay}</strong> stay
            </div>
            <Button onClick={run} disabled={isRunning || plan.moves.length === 0}>
              {isRunning ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowUpCircle className="w-4 h-4 mr-2" />}
              Promote now
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Previous promotion runs</CardTitle>
          <CardDescription>Undo puts every learner of a run back where they were.</CardDescription>
        </CardHeader>
        <CardContent>
          {batches.length === 0 ? (
            <p className="text-sm text-muted-foreground">No promotions run yet.</p>
          ) : (
            <div className="divide-y border rounded-lg">
              {batches.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <div>
                    <div className="font-medium">End of {b.academic_year}: {b.moved_count} moved up, {b.completed_count} completed</div>
                    <div className="text-muted-foreground">
                      {new Date(b.created_at).toLocaleString()} by {b.created_by || 'Unknown'}
                      {b.undone_at && ` · undone ${new Date(b.undone_at).toLocaleString()}`}
                    </div>
                  </div>
                  {!b.undone_at && (
                    <Button variant="outline" size="sm" onClick={() => undo(b)} disabled={isRunning}>
                      <Undo2 className="w-4 h-4 mr-1" /> Undo
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
