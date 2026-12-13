'use client'

// Parent phone numbers from a file: choose, check the preview, save. It only
// ever fills in phone numbers; it never adds a learner.

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { importParentPhones } from '@/app/actions/learners'
import { matchPhones, type PhoneLearner, type PhoneRow } from '@/lib/phone-import'

const PROBLEM = {
  'not-found': 'No learner with this name or number',
  'same-name': 'More than one learner has this name',
  repeated: 'This learner is already in the file',
}

interface Props {
  classId: string
  className: string
  learners: PhoneLearner[]
  open: boolean
  onClose: () => void
  onSaved: (phones: Record<string, string>) => void
}

export function PhoneImport({ classId, className, learners, open, onClose, onSaved }: Props) {
  const [rows, setRows] = useState<PhoneRow[] | null>(null)
  const [replace, setReplace] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  const byId = useMemo(() => new Map(learners.map((l) => [l.id, l])), [learners])

  const close = () => {
    setRows(null)
    setReplace(false)
    setError('')
    setDone('')
    onClose()
  }

  const choose = async (file: File | undefined) => {
    setRows(null)
    setError('')
    setDone('')
    if (!file) return
    if (file.size > 2_000_000 || !/\.(csv|txt)$/i.test(file.name)) return setError('Choose a CSV file. In Excel: File, Save As, CSV.')
    const result = matchPhones(await file.text(), learners)
    if (result.ok) setRows(result.rows)
    else setError(result.error)
  }

  const isNew = (r: PhoneRow) => {
    const current = r.learnerId ? byId.get(r.learnerId)?.parent_phone?.trim() : ''
    return !current || (replace && current !== r.phone)
  }
  const wrong = rows?.filter((r) => !r.phone) ?? []
  const unmatched = rows?.filter((r) => r.phone && !r.learnerId) ?? []
  const matched = rows?.filter((r) => r.phone && r.learnerId) ?? []
  const toSave = matched.filter(isNew)
  const used = new Set(rows?.map((r) => r.learnerId))

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const entries = toSave.map((r) => ({ learnerId: r.learnerId as string, phone: r.phone as string }))
      const result = await importParentPhones(classId, entries, replace)
      if (!result.success) return setError(result.error || 'Could not save the numbers')
      onSaved(Object.fromEntries(entries.filter((e) => result.saved.includes(e.learnerId)).map((e) => [e.learnerId, e.phone])))
      setRows(null)
      setDone(`${result.saved.length} phone ${result.saved.length === 1 ? 'number' : 'numbers'} saved.`)
    } catch {
      setError('Could not reach the server. Check your internet and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) close() }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import parent phone numbers</DialogTitle>
          <DialogDescription>
            For {className}. The file needs a Parent Phone column, and a Name or Assessment Number column. The file from &quot;Export Learners&quot; works: fill in the phones and choose it here. No learner is ever added.
          </DialogDescription>
        </DialogHeader>
        <input type="file" accept=".csv,.txt" aria-label="Phone numbers file" onChange={(e) => choose(e.target.files?.[0])} className="w-full rounded-lg border px-3 py-2 text-sm" />
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {done && <p role="status" className="text-sm text-green-700">{done}</p>}

        {rows && (
          <div className="space-y-4 text-sm">
            <p className="font-medium">{toSave.length} to save, {matched.length - toSave.length} already there, {unmatched.length} without a learner, {wrong.length} wrong {wrong.length === 1 ? 'number' : 'numbers'}</p>

            {matched.length > 0 && (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="mt-1" />
                Replace numbers that are already saved. Leave this off to fill in only the missing ones.
              </label>
            )}

            {unmatched.length > 0 && (
              <section className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
                <h3 className="font-medium">Choose the learner, or leave out</h3>
                <ul className="mt-2 space-y-2">
                  {unmatched.map((r) => (
                    <li key={r.row} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <span>Row {r.row}: {r.name || r.assessmentNumber}, {r.phone}<br /><span className="text-xs">{PROBLEM[r.problem ?? 'not-found']}</span></span>
                      <select
                        aria-label={`Learner for row ${r.row}`}
                        value=""
                        onChange={(e) => setRows((prev) => prev && prev.map((x) => (x.row === r.row ? { ...x, learnerId: e.target.value, problem: null } : x)))}
                        className="rounded border bg-white px-2 py-1"
                      >
                        <option value="">Leave out</option>
                        {learners.filter((l) => !used.has(l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {wrong.length > 0 && (
              <section className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
                <h3 className="font-medium">Not Kenyan mobile numbers. These are left out.</h3>
                <ul className="mt-1">{wrong.map((r) => <li key={r.row}>Row {r.row}: {r.name || r.assessmentNumber}, {r.typed}</li>)}</ul>
              </section>
            )}

            {toSave.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-lg border">
                <table className="w-full">
                  <thead className="bg-muted text-left"><tr><th className="p-2">Learner</th><th className="p-2">In the file</th><th className="p-2">Now</th><th className="p-2">New number</th></tr></thead>
                  <tbody>
                    {toSave.map((r) => (
                      <tr key={r.row} className="border-t">
                        <td className="p-2">{byId.get(r.learnerId as string)?.name}</td>
                        <td className="p-2 text-muted-foreground">{r.name || r.assessmentNumber}</td>
                        <td className="p-2">{byId.get(r.learnerId as string)?.parent_phone || '-'}</td>
                        <td className="p-2 font-medium">{r.phone}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close} disabled={busy}>{done ? 'Close' : 'Cancel'}</Button>
          {rows && <Button onClick={save} disabled={busy || toSave.length === 0}>{busy ? 'Saving...' : `Save ${toSave.length} ${toSave.length === 1 ? 'number' : 'numbers'}`}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
