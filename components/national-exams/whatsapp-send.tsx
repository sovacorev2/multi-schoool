'use client'

// Send KJSEA/KPSEA results to parents on WhatsApp, the same way as the
// marklist: WhatsApp opens on the teacher's phone/computer with the message
// filled in, they press Send, then move to the next parent. No positions
// (see nationalExamWhatsAppMessage in lib/national-exams.ts).

import { useMemo, useState } from 'react'
import type { SheetLearner } from '@/app/actions/national-exams'
import { nationalExamWhatsAppMessage, summarizeLearner, whatsappNumber, type NationalExamCode } from '@/lib/national-exams'
import { Button } from '@/components/ui/button'
import { MessageCircle, X } from 'lucide-react'

interface Common {
  exam: NationalExamCode
  year: number
  schoolName: string
  className: string
  /** the address of a learner's parent page, or null if these results are not released */
  linkFor: (learnerId: string) => string | null
}

function openWhatsApp(c: Common, learner: SheetLearner): boolean {
  const to = whatsappNumber(learner.parentPhone)
  if (!to) return false
  const text = nationalExamWhatsAppMessage({
    exam: c.exam,
    year: c.year,
    schoolName: c.schoolName,
    className: c.className,
    learnerName: learner.name,
    assessmentNumber: learner.assessmentNumber,
    points: learner.points,
    link: c.linkFor(learner.id),
  })
  window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  return true
}

/** One learner's results to their parent. Hidden when there is no usable phone. */
export function WhatsAppResultButton(props: Common & { learner: SheetLearner }) {
  if (!whatsappNumber(props.learner.parentPhone)) {
    return <span className="text-xs text-muted-foreground" title="No parent phone saved for this learner">No phone</span>
  }
  return (
    <button
      type="button"
      onClick={() => openWhatsApp(props, props.learner)}
      className="inline-flex items-center gap-1 rounded border border-green-200 bg-green-50 px-2 py-0.5 text-xs text-green-700 hover:bg-green-100 print:hidden"
      title={`Send ${props.learner.name}'s results to the parent on WhatsApp`}
    >
      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
    </button>
  )
}

/** "Send all via WhatsApp": one parent at a time. */
export function WhatsAppBulkSender(props: Common & { learners: SheetLearner[] }) {
  const { queue, noPhone } = useMemo(() => {
    const withResults = props.learners.filter((l) => summarizeLearner(props.exam, l.points).areasEntered > 0)
    return {
      queue: withResults.filter((l) => whatsappNumber(l.parentPhone)),
      noPhone: withResults.filter((l) => !whatsappNumber(l.parentPhone)),
    }
  }, [props.learners, props.exam])
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const [sent, setSent] = useState(0)

  const start = () => {
    setIndex(0)
    setSent(0)
    setOpen(true)
  }
  const current = queue[index]
  const done = index >= queue.length

  return (
    <>
      <Button size="sm" onClick={start} disabled={queue.length === 0} className="bg-green-600 text-white hover:bg-green-700 print:hidden">
        <MessageCircle className="mr-1 h-4 w-4" /> Send all via WhatsApp ({queue.length})
      </Button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" role="dialog" aria-modal="true" aria-label="Send results via WhatsApp">
          <div className="w-full max-w-md overflow-hidden rounded-lg bg-background shadow-xl">
            <div className="flex items-start justify-between bg-green-600 p-4 text-white">
              <div>
                <h3 className="text-lg font-semibold">Send {props.exam} results via WhatsApp</h3>
                <p className="text-sm opacity-90">{props.className}: {queue.length} parent(s)</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded p-1 hover:bg-white/15">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {!done && current ? (
                <>
                  <div>
                    <div className="mb-1 flex justify-between text-sm text-muted-foreground">
                      <span>{index + 1} of {queue.length}</span>
                      <span>{sent} opened</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted">
                      <div className="h-2 rounded-full bg-green-600 transition-all" style={{ width: `${(index / queue.length) * 100}%` }} />
                    </div>
                  </div>
                  <div className="rounded-lg border p-4 text-center">
                    <p className="text-lg font-semibold">{current.name}</p>
                    <p className="text-sm text-muted-foreground">Parent: {current.parentPhone}</p>
                    <p className="text-sm text-muted-foreground">
                      Mean: {summarizeLearner(props.exam, current.points).meanPoints ?? '-'} points
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    WhatsApp opens with the message ready. Press Send there, then come back for the next parent.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      className="flex-1 bg-green-600 text-white hover:bg-green-700"
                      onClick={() => {
                        if (openWhatsApp(props, current)) setSent((n) => n + 1)
                        setIndex((i) => i + 1)
                      }}
                    >
                      <MessageCircle className="mr-1 h-4 w-4" /> Open WhatsApp
                    </Button>
                    <Button variant="outline" onClick={() => setIndex((i) => i + 1)}>Skip</Button>
                  </div>
                </>
              ) : (
                <div className="space-y-2 text-center">
                  <p className="font-semibold">Done</p>
                  <p className="text-sm text-muted-foreground">Opened WhatsApp for {sent} of {queue.length} parent(s).</p>
                  <Button onClick={() => setOpen(false)}>Close</Button>
                </div>
              )}

              {noPhone.length > 0 && (
                <p className="border-t pt-3 text-xs text-amber-700">
                  No usable parent phone ({noPhone.length}): {noPhone.map((l) => l.name).join(', ')}. Add the numbers in the Learners tab.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
