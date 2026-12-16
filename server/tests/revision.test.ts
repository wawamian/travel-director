import test from 'node:test'
import assert from 'node:assert/strict'
import { AppError } from '../src/lib/errors.js'
import { assertRevision } from '../src/lib/revision.js'

test('matching revisions pass without changing the trip', () => {
  assert.equal(assertRevision(7, 7), undefined)
})

test('stale expectedRevision produces a 409 conflict with both versions', () => {
  assert.throws(
    () => assertRevision(3, 4),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.statusCode, 409)
      assert.equal(error.code, 'REVISION_CONFLICT')
      assert.deepEqual(error.details, { expectedRevision: 3, actualRevision: 4 })
      return true
    },
  )
})
