/**
 * Pathway Configuration for JSS (Grades 7-9)
 * Defines subject categories and point allocations for pathway analysis
 */

import { learningAreasForSubject } from './national-exams.ts'
import { OTHER } from './standard-subjects.ts'

export type PathwayName = 'STEM' | 'Social Sciences' | 'Arts & Sports'

export interface PathwayConfig {
  name: PathwayName
  subjects: {
    area: string // KJSEA learning-area code (lib/national-exams.ts)
    name: string
    points: number // Out of 8 points for each subject
  }[]
  maxPoints: number // Total points for this pathway
  color: {
    light: string
    main: string
    dark: string
  }
}

export interface PathwayScore {
  name: PathwayName
  score: number
  maxPoints: number
  percentage: number
  subjects: {
    name: string
    marks: number | null
    points: number
    achieved: number
  }[]
}

/**
 * Foundational subjects per pathway, as KNEC described them for KJSEA in its
 * statement of 10 December 2026. A subject can count for several pathways.
 * KNEC's own index (0 to 82) also uses national averages and weights it has
 * not published, so these scores are the school's ESTIMATE, not KNEC's.
 */
export const PATHWAYS: PathwayConfig[] = [
  {
    name: 'STEM',
    subjects: [
      { area: 'MAT', name: 'Mathematics', points: 8 },
      { area: 'ISC', name: 'Integrated Science', points: 8 },
      { area: 'AGN', name: 'Agriculture & Nutrition', points: 8 },
      { area: 'PTS', name: 'Pre-Technical Studies', points: 8 },
    ],
    maxPoints: 32,
    color: {
      light: '#dcfce7',
      main: '#22c55e',
      dark: '#16a34a',
    },
  },
  {
    name: 'Social Sciences',
    subjects: [
      { area: 'ENG', name: 'English', points: 8 },
      { area: 'KIS', name: 'Kiswahili', points: 8 },
      { area: 'SST', name: 'Social Studies', points: 8 },
      { area: 'PTS', name: 'Pre-Technical Studies', points: 8 },
      { area: 'REL', name: 'Religious Education', points: 8 },
    ],
    maxPoints: 40,
    color: {
      light: '#fef3c7',
      main: '#eab308',
      dark: '#ca8a04',
    },
  },
  {
    name: 'Arts & Sports',
    subjects: [
      { area: 'ENG', name: 'English', points: 8 },
      { area: 'KIS', name: 'Kiswahili', points: 8 },
      { area: 'CAS', name: 'Creative Arts & Sports', points: 8 },
      { area: 'ISC', name: 'Integrated Science', points: 8 },
    ],
    maxPoints: 32,
    color: {
      light: '#fed7aa',
      main: '#f97316',
      dark: '#ea580c',
    },
  },
]

// Standard subject (lib/standard-subjects.ts) to KJSEA learning areas, where
// the two codes differ. The rest are the same or are not in a pathway.
const AREAS: Record<string, string[]> = {
  SCI: ['ISC'], CA: ['CAS'], SST_REL: ['SST', 'REL'], SCI_AGN: ['ISC', 'AGN'], CA_SST_REL: ['CAS', 'SST', 'REL'],
}

/** The learning areas a subject counts for: what the school confirmed, else its name. */
export function pathwayAreas(subject: { name: string; standard_code?: string | null }): string[] {
  const code = subject.standard_code
  if (!code) return learningAreasForSubject('KJSEA', subject.name)
  return code === OTHER ? [] : AREAS[code] ?? [code]
}

/**
 * Calculate pathway scores for a learner. Subject names are matched with the
 * same rules as KJSEA entry (P/TECH, AGR/NU, SST/RE...). A subject with no
 * mark is left out of both the points and the maximum, so a missing paper
 * does not count as zero.
 * @param marks - Record of subject IDs to marks (out of 100)
 * @param subjects - Available subjects with their IDs and names
 */
export function calculatePathwayScores(
  marks: Record<string, number | null>,
  subjects: Array<{ id: string; name: string; standard_code?: string | null }>
): PathwayScore[] {
  const marksByArea = new Map<string, number[]>()
  for (const subject of subjects) {
    const mark = marks[subject.id]
    if (mark === null || mark === undefined) continue
    for (const area of pathwayAreas(subject)) {
      marksByArea.set(area, [...(marksByArea.get(area) ?? []), Number(mark)])
    }
  }

  return PATHWAYS.map(pathway => {
    const subjectScores = pathway.subjects.map(s => {
      const found = marksByArea.get(s.area)
      const mark = found ? found.reduce((sum, m) => sum + m, 0) / found.length : null
      return {
        name: s.name,
        marks: mark,
        points: s.points,
        achieved: mark !== null ? Math.round((mark / 100) * s.points) : 0,
      }
    })
    const entered = subjectScores.filter(s => s.marks !== null)
    const score = entered.reduce((sum, s) => sum + s.achieved, 0)
    const maxPoints = entered.reduce((sum, s) => sum + s.points, 0)
    return {
      name: pathway.name,
      score,
      maxPoints,
      percentage: maxPoints > 0 ? (score / maxPoints) * 100 : 0,
      subjects: subjectScores,
    }
  })
}

/**
 * The learner's strongest pathway, or null if there are no marks. Compared by
 * percentage because pathways have different numbers of subjects.
 */
export function getRecommendedPathway(scores: PathwayScore[]): PathwayName | null {
  const withMarks = scores.filter(s => s.maxPoints > 0)
  if (withMarks.length === 0) return null
  return withMarks.reduce((best, s) => (s.percentage > best.percentage ? s : best)).name
}

/**
 * Get pathway config by name
 */
export function getPathwayConfig(name: PathwayName): PathwayConfig | undefined {
  return PATHWAYS.find(p => p.name === name)
}
