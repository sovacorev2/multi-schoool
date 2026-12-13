/**
 * Open a file in a new tab. Browsers block opening data: URLs directly (older
 * resources are stored that way), so those are turned into a temporary
 * address first.
 */
export function openFileUrl(url: string): void {
  if (!url.startsWith('data:')) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }
  const comma = url.indexOf(',')
  const type = /^data:([^;,]+)/.exec(url)?.[1] || 'application/octet-stream'
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0))
  const objectUrl = URL.createObjectURL(new Blob([bytes], { type }))
  window.open(objectUrl, '_blank', 'noopener,noreferrer')
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
}
