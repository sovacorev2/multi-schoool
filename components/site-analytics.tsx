'use client'

import { Analytics } from '@vercel/analytics/next'

/** Visitor counts for the site, except parent pages: their address is a private link. */
export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => (/\/p\//.test(new URL(event.url, location.origin).pathname) ? null : event)} />
}
