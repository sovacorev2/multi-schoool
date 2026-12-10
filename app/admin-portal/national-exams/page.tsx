'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { useSchool } from '@/lib/school-context'
import { listNationalExamClasses, type NationalExamClassSummary } from '@/app/actions/national-exams'
import { NationalExamSheetView } from '@/components/national-exams/national-exam-sheet'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertCircle, ArrowLeft, Award, Layers, Loader2 } from 'lucide-react'

export default function AdminNationalExamsPage() {
  const { currentSchool } = useSchool()
  const year = new Date().getFullYear()
  const [classes, setClasses] = useState<NationalExamClassSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [selected, setSelected] = useState<NationalExamClassSummary | null>(null)
  const [openTab, setOpenTab] = useState<'entry' | 'combined'>('entry')

  useEffect(() => {
    if (!currentSchool?.id || selected) return
    let cancelled = false
    setIsLoading(true)
    listNationalExamClasses(currentSchool.id, year).then((res) => {
      if (cancelled) return
      if (res.ok) {
        setClasses(res.classes)
        setError(null)
      } else {
        setError(res.error)
      }
      setIsLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [currentSchool?.id, year, selected])

  if (!currentSchool) return null

  if (selected) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
          <ArrowLeft className="mr-1 h-4 w-4" /> All classes
        </Button>
        <NationalExamSheetView
          key={`${selected.classId}-${openTab}`}
          schoolId={currentSchool.id}
          classId={selected.classId}
          exam={selected.exam}
          initialTab={openTab}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">National Exams</h1>
        <p className="text-sm text-muted-foreground">
          KJSEA (Grade 9) and KPSEA (Grade 6) results. Enter them before promoting learners to the next class.
        </p>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading classes...
        </div>
      )}

      {!isLoading && error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!isLoading && !error && classes.length === 0 && (
        <p className="text-muted-foreground">
          No Grade 9 or Grade 6 classes found. Class names must start with &quot;Grade 9&quot; or &quot;Grade 6&quot;.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {/* One "combined" card per exam whose grade has more than one stream */}
        {(['KJSEA', 'KPSEA'] as const).map((exam) => {
          const streams = classes.filter((c) => c.exam === exam)
          if (streams.length < 2) return null
          const withResults = streams.reduce((n, c) => n + c.candidatesWithResults, 0)
          const total = streams.reduce((n, c) => n + c.learnersInClass, 0)
          return (
            <Card
              key={`combined-${exam}`}
              className="cursor-pointer border-primary/40 bg-primary/5 transition hover:border-primary"
              onClick={() => { setOpenTab('combined'); setSelected(streams[0]) }}
            >
              <CardContent className="space-y-1 p-4">
                <div className="flex items-center gap-2 font-semibold">
                  <Layers className="h-4 w-4 text-primary" /> {exam === 'KJSEA' ? 'Grade 9' : 'Grade 6'}: all streams combined
                </div>
                <div className="text-sm text-muted-foreground">{exam} {year}, {streams.length} streams</div>
                <div className="text-sm">{withResults} of {total} learner(s) have results</div>
              </CardContent>
            </Card>
          )
        })}
        {classes.map((c) => (
          <Card key={c.classId} className="cursor-pointer transition hover:border-primary" onClick={() => { setOpenTab('entry'); setSelected(c) }}>
            <CardContent className="space-y-1 p-4">
              <div className="flex items-center gap-2 font-semibold">
                <Award className="h-4 w-4 text-primary" /> {c.className}
              </div>
              <div className="text-sm text-muted-foreground">{c.exam} {year}</div>
              <div className="text-sm">
                {c.candidatesWithResults} of {c.learnersInClass} learner(s) have results
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
