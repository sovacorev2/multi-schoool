'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarCheck, Loader2 } from 'lucide-react'
import { getSchoolYearStatus, startSchoolYear, type SchoolYearStatus } from '@/app/actions/school-year'
import { PromotionList } from '@/components/promotion-list'
import { pendingText } from '@/lib/promotion'
import { promotionYear } from '@/lib/school-year'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/**
 * Used by the school admin (New School Year) and by the super admin.
 * `showClasses`: list the classes not promoted yet, each with a Promote button.
 */
export function StartSchoolYear({ schoolId, onStarted, showClasses = true }: { schoolId: string; onStarted?: () => void; showClasses?: boolean }) {
  const [status, setStatus] = useState<SchoolYearStatus | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [hadPending, setHadPending] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isStarting, setIsStarting] = useState(false)

  const load = useCallback(async () => {
    try {
      const latest = await getSchoolYearStatus(schoolId)
      setStatus(latest)
      if (latest?.pending.length) setHadPending(true)
    } catch (err) {
      console.error('[StartSchoolYear]', err)
      setStatus(null)
    }
    setIsLoading(false)
  }, [schoolId])

  useEffect(() => { load() }, [load])

  const start = async () => {
    if (!status) return
    const { current, next, pending } = status
    const promoted = pending.length === 0
    const ok = confirm(
      promoted
        ? `Start ${next}?\n\nTeachers will be able to create ${next} exams. All ${current} exams and marks stay saved. This cannot be undone here.`
        : `These classes have NOT been promoted at the end of ${current}:\n\n${pending.map((c) => `${c.name}: ${c.learners} learner${c.learners === 1 ? '' : 's'}`).join('\n')}\n\nIf you start ${next} now, their ${next} marks will be entered under their old classes.\n\nOnly continue if these learners are already in their ${next} classes.`,
    )
    if (!ok) return
    setIsStarting(true)
    try {
      const res = await startSchoolYear(schoolId, next, !promoted)
      if (res.success) onStarted?.()
      setMessage(res.success ? `${next} has started. Teachers can now create ${next} exams.` : res.error || `Could not start ${next}`)
    } catch (err) {
      console.error('[StartSchoolYear]', err)
      setMessage(`Could not start ${next}. Check your connection and try again.`)
    }
    setIsStarting(false)
    await load()
  }

  // Only while the closing year is the one being promoted. The list stays after
  // the last class is done, to show the result.
  const showPromotions = showClasses && !!status?.canStart && status.current === promotionYear() && hadPending

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarCheck className="w-5 h-5" /> School year</CardTitle>
        <CardDescription>
          {isLoading ? 'Checking...' : status
            ? `This school is in ${status.current}. Teachers cannot create ${status.next} exams until you start ${status.next}. Marks from earlier years stay saved.`
            : 'Could not load the school year. Refresh the page to try again.'}
        </CardDescription>
      </CardHeader>
      {status && (
        <CardContent className="space-y-3">
          {showPromotions && <PromotionList schoolId={schoolId} pendingOnly onPromoted={load} />}
          {message && <p role="status" className="text-sm font-medium">{message}</p>}
          {status.canStart ? (
            <>
              <p className="text-sm">
                {status.pending.length === 0
                  ? `Every class has been promoted at the end of ${status.current}.`
                  : `${showPromotions ? '' : `Not promoted yet: ${pendingText(status.pending)}. `}Promote these classes first, then start ${status.next}.`}
              </p>
              <Button onClick={start} disabled={isStarting} variant={status.pending.length === 0 ? 'default' : 'outline'}>
                {isStarting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Start {status.next}
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">You can start {status.next} from October {status.current}.</p>
          )}
        </CardContent>
      )}
    </Card>
  )
}
