'use client'

// Installing the site as an app. Phones differ: some offer to install, some
// (often Redmi and Neon) never do. So besides the automatic banner there is
// always a button, which shows the steps when the phone gives no offer.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { Download, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useSchool } from '@/lib/school-context'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
declare global {
  interface Window { __installPrompt?: InstallPrompt | null }
}

const subscribe = (changed: () => void) => {
  window.addEventListener('installprompt', changed)
  return () => window.removeEventListener('installprompt', changed)
}
export const useInstallPrompt = () => useSyncExternalStore(subscribe, () => window.__installPrompt ?? null, () => null)

/** True only when the page is open inside the installed app. */
export const useIsInstalled = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
    () => true, // hidden until the browser has answered
  )

export async function askToInstall(prompt: InstallPrompt): Promise<boolean> {
  // An offer can be used once only.
  window.__installPrompt = null
  window.dispatchEvent(new Event('installprompt'))
  await prompt.prompt()
  return (await prompt.userChoice).outcome === 'accepted'
}

const DISMISSED = 'install-banner-dismissed'

/** Mounted once, in the root layout: picks the right app (the school's, or its
 * admin portal), and offers it at the bottom of the screen until dismissed. */
export function InstallApp() {
  const path = usePathname()
  const codeInLink = useSearchParams().get('school')
  const { currentSchool } = useSchool()
  const prompt = useInstallPrompt()
  const installed = useIsInstalled()
  const [dismissed, setDismissed] = useState(true)

  const admin = path.startsWith('/admin-portal')
  // Parent pages are apps of their own: components/parent/install-results.tsx.
  const parent = path.startsWith('/p/')
  // ShuleTech's own pages are not a school's app.
  const school = currentSchool && (!codeInLink || codeInLink === currentSchool.code) ? currentSchool : null

  useEffect(() => {
    if (parent) return
    setDismissed(localStorage.getItem(DISMISSED) === 'true')
    navigator.serviceWorker?.register('/sw.js').catch((e) => console.error('[install] service worker:', e))
  }, [parent])

  useEffect(() => {
    if (parent) return
    const href = !school
      ? '/manifest.json'
      : admin
        ? `/api/admin-manifest?${new URLSearchParams({ schoolId: school.id, schoolName: school.name })}`
        : `/api/manifest?${new URLSearchParams({ schoolId: school.id })}`
    let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'manifest'
      link.href = href
      document.head.appendChild(link)
    } else if (link.getAttribute('href') !== href) link.href = href
  }, [admin, parent, school])

  // On the marks page it would cover the learners being typed in.
  if (parent || installed || dismissed || !prompt || path.startsWith('/dashboard/marks')) return null
  const close = () => {
    localStorage.setItem(DISMISSED, 'true')
    setDismissed(true)
  }
  return (
    <div className="fixed bottom-4 left-4 right-4 z-50 rounded-lg border border-gray-200 bg-white p-4 shadow-lg print:hidden md:left-auto md:w-96">
      <button type="button" onClick={close} aria-label="Close" className="absolute right-2 top-2 p-1 text-gray-400 hover:text-gray-600">
        <X className="h-4 w-4" />
      </button>
      <div className="flex items-start gap-3">
        <Download className="mt-1 h-6 w-6 shrink-0 text-teal-600" aria-hidden="true" />
        <div className="pr-4">
          <h3 className="font-semibold text-gray-900">Install {admin ? 'the Admin Portal' : school?.name || 'ShuleTech'}</h3>
          <p className="mt-1 text-sm text-gray-600">Open it from your home screen, like any other app.</p>
          <Button size="sm" className="mt-3 bg-teal-600 hover:bg-teal-700" onClick={async () => { if (await askToInstall(prompt)) close() }}>Install app</Button>
        </div>
      </div>
    </div>
  )
}

export type Phone = 'iphone' | 'in-app' | 'android' | 'computer'

export function phoneKind(): Phone {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua)) return 'iphone'
  // Opened inside Facebook, Instagram and similar: nothing can be installed from there.
  if (/FBAN|FBAV|Instagram|; wv\)/.test(ua)) return 'in-app'
  return /Android/.test(ua) ? 'android' : 'computer'
}

const STEPS: Record<Phone, string[]> = {
  iphone: ['Open this page in Safari.', 'Tap the Share button (a square with an arrow).', 'Tap "Add to Home Screen", then "Add".'],
  'in-app': ['This page is open inside another app.', 'Tap the three dots at the top and choose "Open in Chrome".', 'Then tap "Install app" again.'],
  android: ['Open this page in Chrome.', 'Tap the three dots at the top right of Chrome.', 'Tap "Add to Home screen" or "Install app", then "Install".'],
  computer: ['Open this page in Chrome or Edge.', 'Click the three dots at the top right.', 'Choose "Install" (in Chrome it is under "Cast, save and share").'],
}

/** Always there unless the app is already open. */
export function InstallAppButton({ className }: { className?: string }) {
  const prompt = useInstallPrompt()
  const installed = useIsInstalled()
  const [steps, setSteps] = useState<Phone | null>(null)
  if (installed) return null
  return (
    <>
      <button type="button" className={className} onClick={() => { if (prompt) askToInstall(prompt); else setSteps(phoneKind()) }}>
        <Download className="h-5 w-5 shrink-0" aria-hidden="true" /> Install app
      </button>
      <Dialog open={steps !== null} onOpenChange={(open) => { if (!open) setSteps(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Put this on your home screen</DialogTitle>
            <DialogDescription>Already installed it? Look for the icon on your home screen or in your list of apps.</DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            {steps && STEPS[steps].map((s) => <li key={s}>{s}</li>)}
          </ol>
          {steps === 'android' && (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              <p className="font-medium">Redmi, Xiaomi or Poco: if no icon appears</p>
              <p className="mt-1">Open the phone&apos;s Settings, then Apps, then Manage apps, then Chrome, then Other permissions. Allow &quot;Home screen shortcuts&quot; and try again.</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
