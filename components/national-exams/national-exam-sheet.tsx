'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getNationalExamSheet,
  removeDeletedLearnerResults,
  saveNationalExamEntries,
  type EntryInput,
  type NationalExamSheet,
} from '@/app/actions/national-exams'
import { NATIONAL_EXAMS, parseEntry, type NationalExamCode } from '@/lib/national-exams'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AlertCircle, Check, Loader2, Printer, UploadCloud } from 'lucide-react'
import { ResultsEntryGrid, type CellEdit } from './results-entry-grid'
import { ResultsAnalysis } from './results-analysis'
import { CombinedResults } from './combined-results'

const AUTOSAVE_DELAY_MS = 1200

interface Props {
  schoolId: string
  classId: string
  exam: NationalExamCode
  /** Where to send the user if their login has expired. */
  loginHref?: string
  /** open on this tab (e.g. the admin portal's "Combined" card) */
  initialTab?: Tab
}

type Tab = 'entry' | 'results' | 'combined'

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

export function NationalExamSheetView({ schoolId, classId, exam, loginHref, initialTab = 'entry' }: Props) {
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  const [tab, setTab] = useState<Tab>(initialTab)
  const [sheet, setSheet] = useState<NationalExamSheet | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)

  const pendingRef = useRef(new Map<string, EntryInput>())
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savingRef = useRef(false)
  const def = NATIONAL_EXAMS[exam]

  const load = useCallback(async () => {
    setIsLoading(true)
    setLoadError(null)
    const res = await getNationalExamSheet({ schoolId, classId, exam, year })
    if (res.ok) {
      setSheet(res)
      setDrafts({})
      setErrors({})
    } else {
      setSheet(null)
      setLoadError(res.error)
    }
    setIsLoading(false)
  }, [schoolId, classId, exam, year])

  useEffect(() => {
    load()
  }, [load])

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (savingRef.current || pendingRef.current.size === 0) return
    const batch = new Map(pendingRef.current)
    pendingRef.current.clear()
    savingRef.current = true
    setStatus('saving')

    let res: Awaited<ReturnType<typeof saveNationalExamEntries>>
    try {
      res = await saveNationalExamEntries({ schoolId, classId, exam, year, entries: [...batch.values()] })
    } catch {
      res = { ok: false, error: 'Network problem. Check your connection.' }
    }
    savingRef.current = false

    if (!res.ok) {
      // Put the failed changes back unless the user has since changed them again.
      batch.forEach((entry, key) => {
        if (!pendingRef.current.has(key)) pendingRef.current.set(key, entry)
      })
      setSaveError(res.error)
      setStatus('error')
      return
    }
    setSaveError(null)
    if (pendingRef.current.size > 0) {
      setStatus('pending')
      timerRef.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS)
    } else {
      setStatus('saved')
    }
  }, [schoolId, classId, exam, year])

  const scheduleSave = useCallback(() => {
    setStatus((s) => (s === 'error' ? s : 'pending'))
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS)
  }, [flush])

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (pendingRef.current.size > 0 || savingRef.current) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [])

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  const handleCellsChange = useCallback(
    (edits: CellEdit[]) => {
      if (!sheet) return
      const isPaste = edits.length > 1
      const nextDrafts = { ...drafts }
      const nextErrors = { ...errors }
      const pointUpdates = new Map<string, Record<string, number | null>>()

      for (const { learnerId, areaCode, raw } of edits) {
        const key = `${learnerId}|${areaCode}`
        const parsed = parseEntry(exam, raw)
        if (parsed.ok) {
          delete nextErrors[key]
          if (isPaste) delete nextDrafts[key]
          else nextDrafts[key] = raw
          pendingRef.current.set(key, { learnerId, subjectCode: areaCode, points: parsed.points })
          const forLearner = pointUpdates.get(learnerId) ?? {}
          forLearner[areaCode] = parsed.points
          pointUpdates.set(learnerId, forLearner)
        } else {
          nextDrafts[key] = raw
          nextErrors[key] = parsed.error
          // Never save an invalid value; the last saved value stays in place.
          pendingRef.current.delete(key)
        }
      }

      setDrafts(nextDrafts)
      setErrors(nextErrors)
      if (pointUpdates.size > 0) {
        setSheet({
          ...sheet,
          learners: sheet.learners.map((l) => {
            const upd = pointUpdates.get(l.id)
            if (!upd) return l
            const points = { ...l.points }
            for (const [code, p] of Object.entries(upd)) {
              if (p === null) delete points[code]
              else points[code] = p
            }
            return { ...l, points }
          }),
        })
        scheduleSave()
      }
    },
    [sheet, drafts, errors, exam, scheduleSave]
  )

  const handleCellBlur = useCallback(
    (learnerId: string, areaCode: string) => {
      const key = `${learnerId}|${areaCode}`
      if (errors[key] || drafts[key] === undefined) return
      const next = { ...drafts }
      delete next[key]
      setDrafts(next)
    },
    [drafts, errors]
  )

  const handleAssessmentNumber = useCallback(
    (learnerId: string, value: string) => {
      pendingRef.current.set(`${learnerId}|#`, { learnerId, assessmentNumber: value.trim() || null })
      if (sheet) {
        setSheet({
          ...sheet,
          learners: sheet.learners.map((l) => (l.id === learnerId ? { ...l, assessmentNumber: value.trim() || null } : l)),
        })
      }
      scheduleSave()
    },
    [sheet, scheduleSave]
  )

  const handleRemoveDeleted = useCallback(
    async (learner: NationalExamSheet['learners'][number]) => {
      const candidateId = learner.id.replace(/^candidate:/, '')
      if (!confirm(`Remove ${learner.name} from the ${exam} ${year} results?\n\nThis learner's record was deleted. Their results will be removed from the results sheet and slip. This cannot be undone.`)) return
      const res = await removeDeletedLearnerResults({ schoolId, classId, exam, year, candidateId })
      if (!res.ok) {
        setSaveError(res.error)
        setStatus('error')
        return
      }
      setSheet((s) => (s ? { ...s, learners: s.learners.filter((l) => l.id !== learner.id) } : s))
    },
    [schoolId, classId, exam, year]
  )

  const invalidCount = Object.keys(errors).length
  const busy = status === 'pending' || status === 'saving'

  return (
    <div className="space-y-4">
      {/* Print only the results section */}
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #national-exam-print, #national-exam-print * { visibility: visible !important; }
        #national-exam-print { position: absolute; left: 0; top: 0; width: 100%; }
      }`}</style>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">
            {def.code} Results{sheet ? `: ${sheet.className}` : ''}
          </h1>
          <p className="text-sm text-muted-foreground">
            {def.name}. Enter points (1 to {def.maxPoints}) or the level on the result slip (
            {def.levels.map((l) => l.level).join(', ')}).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-sm text-muted-foreground" htmlFor="ne-year">Year</label>
          <select
            id="ne-year"
            value={year}
            disabled={busy}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded border border-input bg-background px-2 py-1 text-sm"
          >
            {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 p-6 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading...
        </div>
      )}

      {!isLoading && loadError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Cannot open results</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{loadError}</p>
            {loginHref && (
              <Button size="sm" variant="outline" onClick={() => (window.location.href = loginHref)}>
                Log in again
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {!isLoading && sheet && (
        <>
          {!sheet.canEdit && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>This school account is locked, so results are read-only.</AlertDescription>
            </Alert>
          )}

          {sheet.canEdit && sheet.editableAreas.length < def.learningAreas.length && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                You can enter:{' '}
                <strong>{def.learningAreas.filter((a) => sheet.editableAreas.includes(a.code)).map((a) => a.name).join(', ')}</strong>.
                Other learning areas and assessment numbers are entered by their subject teachers, the class teacher or the school admin.
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border p-0.5">
              {(['entry', 'results', ...(sheet.canEditNumbers && sheet.streamCount > 1 ? (['combined'] as const) : [])] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
                >
                  {t === 'entry' ? 'Enter results' : t === 'results' ? 'Results & analysis' : 'Combined (all streams)'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3 text-sm">
              {status === 'pending' && <span className="flex items-center gap-1 text-muted-foreground"><UploadCloud className="h-4 w-4" /> Unsaved changes</span>}
              {status === 'saving' && <span className="flex items-center gap-1 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Saving...</span>}
              {status === 'saved' && <span className="flex items-center gap-1 text-green-600"><Check className="h-4 w-4" /> All changes saved</span>}
              {status === 'error' && (
                <span className="flex items-center gap-2 text-red-600">
                  <AlertCircle className="h-4 w-4" /> {saveError}
                  <Button size="sm" variant="outline" onClick={() => void flush()}>Retry</Button>
                </span>
              )}
              {tab !== 'entry' && (
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="mr-1 h-4 w-4" /> Print
                </Button>
              )}
            </div>
          </div>

          {invalidCount > 0 && tab === 'entry' && (
            <p className="text-sm text-red-600">
              {invalidCount} cell(s) are invalid and were not saved. Enter 1 to {def.maxPoints} or a level such as{' '}
              {def.levels[1].level}.
            </p>
          )}

          {tab === 'entry' ? (
            <ResultsEntryGrid
              key={`${classId}-${year}`}
              exam={exam}
              learners={sheet.learners}
              drafts={drafts}
              errors={errors}
              readOnly={!sheet.canEdit}
              editableAreas={sheet.editableAreas}
              canEditNumbers={sheet.canEditNumbers}
              onCellsChange={handleCellsChange}
              onCellBlur={handleCellBlur}
              onAssessmentNumberChange={handleAssessmentNumber}
              onRemoveDeleted={sheet.canEditNumbers ? handleRemoveDeleted : undefined}
            />
          ) : tab === 'combined' && sheet.canEditNumbers && sheet.streamCount > 1 ? (
            <CombinedResults schoolId={schoolId} classId={classId} exam={exam} year={year} />
          ) : (
            <ResultsAnalysis
              exam={exam}
              year={year}
              schoolName={sheet.schoolName}
              classId={classId}
              className={sheet.className}
              learners={sheet.learners}
              whatsapp={sheet.whatsappEnabled && sheet.canEditNumbers}
            />
          )}

          {sheet.lastUpdatedBy && sheet.lastUpdatedAt && (
            <p className="text-xs text-muted-foreground">
              Last updated by {sheet.lastUpdatedBy} on {new Date(sheet.lastUpdatedAt).toLocaleString()}.
            </p>
          )}
        </>
      )}
    </div>
  )
}
