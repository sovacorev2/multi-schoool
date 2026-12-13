'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, ArrowUpCircle, CheckCircle2, ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { getPromotionData, runPromotion, type PromotionBatch, type PromotionMove } from '@/app/actions/promotion'
import { sortClassesByLevel } from '@/lib/class-sort-utils'
import { COMPLETED, suggestNextClass, type ClassPromotion } from '@/lib/promotion'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

// Destination value for each class: a class id, COMPLETED, or STAY.
const STAY = 'STAY'
const learnerCount = (n: number) => `${n} learner${n === 1 ? '' : 's'}`

/**
 * The classes of a school at the end of the year, each with its own Promote
 * button, and one button for all. Used on Promotions, New School Year and by
 * the super admin.
 */
export function PromotionList({ schoolId, pendingOnly = false, onLoaded, onPromoted }: {
  schoolId: string
  /** leave out the classes that are already promoted */
  pendingOnly?: boolean
  onLoaded?: (batches: PromotionBatch[]) => void
  onPromoted?: () => void
}) {
  const [year, setYear] = useState<number | null>(null)
  const [placed, setPlaced] = useState(0)
  const [classes, setClasses] = useState<ClassPromotion[]>([])
  const [dest, setDest] = useState<Record<string, string>>({})
  // Learners NOT moving (repeating), by learner id
  const [repeaters, setRepeaters] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [isLoading, setIsLoading] = useState(true)
  const [isRunning, setIsRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await getPromotionData(schoolId)
      if (!res.ok) {
        setError(res.error)
      } else {
        const sorted = sortClassesByLevel(res.classes) as ClassPromotion[]
        const names = sorted.map((c) => c.name)
        const idByName = new Map(sorted.map((c) => [c.name, c.id]))
        setClasses(sorted)
        setYear(res.year)
        setPlaced(res.alreadyPlaced)
        // Choices already made for the other classes are kept. Whoever is
        // still in a promoted class was kept back, so nobody is moved from it
        // unless the admin chooses a class again.
        setDest((prev) => Object.fromEntries(sorted.map((c) => {
          if (c.promoted) return [c.id, STAY]
          if (prev[c.id]) return [c.id, prev[c.id]]
          const next = suggestNextClass(c.name, names)
          return [c.id, next === COMPLETED ? COMPLETED : (next && idByName.get(next)) || STAY]
        })))
        onLoaded?.(res.batches)
      }
    } catch (err) {
      console.error('[PromotionList]', err)
      setError('Could not load the classes. Check your connection and refresh the page.')
    }
    setIsLoading(false)
    // onLoaded is a state setter of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId])

  useEffect(() => { load() }, [load])

  const toggle = (set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) =>
    set((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const destName = (c: ClassPromotion) => classes.find((k) => k.id === dest[c.id])?.name
  const plan = (list: ClassPromotion[]) => {
    const moves: PromotionMove[] = []
    let up = 0, done = 0, stay = 0
    for (const c of list) {
      const d = dest[c.id] || STAY
      for (const l of c.learners) {
        if (d === STAY || repeaters.has(l.id)) stay++
        else if (d === COMPLETED) { moves.push({ learnerId: l.id, toClassId: null, toStatus: 'completed' }); done++ }
        else { moves.push({ learnerId: l.id, toClassId: d, toStatus: 'active' }); up++ }
      }
    }
    return { moves, up, done, stay }
  }

  const promote = async (list: ClassPromotion[]) => {
    const p = plan(list)
    if (year === null || p.moves.length === 0) return
    const going = list.filter((c) => plan([c]).moves.length > 0)
    const ok = confirm(
      `Promote ${going.length === 1 ? going[0].name : `${going.length} classes`} at the end of ${year}?\n\n` +
        going.map((c) => `${c.name}: ${dest[c.id] === COMPLETED ? 'completes school' : `goes to ${destName(c)}`}`).join('\n') +
        `\n\n${p.up} move up, ${p.done} complete school (leave the class lists), ${p.stay} stay.\n\n` +
        'Marks and KJSEA/KPSEA results stay with each learner, and old marklists still show who sat each exam. You can undo this afterwards on the Promotions page.',
    )
    if (!ok) return
    setIsRunning(true)
    setNotice(null)
    setError(null)
    try {
      const res = await runPromotion(schoolId, year, p.moves)
      if (res.success) {
        setNotice(`${going.map((c) => c.name).join(', ')} promoted: ${res.moved} moved up, ${res.completed} completed school.`)
        onPromoted?.()
      } else setError(res.error || 'Promotion failed. Nothing was changed.')
    } catch (err) {
      console.error('[PromotionList]', err)
      setError('The connection was lost. The list below shows which classes were promoted.')
    }
    await load()
    setIsRunning(false)
  }

  if (isLoading) {
    return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading classes...</p>
  }

  const isPending = (c: ClassPromotion) => !c.promoted && c.learners.length > 0
  const pending = classes.filter(isPending)
  const shown = pendingOnly ? pending : classes
  const needsChoice = pending.filter((c) => dest[c.id] === STAY)
  const all = plan(classes)

  return (
    <div className="space-y-4">
      {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
      {notice && <Alert role="status"><CheckCircle2 className="h-4 w-4" /><AlertDescription>{notice}</AlertDescription></Alert>}

      {year !== null && classes.length > 0 && (
        pending.length > 0 ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Not promoted yet ({pending.length} of {classes.filter((c) => c.promoted || c.learners.length > 0).length} classes)</p>
            <p>{pending.map((c) => `${c.name} (${c.learners.length})`).join(', ')}</p>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Every class has been promoted at the end of {year}.</p>
        )
      )}
      {!pendingOnly && placed > 0 && (
        <p className="text-sm text-muted-foreground">{learnerCount(placed)} already in their {Number(year) + 1} class {placed === 1 ? 'is' : 'are'} not listed.</p>
      )}
      {needsChoice.length > 0 && (
        <p className="text-sm">Choose where these classes go: <strong>{needsChoice.map((c) => c.name).join(', ')}</strong></p>
      )}

      {shown.length > 0 && (
        <div className="border rounded-lg divide-y bg-background">
          {shown.map((c) => {
            const d = dest[c.id] || STAY
            const open = expanded.has(c.id)
            const staying = c.learners.filter((l) => repeaters.has(l.id)).length
            const empty = c.learners.length === 0
            return (
              <div key={c.id} className="p-3" data-class={c.name}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <button
                    type="button"
                    onClick={() => toggle(setExpanded, c.id)}
                    aria-expanded={open}
                    className="flex items-center gap-1 font-medium min-w-[9rem] text-left"
                    disabled={empty}
                  >
                    {empty ? <span className="w-4" /> : open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    {c.name}
                  </button>
                  <span className={`text-xs rounded-full px-2 py-0.5 ${c.promoted ? 'bg-emerald-100 text-emerald-800' : empty ? 'bg-gray-100 text-gray-600' : 'bg-amber-100 text-amber-900'}`}>
                    {c.promoted ? (empty ? 'Promoted' : `Promoted, ${c.learners.length} kept`) : empty ? 'No learners to promote' : `${learnerCount(c.learners.length)}, not promoted`}
                  </span>
                  {!empty && (
                    <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
                      <span className="text-sm">goes to</span>
                      <select
                        aria-label={`Destination for ${c.name}`}
                        className="border rounded px-2 py-1 bg-background text-sm"
                        value={d}
                        disabled={isRunning}
                        onChange={(e) => setDest((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      >
                        <option value={STAY}>Stay (do not move)</option>
                        <option value={COMPLETED}>Completed (leaves school)</option>
                        {classes.filter((k) => k.id !== c.id).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                      </select>
                      <Button size="sm" variant="outline" aria-label={`Promote ${c.name}`} disabled={isRunning || plan([c]).moves.length === 0} onClick={() => promote([c])}>
                        Promote
                      </Button>
                    </span>
                  )}
                </div>
                {staying > 0 && d !== STAY && <p className="pl-5 pt-1 text-xs text-amber-700">{staying} repeating</p>}
                {open && !empty && (
                  <div className="mt-3 pl-5">
                    <p className="text-xs text-muted-foreground mb-2">{d === STAY ? 'To move these learners, first choose the class they go to.' : `Untick a learner to keep them in ${c.name} (repeating).`}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1">
                      {c.learners.map((l) => (
                        <label key={l.id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={!repeaters.has(l.id)} onChange={() => toggle(setRepeaters, l.id)} disabled={d === STAY || isRunning} />
                          <span className={repeaters.has(l.id) ? 'text-amber-700' : ''}>{l.name}</span>
                          {l.admission_number && <span className="text-xs text-muted-foreground">{l.admission_number}</span>}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {all.moves.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 rounded-lg p-3">
          <p className="text-sm"><strong>{all.up}</strong> move up, <strong>{all.done}</strong> complete school, <strong>{all.stay}</strong> stay</p>
          <Button onClick={() => promote(classes)} disabled={isRunning}>
            {isRunning ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowUpCircle className="w-4 h-4 mr-2" />}
            Promote all together
          </Button>
        </div>
      )}
    </div>
  )
}
