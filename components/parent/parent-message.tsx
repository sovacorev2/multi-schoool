import type { LinkProblem } from '@/lib/parent-portal'

const TEXT: Record<LinkProblem | 'blocked', { title: string; body: string }> = {
  closed: { title: 'This link no longer works', body: 'Please ask the school to send you a new one.' },
  paused: { title: 'This page is closed for now', body: 'Please contact the school.' },
  blocked: { title: 'Too many wrong tries', body: 'To keep the results safe, this link has stopped working. Please ask the school to send you a new one.' },
}

/** Why nothing can be shown. Never says whose page it is. */
export function ParentMessage({ problem }: { problem: LinkProblem | 'blocked' }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold text-gray-900">{TEXT[problem].title}</h1>
      <p className="text-gray-700">{TEXT[problem].body}</p>
    </main>
  )
}
