'use client'

// Adding subjects to a class: tick them on the standard list for its level and,
// if wanted, change how each one reads. Only the school admin can also type a
// subject that is not on the list.

import { useState } from 'react'
import { Loader2, Plus } from 'lucide-react'
import { addOtherSubject, addStandardSubjects } from '@/app/actions/subjects'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { standardSubjects, subjectLevel, suggestCode, type StandardSubject, type SubjectRow } from '@/lib/standard-subjects'

interface Props {
  classId: string
  className: string
  subjects: { name: string; standard_code?: string | null }[]
  isAdmin: boolean
  onAdded: (added: SubjectRow[]) => void
}

export function SubjectPicker({ classId, className, subjects, isAdmin, onAdded }: Props) {
  // The name typed for each ticked subject, by code
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [other, setOther] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const list = standardSubjects(subjectLevel(className))
  const here = new Map(subjects.map((s) => [s.standard_code ?? suggestCode(s.name), s.name]))
  const count = Object.keys(picked).length

  const save = async (run: () => ReturnType<typeof addStandardSubjects>, done: () => void) => {
    setIsSaving(true)
    setError(null)
    try {
      const res = await run()
      if (res.success) {
        onAdded(res.subjects ?? [])
        done()
      } else setError(res.error || 'Nothing was added. Please try again.')
    } catch (err) {
      console.error('[subject-picker]', err)
      setError('Nothing was added. Check your connection and try again.')
    }
    setIsSaving(false)
  }

  const toggle = (s: StandardSubject, on: boolean) => setPicked((before) => {
    const { [s.code]: _, ...rest } = before
    return on ? { ...rest, [s.code]: s.label.toUpperCase() } : rest
  })

  const option = (s: StandardSubject) => {
    const already = here.get(s.code)
    const on = s.code in picked
    return (
      <div key={s.code} className={`rounded-lg border p-3 ${on ? 'border-blue-600 bg-blue-50' : 'border-border'} ${already ? 'opacity-60' : ''}`}>
        <label className={`flex items-start gap-3 ${already ? '' : 'cursor-pointer'}`}>
          <Checkbox checked={on} disabled={!!already || isSaving} onCheckedChange={(v) => toggle(s, v === true)} className="mt-0.5" />
          <span className="text-sm font-medium text-gray-900">
            {s.label}
            {already && <span className="block text-xs font-normal text-gray-600">In this class as {already}</span>}
          </span>
        </label>
        {on && (
          <Input
            className="mt-2 bg-white"
            aria-label={`Name on your marklist for ${s.label}`}
            value={picked[s.code]}
            maxLength={80}
            onChange={(e) => setPicked({ ...picked, [s.code]: e.target.value })}
          />
        )}
      </div>
    )
  }

  return (
    <div className="bg-card rounded-lg shadow-sm border border-border p-4 sm:p-8 space-y-5">
      <div>
        <h2 className="text-xl font-bold text-gray-900">Add Subjects</h2>
        <p className="text-sm text-gray-600 mt-1">Tick the subjects this class does. You can change how each one reads on your marklist and reports, or leave it as it is.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{list.filter((s) => !s.joint).map(option)}</div>
      <div>
        <h3 className="text-sm font-semibold text-gray-700 mb-2">One paper for two or more subjects</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{list.filter((s) => s.joint).map(option)}</div>
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <Button
        type="button"
        disabled={count === 0 || isSaving}
        onClick={() => save(
          () => addStandardSubjects(classId, list.filter((s) => s.code in picked).map((s) => ({ code: s.code, name: picked[s.code] }))),
          () => setPicked({}),
        )}
      >
        {isSaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Plus className="w-4 h-4 mr-2" />}
        {count > 1 ? `Add ${count} subjects` : 'Add subject'}
      </Button>

      {isAdmin ? (
        <form
          className="border-t pt-5 space-y-2"
          onSubmit={(e) => { e.preventDefault(); if (other.trim()) save(() => addOtherSubject(classId, other), () => setOther('')) }}
        >
          <label htmlFor="other-subject" className="block text-sm font-medium text-gray-700">A subject that is not on the list</label>
          <div className="flex flex-col sm:flex-row gap-2 max-w-xl">
            <Input id="other-subject" value={other} maxLength={80} onChange={(e) => setOther(e.target.value)} placeholder="For example French or Library" />
            <Button type="submit" variant="outline" disabled={!other.trim() || isSaving}>Add it</Button>
          </div>
        </form>
      ) : (
        <p className="border-t pt-4 text-sm text-gray-600">Is a subject missing from this list? Ask the school admin to add it.</p>
      )}
    </div>
  )
}
