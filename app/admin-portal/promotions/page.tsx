'use client'

export const dynamic = 'force-dynamic'

import { useState } from 'react'
import { useSchool } from '@/lib/school-context'
import { undoPromotion, type PromotionBatch } from '@/app/actions/promotion'
import { PromotionList } from '@/components/promotion-list'
import { promotionYear } from '@/lib/school-year'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertCircle, ArrowUpCircle, CheckCircle2, Undo2 } from 'lucide-react'

export default function PromotionsPage() {
  const { currentSchool } = useSchool()
  const year = promotionYear()
  const [batches, setBatches] = useState<PromotionBatch[]>([])
  // Changes after an undo, so the class list starts again from what is saved
  const [listVersion, setListVersion] = useState(0)
  const [isRunning, setIsRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const undo = async (b: PromotionBatch) => {
    if (!currentSchool?.id) return
    if (!confirm(`Undo the ${b.academic_year} promotion run of ${new Date(b.created_at).toLocaleString()}?\n\nEvery learner goes back to the class they were in before (learners changed since then are left as they are).`)) return
    setIsRunning(true)
    try {
      const res = await undoPromotion(currentSchool.id, b.id)
      if (res.success) {
        setError(null)
        setNotice(`Undone: ${res.restored} learners restored${res.skipped ? `, ${res.skipped} skipped because they were changed after the run` : ''}.`)
      } else setError(res.error || 'Undo failed')
    } catch (err) {
      console.error('[promotions]', err)
      setError('Could not undo. Check your connection and refresh the page.')
    }
    setListVersion((v) => v + 1)
    setIsRunning(false)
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
            Promote one class at a time, or all of them together. Grade 9 (or your top class) completes school, leaves the class lists, and is kept on <Link href="/admin-portal/completed" className="font-medium text-blue-700 underline">Completed Learners</Link>.
            Open a class and untick a learner to keep them back (repeating). Marks and national exam results stay with each learner,
            and past marklists keep showing the learners who sat each exam.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
          {notice && <Alert><CheckCircle2 className="h-4 w-4" /><AlertDescription>{notice}</AlertDescription></Alert>}

          <p className="text-sm">
            <span className="font-medium">Academic year ending: {year}.</span> Promoted learners are in their new class from {year + 1}.
          </p>
          {currentSchool?.id && <PromotionList key={`${currentSchool.id}:${listVersion}`} schoolId={currentSchool.id} onLoaded={setBatches} />}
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
