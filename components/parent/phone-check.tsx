'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { openParentPage, type OpenProblem } from '@/app/actions/parent-access'
import { PARENT_TEXT, type Language, type ParentText } from '@/lib/parent-text'
import { LanguageButton } from '@/components/parent/language-button'

function problemText(t: ParentText, p: OpenProblem): string {
  if (p.reason === 'wrongDigits') return t.wrongDigits(p.left)
  return p.reason === 'closed' ? t.closedShort : t[p.reason]
}

/** First time on a phone: the last 4 digits of the number the school has. */
export function PhoneCheck({ token, lang }: { token: string; lang: Language }) {
  const t = PARENT_TEXT[lang]
  const router = useRouter()
  const [digits, setDigits] = useState('')
  const [error, setError] = useState<OpenProblem | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await openParentPage(token, digits)
      if (res.ok) {
        router.refresh() // the results replace this form
        return
      }
      setError(res)
      setDigits('')
    } catch {
      setError({ reason: 'noCheck' })
    }
    setBusy(false)
  }

  return (
    <main lang={lang} className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-gray-900">{t.results}</h1>
          <LanguageButton lang={lang} />
        </div>
        <label htmlFor="digits" className="block text-gray-700">
          {t.askDigits}
        </label>
        <input
          id="digits"
          value={digits}
          onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 4))}
          inputMode="numeric"
          autoComplete="off"
          placeholder="0000"
          aria-invalid={!!error}
          aria-describedby="digits-note"
          className="h-14 w-full rounded-lg border border-gray-400 bg-white px-4 text-center text-2xl tracking-[0.5em] tabular-nums text-gray-900 placeholder:text-gray-300 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700"
        />
        <p id="digits-note" role={error ? 'alert' : undefined} className={`min-h-6 text-sm ${error ? 'text-red-700' : 'text-gray-600'}`}>
          {error ? problemText(t, error) : t.oncePerPhone}
        </p>
        <button type="submit" disabled={busy || digits.length !== 4} className="h-12 w-full rounded-lg bg-teal-700 font-medium text-white hover:bg-teal-800 disabled:opacity-50">
          {busy ? t.checking : t.see}
        </button>
      </form>
    </main>
  )
}
