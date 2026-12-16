import test from 'node:test'
import assert from 'node:assert/strict'
import { assertTripVerificationComplete } from '../src/lib/verification.js'
import { AppError } from '../src/lib/errors.js'

function days() {
  return [{
    id: 'day-1', theme: '', activities: [
      { id: 'a1', poiId: 'p1' as string | null, title: 'One', kind: 'other', time: '10:00', durationMinutes: 60, costAmount: null, locationText: '', position: 0, verificationStatus: 'verified', travelFromPrevious: { distanceMeters: 0, durationSeconds: 0, source: 'system', status: 'not_applicable' } },
      { id: 'a2', poiId: 'p2' as string | null, title: 'Two', kind: 'other', time: '11:30', durationMinutes: 60, costAmount: null, locationText: '', position: 1, verificationStatus: 'unverified', travelFromPrevious: { distanceMeters: 0, durationSeconds: 0, source: 'test', status: 'unverified' } },
    ],
  }]
}

test('trip confirmation reports missing manual and route verification counts', () => {
  assert.throws(
    () => assertTripVerificationComplete(days()),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.code, 'TRIP_VERIFICATION_INCOMPLETE')
      assert.deepEqual(error.details, { missingActivityVerifications: 1, missingRouteVerifications: 1, missingCount: 2 })
      return true
    },
  )
})

test('fully verified real POI routes pass and custom nodes do not require routes', () => {
  const complete = days()
  complete[0]!.activities[1]!.verificationStatus = 'verified'
  complete[0]!.activities[1]!.travelFromPrevious = { distanceMeters: 500, durationSeconds: 600, source: 'amap', status: 'verified' }
  assert.equal(assertTripVerificationComplete(complete), undefined)
  const custom = days()
  for (const activity of custom[0]!.activities) {
    activity.poiId = null
    activity.verificationStatus = 'verified'
    activity.travelFromPrevious = { distanceMeters: 0, durationSeconds: 0, source: 'system', status: 'not_applicable' }
  }
  assert.equal(assertTripVerificationComplete(custom), undefined)
})
