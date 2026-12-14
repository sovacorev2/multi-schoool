'use client'

// Offers the child's page as an app on the parent's phone. Phones that make no
// offer of their own (iPhone, and some Redmi and Neon) get the steps instead.

import { useEffect, useState } from 'react'
import { Download, Smartphone } from 'lucide-react'
import { askToInstall, phoneKind, useInstallPrompt, useIsInstalled, type Phone } from '@/components/install-app'
import { PARENT_TEXT, type Language } from '@/lib/parent-text'
import { firstName, offerInstall } from '@/lib/parent-portal'

export function InstallResults({ token, learnerName, lang }: { token: string; learnerName: string; lang: Language }) {
  const t = PARENT_TEXT[lang].install
  const prompt = useInstallPrompt()
  const inApp = useIsInstalled()
  const [open, setOpen] = useState(false)
  const [steps, setSteps] = useState<Phone | null>(null)
  // Per link, because each child is an app of their own.
  const key = `results-app:${token}`

  useEffect(() => {
    setOpen(offerInstall(localStorage.getItem(key), Date.now()))
    const installed = () => {
      localStorage.setItem(key, 'installed')
      setOpen(false)
    }
    window.addEventListener('appinstalled', installed)
    return () => window.removeEventListener('appinstalled', installed)
  }, [key])

  if (inApp) return null

  const install = async () => {
    if (!prompt) {
      setSteps(phoneKind())
      setOpen(true)
      return
    }
    if (await askToInstall(prompt)) {
      localStorage.setItem(key, 'installed')
      setOpen(false)
    }
  }
  const later = () => {
    if (localStorage.getItem(key) !== 'installed') localStorage.setItem(key, String(Date.now()))
    setOpen(false)
    setSteps(null)
  }

  if (!open) {
    return (
      <button type="button" onClick={install} className="flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-teal-700 bg-white font-medium text-teal-800 hover:bg-teal-50">
        <Download className="h-5 w-5" aria-hidden="true" /> {t.button}
      </button>
    )
  }
  return (
    <>
      {/* So the end of the page can still be scrolled clear of the card. */}
      <div className="h-56" aria-hidden="true" />
      <section aria-labelledby="install-title" className="fixed inset-x-0 bottom-0 z-40 max-h-[85vh] overflow-y-auto rounded-t-2xl border-t bg-white p-4 shadow-[0_-4px_24px_rgba(0,0,0,0.18)]">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white"><Smartphone className="h-6 w-6" aria-hidden="true" /></span>
            <div className="min-w-0">
              <h2 id="install-title" className="break-words text-lg font-semibold leading-tight">{t.title(firstName(learnerName))}</h2>
              <p className="mt-1 text-sm text-gray-700">{steps ? t.already : t.body}</p>
            </div>
          </div>
          {steps && (
            <div aria-live="polite" className="mt-3 space-y-3">
              <ol className="list-decimal space-y-2 pl-6">{t.steps[steps].map((s) => <li key={s}>{s}</li>)}</ol>
              {steps === 'iphone' && <p className="text-sm text-gray-700">{t.iphoneDigits}</p>}
              {steps === 'android' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{t.redmi}</p>}
            </div>
          )}
          <div className="mt-4 flex gap-3">
            <button type="button" onClick={later} className="h-12 flex-1 rounded-lg border border-gray-400 font-medium hover:bg-gray-100">{steps ? t.close : t.later}</button>
            {!steps && (
              <button type="button" onClick={install} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-teal-700 font-medium text-white hover:bg-teal-800">
                <Download className="h-5 w-5" aria-hidden="true" /> {t.button}
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  )
}
