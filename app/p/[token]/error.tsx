'use client'

export default function ParentError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold text-gray-900">The results could not be loaded</h1>
      <p className="text-gray-700">Check your internet connection and try again.</p>
      <button type="button" onClick={() => reset()} className="mx-auto h-12 rounded-lg bg-teal-700 px-6 font-medium text-white hover:bg-teal-800">Try again</button>
    </main>
  )
}
