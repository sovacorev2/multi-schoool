'use client'

// All / Girls / Boys, for any list of learners. It only changes what is shown:
// positions are worked out on the full list first, so they never change.

import { genderCode, type GenderChoice } from '@/lib/gender'

interface Props {
  learners: { gender?: string | null }[]
  value: GenderChoice
  onChange: (value: GenderChoice) => void
  /** Anything the reader should know about this page, shown while filtered. */
  note?: string
}

export function GenderFilter({ learners, value, onChange, note }: Props) {
  const count = (g: 'F' | 'M') => learners.filter((l) => genderCode(l.gender) === g).length
  const girls = count('F')
  const boys = count('M')
  const missing = learners.length - girls - boys
  const options: [GenderChoice, string, number][] = [['all', 'All', learners.length], ['F', 'Girls', girls], ['M', 'Boys', boys]]

  return (
    <div className="print:hidden">
      <div className="inline-flex rounded-lg border border-border" role="group" aria-label="Show learners by gender">
        {options.map(([choice, label, total]) => (
          <button
            key={choice}
            type="button"
            aria-pressed={value === choice}
            onClick={() => onChange(choice)}
            className={`px-3 py-2 text-sm font-medium first:rounded-l-lg last:rounded-r-lg ${value === choice ? 'bg-blue-600 text-white' : 'bg-card text-foreground hover:bg-muted'}`}
          >
            {label} ({total})
          </button>
        ))}
      </div>
      {missing > 0 && (
        <p className="mt-1 text-sm text-amber-800">
          {missing} {missing === 1 ? 'learner has' : 'learners have'} no gender saved{value === 'all' ? '' : ' and cannot be shown here'}. Add it on the Learners page.
        </p>
      )}
      {note && value !== 'all' && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
    </div>
  )
}
