'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { getExamNotes, saveExamNote, type ExamNotes } from '@/app/actions/parent-notes'
import { NOTE_MAX_LENGTH } from '@/lib/parent-portal'
import { Button } from '@/components/ui/button'

/** The message parents see with one exam: for the whole class, or about one child. */
export function ParentNotes({ sessionId }: { sessionId: string }) {
  const [notes, setNotes] = useState<ExamNotes | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await getExamNotes(sessionId)
      if (res.ok) setNotes(res.notes)
      else setError(res.error)
    } catch (err) {
      console.error('[parent-notes]', err)
      setError('Could not load the messages. Check your connection and try again.')
    }
  }, [sessionId])
  useEffect(() => { load() }, [load])

  if (!notes) {
    return error
      ? <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>
      : <p className="flex items-center gap-2 p-4 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading the messages...</p>
  }
  const written = notes.learners.filter((l) => l.note).length
  const setNote = (learnerId: string, note: string) =>
    setNotes((prev) => prev && { ...prev, learners: prev.learners.map((l) => (l.id === learnerId ? { ...l, note } : l)) })

  return (
    <div className="space-y-5">
      <NoteBox
        label="To all parents of this class" saved={notes.classNote}
        placeholder="Example: School opens on 5 January. Please help your child to read every evening."
        onSave={(text) => saveExamNote(sessionId, null, text)}
        onSaved={(text) => setNotes((prev) => prev && { ...prev, classNote: text })}
      />
      <div>
        <p className="text-sm font-medium text-gray-900">About one child{written > 0 ? ` (${written} written)` : ''}</p>
        <p className="text-sm text-gray-600">Only that child&apos;s parent sees it.</p>
        <ul className="mt-2 divide-y rounded-lg border">
          {notes.learners.length === 0 && <li className="p-3 text-sm text-gray-600">No learner has marks in this exam yet.</li>}
          {notes.learners.map((l) => (
            <li key={l.id} className="p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words font-medium text-gray-900">{l.name}</p>
                  {l.note && editing !== l.id && <p className="whitespace-pre-line break-words text-sm text-gray-700">{l.note}</p>}
                </div>
                {editing !== l.id && (
                  <Button size="sm" variant="outline" className="shrink-0" onClick={() => setEditing(l.id)} aria-label={`${l.note ? 'Change' : 'Write'} the message about ${l.name}`}>
                    {l.note ? 'Change' : 'Write'}
                  </Button>
                )}
              </div>
              {editing === l.id && (
                <NoteBox
                  label={`About ${l.name}`} saved={l.note} autoFocus
                  onSave={(text) => saveExamNote(sessionId, l.id, text)}
                  onSaved={(text) => { setNote(l.id, text); setEditing((open) => (open === l.id ? null : open)) }}
                  onCancel={() => setEditing(null)}
                />
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function NoteBox({ label, saved, placeholder, autoFocus, onSave, onSaved, onCancel }: {
  label: string
  saved: string
  placeholder?: string
  autoFocus?: boolean
  onSave: (text: string) => Promise<{ success: boolean; error?: string }>
  onSaved: (text: string) => void
  onCancel?: () => void
}) {
  const [text, setText] = useState(saved)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const res = await onSave(text)
      if (res.success) {
        setStatus({ ok: true, text: text.trim() ? 'Saved.' : 'Removed.' })
        onSaved(text.trim())
      } else setStatus({ ok: false, text: res.error || 'The message was not saved.' })
    } catch (err) {
      console.error('[parent-notes]', err)
      setStatus({ ok: false, text: 'The message was not saved. Check your connection and try again.' })
    }
    setBusy(false)
  }

  return (
    <div className="mt-2 space-y-2">
      <label className="block text-sm font-medium text-gray-900">
        {label}
        <textarea
          value={text} rows={3} maxLength={NOTE_MAX_LENGTH} placeholder={placeholder} autoFocus={autoFocus} disabled={busy}
          onChange={(e) => { setText(e.target.value); setStatus(null) }}
          className="mt-1 block w-full rounded-md border border-gray-400 bg-white p-2 text-base font-normal text-gray-900 placeholder:text-gray-500 focus:border-teal-700 focus:outline-none focus:ring-1 focus:ring-teal-700"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button size="sm" disabled={busy || text.trim() === saved} onClick={save}>{busy ? 'Saving...' : 'Save message'}</Button>
        {onCancel && <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>}
        <span className="text-gray-600">{text.length} of {NOTE_MAX_LENGTH}</span>
        {status && <span role={status.ok ? 'status' : 'alert'} className={status.ok ? 'text-emerald-800' : 'text-red-700'}>{status.text}</span>}
      </div>
    </div>
  )
}
