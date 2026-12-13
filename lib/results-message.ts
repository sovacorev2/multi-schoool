// The results message a parent gets on WhatsApp or SMS. One place for the
// wording, whether it is sent to one parent or to the whole class.

import { getLevelByTotal, getSubjectLevelPoints } from './grading-utils.ts'

export interface ResultsMessage {
  schoolName: string | undefined
  className: string | undefined
  examName: string | undefined
  term: string | undefined
  year: number | undefined
  learnerName: string
  subjects: { id: string; name: string }[]
  marks: Record<string, number | null>
  total: number
  average: number
  subjectsWithMarks: number
  rank: number
  classSize: number
  overall: { rank: number; total: number; gradeName: string } | null
  /** the child's private page; null when the exam is not released to parents */
  link: string | null
}

function subjectLines(m: ResultsMessage, line: (name: string, score: number, level: string) => string): string[] {
  return m.subjects.flatMap((s) => {
    const score = m.marks[s.id]
    if (score === null || score === undefined) return []
    return [line(s.name, score, getSubjectLevelPoints(score, m.className, m.schoolName)?.level || '-')]
  })
}

const overallLevel = (m: ResultsMessage) => getLevelByTotal(m.total, m.subjectsWithMarks, m.className, m.schoolName)?.level || '-'

export function whatsappResultsMessage(m: ResultsMessage): string {
  return (
    `*${m.schoolName?.toUpperCase() || 'SCHOOL'}*\n` +
    `-------------------\n` +
    `*EXAM RESULTS NOTIFICATION*\n\n` +
    `Dear Parent/Guardian,\n\n` +
    `We are pleased to share the ${m.examName || 'Exam'} results for:\n\n` +
    `*Student:* ${m.learnerName}\n` +
    `*Class:* ${m.className || ''}\n` +
    `*Term:* ${m.term}, ${m.year}\n\n` +
    `*SUBJECT PERFORMANCE*\n` +
    `-------------------\n` +
    `${subjectLines(m, (name, score, level) => `• ${name}: *${score}%* (${level})`).join('\n')}\n\n` +
    `*OVERALL SUMMARY*\n` +
    `-------------------\n` +
    `• Total Marks: *${m.total}*\n` +
    `• Mean Score: *${m.average.toFixed(1)}%*\n` +
    `• Performance Level: *${overallLevel(m)}*\n` +
    `• Class Position: *${m.rank} of ${m.classSize}*\n` +
    (m.overall ? `• Overall Position (${m.overall.gradeName}): *${m.overall.rank} of ${m.overall.total}*\n` : '') +
    `\n` +
    (m.link ? whatsappLinkLines(m.link) : '') +
    `Thank you for your continued support in your child's education.\n\n` +
    `_${m.schoolName || 'School'}_\n` +
    `_Powered by Shuletech_`
  )
}

/** Also used by the KJSEA and KPSEA message. */
export function whatsappLinkLines(link: string): string {
  return `*See all results online:*\n${link}\nTo open it, enter the last 4 digits of this phone number.\n\n`
}

export function smsResultsMessage(m: ResultsMessage): string {
  return (
    `${m.schoolName?.toUpperCase() || 'SCHOOL'} - EXAM RESULTS\n` +
    `Student: ${m.learnerName}\n` +
    `Class: ${m.className || ''} | ${m.examName || 'Exam'} ${m.term} ${m.year}\n` +
    `${subjectLines(m, (name, score, level) => `${name}: ${score}% (${level})`).join(', ')}\n` +
    `Total: ${m.total} | Mean: ${m.average.toFixed(1)}% | Level: ${overallLevel(m)} | Pos: ${m.rank}/${m.classSize}` +
    `${m.overall ? ` | Overall: ${m.overall.rank}/${m.overall.total}` : ''}\n` +
    (m.link ? `All results: ${m.link}\n` : '') +
    `Powered by Shuletech`
  )
}
