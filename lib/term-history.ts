// The progress graph on a report card: one entry per exam a learner sat.

export interface HistoryMark {
  learner_id: string
  score: number | null
  sessions: {
    term: string
    exam_type_id: string | null
    exam_types: { name: string; display_order: number | null } | null
  } | null
}

export interface HistoryExam {
  term: string
  exam_type: string
  total: number
  count: number
  average: number
}

const termNumber = (term: string) => Number(/\d+/.exec(term)?.[0] ?? 0)

/** Exams per learner, oldest first: by term, then the school's own exam order. */
export function buildTermHistory(marks: HistoryMark[]): Record<string, HistoryExam[]> {
  const byLearner = new Map<string, Map<string, HistoryExam & { order: number }>>()
  for (const { learner_id, score, sessions: exam } of marks) {
    if (!exam?.term || !exam.exam_type_id || score === null) continue
    if (!byLearner.has(learner_id)) byLearner.set(learner_id, new Map())
    const exams = byLearner.get(learner_id)!
    const key = `${exam.term}|${exam.exam_type_id}`
    const entry = exams.get(key) ?? {
      term: exam.term, exam_type: exam.exam_types?.name || 'Unknown', total: 0, count: 0, average: 0,
      order: exam.exam_types?.display_order ?? Number.MAX_SAFE_INTEGER,
    }
    entry.total += Number(score) || 0
    entry.count += 1
    entry.average = entry.total / entry.count
    exams.set(key, entry)
  }

  const out: Record<string, HistoryExam[]> = {}
  for (const [learnerId, exams] of byLearner) {
    out[learnerId] = [...exams.values()]
      .sort((a, b) => termNumber(a.term) - termNumber(b.term) || a.order - b.order || a.exam_type.localeCompare(b.exam_type))
      .map(({ order: _order, ...exam }) => exam)
  }
  return out
}

/** Terms are saved as "Term 1", so headings must not add the word again. */
export const termLabel = (term: string | number | null | undefined): string => {
  const text = String(term ?? '').trim()
  return !text ? 'Term' : /^term/i.test(text) ? text : `Term ${text}`
}
