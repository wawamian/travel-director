import test from 'node:test'
import assert from 'node:assert/strict'
import { can, memberRoles } from '../src/lib/permissions.js'

test('owner has every trip permission', () => {
  for (const action of ['read', 'update', 'invite', 'remove', 'change_role', 'vote', 'delete'] as const) {
    assert.equal(can('owner', action), true)
  }
})

test('editor can modify but cannot change member roles', () => {
  assert.equal(can('editor', 'update'), true)
  assert.equal(can('editor', 'invite'), true)
  assert.equal(can('editor', 'remove'), true)
  assert.equal(can('editor', 'change_role'), false)
  assert.equal(can('editor', 'delete'), false)
})

test('voter can only read and vote; viewer is read-only', () => {
  assert.equal(can('voter', 'read'), true)
  assert.equal(can('voter', 'vote'), true)
  assert.equal(can('voter', 'update'), false)
  for (const action of ['update', 'invite', 'remove', 'change_role', 'vote'] as const) {
    assert.equal(can('viewer', action), false)
  }
  assert.equal(can('viewer', 'read'), true)
  assert.deepEqual(memberRoles, ['owner', 'editor', 'voter', 'viewer'])
})
