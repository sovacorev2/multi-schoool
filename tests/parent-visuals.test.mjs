import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countLevels, headerColors, initials, levelColors, levelGroup, percentOf, shortExamName, shortTerm, trendPoints } from '../lib/parent-visuals.ts'

test('levels are grouped by their CBC name, and empty ones left out', () => {
  assert.deepEqual(['EE1', 'me2', 'AE', 'BE2', '-', 'A'].map(levelGroup), ['EE', 'ME', 'AE', 'BE', null, null])
  assert.deepEqual(countLevels(['ME1', 'EE2', 'ME2', '-']), [{ group: 'EE', count: 1 }, { group: 'ME', count: 2 }])
  assert.deepEqual(countLevels([]), [])
  assert.ok(levelColors('-').mark)
})

test('a bar never runs out of its track', () => {
  assert.deepEqual([percentOf(50, 100), percentOf(3, 4), percentOf(120, 100), percentOf(-5, 100), percentOf(5, 0)], [50, 75, 100, 0, 0])
})

test('header text can be read on any school colour', () => {
  assert.equal(headerColors('#0b63ce').text, '#ffffff')
  assert.equal(headerColors('#FFD700').text, '#111827')
  assert.deepEqual(headerColors('#fff'), { background: '#ffffff', text: '#111827' })
  for (const bad of [null, '', 'blue', '#12', 'url(x)', '#0b63ce;background:url(x)']) {
    assert.deepEqual(headerColors(bad), { background: '#0f766e', text: '#ffffff' })
  }
})

test('initials come from the first and last name', () => {
  assert.deepEqual(['Ann', 'ann wanjiku otieno', '  '].map(initials), ['A', 'AO', ''])
})

test('exam names under the points stay short', () => {
  assert.deepEqual(['OPENER EXAM', 'End Term Examination', 'EXAM', 'Mathematics Contest'].map(shortExamName), ['OPENER', 'End Term', 'EXAM', 'Mathemati.'])
  assert.deepEqual(['Term 2', 'Muhula 3', 'Holiday'].map(shortTerm), ['T2', 'M3', 'Holiday'])
})

test('the progress line: high marks are high on the page, spread from edge to edge', () => {
  const plot = { left: 0, right: 100, top: 0, bottom: 50 }
  assert.deepEqual(trendPoints([0, 50, 100], plot), [{ x: 0, y: 50 }, { x: 50, y: 25 }, { x: 100, y: 0 }])
  assert.deepEqual(trendPoints([130], plot), [{ x: 0, y: 0 }])
})
