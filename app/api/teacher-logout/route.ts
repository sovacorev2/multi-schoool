import { cookies } from 'next/headers'
import { stampLoginChange } from '@/lib/auth-cookies'

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies()
    cookieStore.delete('teacher_session')
    cookieStore.delete('teacher_auth')
    cookieStore.delete('teacher_pin_auth')
    stampLoginChange(cookieStore)

    return Response.json({ success: true })
  } catch (error) {
    console.error('[v0] Logout error:', error)
    return Response.json(
      { error: 'Logout failed' },
      { status: 500 }
    )
  }
}
