// Every word on the parent pages, in English and Kiswahili. School names,
// subjects and exam names stay as the school typed them. Pure.

export const LANGUAGES = ['en', 'sw'] as const
export type Language = (typeof LANGUAGES)[number]
export const LANGUAGE_COOKIE = 'parent_lang'

/** What the parent chose, else the phone's own language, else English. */
export function pickLanguage(chosen: string | undefined, acceptLanguage: string | null): Language {
  if (chosen === 'en' || chosen === 'sw') return chosen
  return /^\s*sw\b/i.test(acceptLanguage ?? '') ? 'sw' : 'en'
}

const en = {
  switchTo: 'Kiswahili',
  results: 'Exam results',
  // First visit
  askDigits: 'Enter the last 4 digits of the phone number that the school sent this link to.',
  oncePerPhone: 'You do this once on each phone.',
  see: 'See the results',
  checking: 'Checking...',
  needFour: 'Enter 4 numbers.',
  wrongDigits: (left: number) =>
    `Those are not the last 4 digits of the number the school has.${left <= 3 ? ` ${left} ${left === 1 ? 'try' : 'tries'} left.` : ''}`,
  tooMany: 'Too many wrong tries. Please ask the school for a new link.',
  again: 'Please try again.',
  closedShort: 'This link no longer works. Please ask the school for a new one.',
  notReady: 'This page is not ready yet. Please try again later.',
  noCheck: 'Could not check the number. Check your internet connection and try again.',
  // Nothing to show
  closed: { title: 'This link no longer works', body: 'Please ask the school to send you a new one.' },
  paused: { title: 'This page is closed for now', body: 'Please contact the school.' },
  blocked: { title: 'Too many wrong tries', body: 'To keep the results safe, this link has stopped working. Please ask the school to send you a new one.' },
  failed: { title: 'The results could not be loaded', body: 'Check your internet connection and try again.', button: 'Try again' },
  none: 'There are no results yet. They will appear here when the school releases them.',
  // One exam
  term: (term: string) => term,
  average: 'Average',
  level: 'Level',
  positionInClass: 'Position in class',
  positionIn: (grade: string) => `Position in ${grade}`,
  of: (a: number | string, b: number | string) => `${a} of ${b}`,
  subject: 'Subject',
  marks: 'Marks',
  change: 'Change',
  total: 'Total',
  up: (n: string) => `up ${n}`,
  down: (n: string) => `down ${n}`,
  same: 'no change',
  reportCard: 'Open the report card',
  // How the child is doing
  progress: 'How your child is doing',
  averageUp: (n: string, exam: string) => `The average has gone up by ${n} since ${exam}.`,
  averageDown: (n: string, exam: string) => `The average has gone down by ${n} since ${exam}.`,
  averageSame: (exam: string) => `The average is the same as in ${exam}.`,
  shared: (n: number) => (n === 1 ? 'Compared on the 1 subject sat in both exams.' : `Compared on the ${n} subjects sat in both exams.`),
  strongest: 'Strongest',
  support: 'Needs more support',
  improved: 'Most improved',
  dropped: 'Dropped most',
  allMeeting: 'Every subject is at Meeting Expectation or above.',
  fromTeacher: 'Message from the teacher',
  fromSchool: 'Message from the school',
  // Lists
  allExams: 'All exams',
  allExamsHint: 'The bar is the average. Tap an exam to see its marks.',
  assessmentNumber: 'Assessment number',
  totalPoints: 'Total points',
  overallLevel: 'Overall level',
  area: 'Learning area',
  points: 'Points',
  levelsMean: 'What the levels mean',
  levels: { EE: 'Exceeding Expectation', ME: 'Meeting Expectation', AE: 'Approaching Expectation', BE: 'Below Expectation' },
  questions: 'Questions about these results? Please contact the school',
  on: 'on',
  private: 'This page is private. Please keep the link to yourself.',
}

export type ParentText = typeof en

