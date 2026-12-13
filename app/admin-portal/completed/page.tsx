'use client'

export const dynamic = 'force-dynamic'

// Admin Portal > Completed Learners: the kept class lists of learners who
// finished school, one year at a time.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, Download, Loader2, Printer } from 'lucide-react'
import { useSchool } from '@/lib/school-context'
import { getCompletedLearners, type CompletedData } from '@/app/actions/completed-learners'
import { averageText, completedCsv, completedHtml, nationalText, searchCompleted, type CompletedClass } from '@/lib/completed-learners'
import { genderLabel } from '@/lib/gender'
import { downloadCsv, printHtml } from '@/components/grade-exams'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export default function CompletedLearnersPage() {
  const { currentSchool } = useSchool()
  const schoolId = currentSchool?.id
  const [data, setData] = useState<CompletedData | null>(null)
  const [year, setYear] = useState<number | undefined>()
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!schoolId) return
    let cancelled = false
    setLoading(true)
    getCompletedLearners(schoolId, year)
      .then((res) => {
        if (cancelled) return
        setError(res.ok ? null : res.error)
        if (res.ok) setData(res.data)
      })
      .catch((err) => {
        console.error('[completed]', err)
        if (!cancelled) setError('Could not load the learners. Check your connection and refresh the page.')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [schoolId, year])

  const shown = data ? searchCompleted(data.classes, search) : []
  const total = data?.classes.reduce((n, c) => n + c.learners.length, 0) ?? 0

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Completed Learners</h2>
        <p className="text-gray-700">Learners who finished school, kept in the class they finished in. Their marks and results stay saved.</p>
      </div>
      {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
      {!data && loading && <p className="flex items-center gap-2 p-6 text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</p>}

      {data && data.year === null && (
        <p className="rounded-lg border bg-white p-5 text-gray-700">
          Nobody has completed school yet. When you promote your top class on{' '}
          <Link href="/admin-portal/promotions" className="font-medium text-blue-700 underline">Promotions</Link>, its list is kept here.
        </p>
      )}

      {data && data.year !== null && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium text-gray-800">
              Year completed
              <select
                value={data.year} disabled={loading} onChange={(e) => setYear(Number(e.target.value))}
                className="mt-1 block h-10 rounded-md border border-input bg-white px-3 font-normal"
              >
                {data.years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="min-w-48 flex-1 text-sm font-medium text-gray-800">
              Search
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, admission number or phone" className="mt-1 h-10 bg-white font-normal" />
            </label>
            <div className="flex gap-2">
              <Button variant="outline" className="h-10" disabled={loading || shown.length === 0} onClick={() => printHtml(completedHtml(shown, { school: currentSchool?.name ?? '', year: data.year! }))}>
                <Printer className="mr-1 h-4 w-4" aria-hidden="true" /> Print
              </Button>
              <Button variant="outline" className="h-10" disabled={loading || shown.length === 0} onClick={() => downloadCsv(completedCsv(shown, data.year!), `Completed learners ${data.year}`)}>
                <Download className="mr-1 h-4 w-4" aria-hidden="true" /> Excel (CSV)
              </Button>
            </div>
          </div>
          <p className="text-sm text-gray-700" aria-live="polite">
            {loading ? 'Loading...' : `${total} ${total === 1 ? 'learner' : 'learners'} completed in ${data.year}.`}
            {!loading && search.trim() && shown.length === 0 && ' Nobody matches your search.'}
          </p>
          {shown.map((c) => <ClassList key={c.className} list={c} />)}
          <p className="text-sm text-gray-700">
            For full marks and report cards, use Access Classes to open the class, then choose {data.year} on its Marklist.
          </p>
        </>
      )}
    </div>
  )
}

function ClassList({ list }: { list: CompletedClass }) {
  return (
    <section aria-label={list.className} className="overflow-hidden rounded-lg border bg-white">
      <div className="p-4">
        <h3 className="text-lg font-semibold text-gray-900">{list.className} ({list.learners.length})</h3>
        {list.lastExam && <p className="text-sm text-gray-600">Last exam: {list.lastExam}</p>}
      </div>
      <div className="overflow-x-auto border-t">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-100 text-gray-700">
            <tr>
              {['No.', 'Name', 'Adm. no.', 'Gender', 'Parent phone', 'Last exam', 'National exam'].map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.learners.map((l, i) => (
              <tr key={l.id} className="border-t">
                <td className="px-3 py-2 text-gray-600">{i + 1}</td>
                <td className="min-w-40 px-3 py-2 font-medium text-gray-900">{l.name}</td>
                <td className="px-3 py-2">{l.admissionNumber || '-'}</td>
                <td className="px-3 py-2">{genderLabel(l.gender) || '-'}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {l.parentPhone ? <a href={`tel:${l.parentPhone.replace(/[^\d+]/g, '')}`} className="text-blue-700 underline">{l.parentPhone}</a> : '-'}
                </td>
                <td className="whitespace-nowrap px-3 py-2">{averageText(l)}</td>
                <td className="whitespace-nowrap px-3 py-2">{nationalText(l)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
