import { put } from '@vercel/blob'
import { type NextRequest, NextResponse } from 'next/server'
import { clientIp, consumeQuota } from '@/lib/server/rate-limit'

// Public by design: used by /setup-school while a new school is being
// created, before any login exists. Hardened: strict school code format,
// image types only (no SVG, which can carry scripts), 2MB cap, a random
// file name so one school can never overwrite another's logo, and a
// per-IP quota so it cannot be used as free file hosting.
const VALID_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
}
const MAX_BYTES = 2 * 1024 * 1024

export async function POST(request: NextRequest) {
  try {
    if (!(await consumeQuota(`upload-logo:${await clientIp()}`, 10))) {
      return NextResponse.json({ error: 'Too many uploads. Please wait a few minutes.' }, { status: 429 })
    }

    const formData = await request.formData()
    const file = formData.get('file')
    const schoolCode = String(formData.get('schoolCode') ?? '').trim().toLowerCase()

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(schoolCode)) {
      return NextResponse.json({ error: 'A valid school code is required' }, { status: 400 })
    }
    const extension = VALID_TYPES[file.type]
    if (!extension) {
      return NextResponse.json({ error: 'Invalid file type. Please upload a JPG, PNG, GIF, or WebP image.' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'File too large. Maximum size is 2MB.' }, { status: 400 })
    }

    const blob = await put(`schools/${schoolCode}/logo.${extension}`, file, {
      access: 'public',
      addRandomSuffix: true,
      contentType: file.type,
    })

    return NextResponse.json({ url: blob.url })
  } catch (error) {
    console.error('Logo upload error:', error)
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  }
}
