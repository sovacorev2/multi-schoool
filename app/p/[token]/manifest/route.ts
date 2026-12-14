import { NextResponse } from 'next/server'
import { APP_ICONS } from '@/lib/app-icons'
import { linkPath, PARENT_APP_NAME } from '@/lib/parent-portal'
import { headerColors } from '@/lib/parent-visuals'
import { findLink, phoneIsKnown } from '@/lib/server/parent-links'

export const dynamic = 'force-dynamic'

/**
 * Installs one child's page as an app that opens on their results. Only for a
 * phone that has entered the 4 digits, like the page itself.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  try {
    const found = (await phoneIsKnown(token)) ? await findLink(token) : null
    if (!found?.ok) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({
      name: PARENT_APP_NAME,
      short_name: PARENT_APP_NAME,
      id: linkPath(token),
      start_url: linkPath(token),
      scope: linkPath(token),
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: headerColors(found.link.school.color).background,
      icons: APP_ICONS,
    }, { headers: { 'Content-Type': 'application/manifest+json' } })
  } catch (err) {
    console.error('[parent-manifest]', err)
    return NextResponse.json({ error: 'Not available' }, { status: 500 })
  }
}
