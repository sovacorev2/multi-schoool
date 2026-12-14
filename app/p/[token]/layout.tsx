import type { Metadata, Viewport } from 'next'
import { PARENT_APP_NAME } from '@/lib/parent-portal'

// Shown in link previews and browser tabs, so it must not name the child or the school.
export const metadata: Metadata = {
  title: 'Exam results',
  description: 'A private page for parents.',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
  // The name an iPhone suggests for the icon.
  appleWebApp: { capable: true, title: PARENT_APP_NAME },
}

// Parents may zoom in, unlike the marks pages.
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 5, userScalable: true }

export default function ParentLayout({ children }: { children: React.ReactNode }) {
  return children
}