const sw: ParentText = {
  switchTo: 'English',
  results: 'Matokeo ya mitihani',
  askDigits: 'Weka tarakimu 4 za mwisho za nambari ya simu ambayo shule ilitumia kiungo hiki.',
  oncePerPhone: 'Utafanya hivi mara moja tu kwa kila simu.',
  see: 'Angalia matokeo',
  checking: 'Inakagua...',
  needFour: 'Weka tarakimu 4.',
  wrongDigits: (left) =>
    `Hizo si tarakimu 4 za mwisho za nambari iliyo shuleni.${left <= 3 ? ` Umebakisha ${left === 1 ? 'jaribio 1' : `majaribio ${left}`}.` : ''}`,
  tooMany: 'Umekosea mara nyingi. Tafadhali omba shule ikutumie kiungo kipya.',
  again: 'Tafadhali jaribu tena.',
  closedShort: 'Kiungo hiki hakifanyi kazi tena. Tafadhali omba shule ikutumie kipya.',
  notReady: 'Ukurasa huu bado hauko tayari. Tafadhali jaribu tena baadaye.',
  noCheck: 'Nambari haikuweza kukaguliwa. Angalia intaneti yako kisha ujaribu tena.',
  closed: { title: 'Kiungo hiki hakifanyi kazi tena', body: 'Tafadhali omba shule ikutumie kipya.' },
  paused: { title: 'Ukurasa huu umefungwa kwa sasa', body: 'Tafadhali wasiliana na shule.' },
  blocked: { title: 'Umekosea mara nyingi', body: 'Ili kulinda matokeo, kiungo hiki kimeacha kufanya kazi. Tafadhali omba shule ikutumie kipya.' },
  failed: { title: 'Matokeo hayakuweza kufunguka', body: 'Angalia intaneti yako kisha ujaribu tena.', button: 'Jaribu tena' },
  none: 'Bado hakuna matokeo. Yataonekana hapa shule itakapoyatoa.',
  term: (term) => term.replace(/^term\b/i, 'Muhula'),
  average: 'Wastani',
  level: 'Kiwango',
  positionInClass: 'Nafasi darasani',
  positionIn: (grade) => `Nafasi katika ${grade}`,
  of: (a, b) => `${a} kati ya ${b}`,
  subject: 'Somo',
  marks: 'Alama',
  change: 'Tofauti',
  total: 'Jumla',
  up: (n) => `imepanda ${n}`,
  down: (n) => `imeshuka ${n}`,
  same: 'haijabadilika',
  reportCard: 'Fungua ripoti ya mwanafunzi',
  progress: 'Maendeleo ya mtoto wako',
  averageUp: (n, exam) => `Wastani umepanda kwa ${n} tangu ${exam}.`,
  averageDown: (n, exam) => `Wastani umeshuka kwa ${n} tangu ${exam}.`,
  averageSame: (exam) => `Wastani ni sawa na wa ${exam}.`,
  shared: (n) => (n === 1 ? 'Ulinganisho ni wa somo 1 lililofanywa katika mitihani yote miwili.' : `Ulinganisho ni wa masomo ${n} yaliyofanywa katika mitihani yote miwili.`),
  strongest: 'Anafanya vizuri zaidi',
  support: 'Anahitaji msaada zaidi',
  improved: 'Ameimarika zaidi',
  dropped: 'Ameshuka zaidi',
  allMeeting: 'Masomo yote yamefikia matarajio au kuyazidi.',
  fromTeacher: 'Ujumbe kutoka kwa mwalimu',
  fromSchool: 'Ujumbe kutoka shuleni',
  allExams: 'Mitihani yote',
  allExamsHint: 'Mstari unaonyesha wastani. Gusa mtihani ili uone alama zake.',
  assessmentNumber: 'Nambari ya tathmini',
  totalPoints: 'Jumla ya pointi',
  overallLevel: 'Kiwango cha jumla',
  area: 'Eneo la kujifunza',
  points: 'Pointi',
  levelsMean: 'Maana ya viwango',
  levels: { EE: 'Kuzidi Matarajio', ME: 'Kufikia Matarajio', AE: 'Kukaribia Matarajio', BE: 'Chini ya Matarajio' },
  questions: 'Una swali kuhusu matokeo haya? Tafadhali wasiliana na shule',
  on: 'kwa nambari',
  private: 'Ukurasa huu ni wa siri. Tafadhali usimpe mtu mwingine kiungo hiki.',
}

export const PARENT_TEXT: Record<Language, ParentText> = { en, sw }
