import type { Metadata, Viewport } from 'next'

// Shown in link previews and browser tabs, so it must not name the child or the school.
export const metadata: Metadata = {
  title: 'Exam results',
  description: 'A private page for parents.',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
  appleWebApp: { capable: true, title: 'Exam results' },
}

// Parents may zoom in, unlike the marks pages.
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 5, userScalable: true }

export default function ParentLayout({ children }: { children: React.ReactNode }) {
  return children
}
