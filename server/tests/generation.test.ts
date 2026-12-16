import test from 'node:test'
import assert from 'node:assert/strict'
import { AppError } from '../src/lib/errors.js'
import { validateGeneratedPlans } from '../src/providers/generation.js'
import type { Poi } from '../src/providers/types.js'

const candidates: Poi[] = [
  { id: 'poi-1', name: 'Real Temple', address: '1 Real Road', city: 'Quanzhou', longitude: 118.1, latitude: 24.9, categories: [], source: 'test' },
  { id: 'poi-2', name: 'Real Cafe', address: '2 Real Road', city: 'Quanzhou', longitude: 118.2, latitude: 25.0, categories: [], source: 'test' },
]

function validOutput() {
  return {
    plans: [{
      id: 'balanced', name: 'Balanced', description: 'Real candidates only',
      days: [{ dayIndex: 1, theme: 'Old town', activities: [
        { poiId: 'poi-1', startTime: '09:30', durationMinutes: 90 },
        { poiId: 'poi-2', startTime: '11:30', durationMinutes: 60 },
      ] }],
    }],
  }
}

test('valid generation is normalized using real POI snapshots', () => {
  const result = validateGeneratedPlans(validOutput(), candidates)
  assert.equal(result.plans.length, 1)
  const activities = result.plans[0]!.days[0]!.activities
  assert.equal(activities[0]!.title, 'Real Temple')
  assert.equal(activities[0]!.costAmount, null)
  assert.equal(activities[0]!.costStatus, 'unknown')
  assert.equal(activities[0]!.position, 0)
  assert.equal(activities[1]!.position, 1)
})

test('a model cannot select an unknown POI', () => {
  const raw = validOutput()
  raw.plans[0]!.days[0]!.activities[0]!.poiId = 'invented-poi'
  assert.throws(
    () => validateGeneratedPlans(raw, candidates),
    (error: unknown) => error instanceof AppError && error.code === 'GENERATION_UNKNOWN_POI',
  )
})

test('invalid time and malformed structures are rejected', () => {
  const raw = validOutput()
  raw.plans[0]!.days[0]!.activities[0]!.startTime = '25:99'
  assert.throws(
    () => validateGeneratedPlans(raw, candidates),
    (error: unknown) => error instanceof AppError && error.code === 'GENERATION_SCHEMA_INVALID',
  )
})

test('overlapping activities and schedules past midnight are rejected', () => {
  const overlapping = validOutput()
  overlapping.plans[0]!.days[0]!.activities[1]!.startTime = '10:30'
  assert.throws(
    () => validateGeneratedPlans(overlapping, candidates),
    (error: unknown) => error instanceof AppError && error.code === 'GENERATION_TIME_OVERLAP',
  )

  const pastMidnight = validOutput()
  pastMidnight.plans[0]!.days[0]!.activities = [{ poiId: 'poi-1', startTime: '23:00', durationMinutes: 90 }]
  assert.throws(
    () => validateGeneratedPlans(pastMidnight, candidates),
    (error: unknown) => error instanceof AppError && error.code === 'GENERATION_TIME_OVERLAP',
  )
})

test('duplicate POIs in one day are rejected', () => {
  const raw = validOutput()
  raw.plans[0]!.days[0]!.activities[1]!.poiId = 'poi-1'
  assert.throws(
    () => validateGeneratedPlans(raw, candidates),
    (error: unknown) => error instanceof AppError && error.code === 'GENERATION_DUPLICATE_POI',
  )
})
