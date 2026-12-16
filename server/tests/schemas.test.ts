import test from 'node:test'
import assert from 'node:assert/strict'
import { briefSchema } from '../src/lib/schemas.js'

test('valid brief constraints accept bounded natural language, arrays, and nesting', () => {
  const result = briefSchema.safeParse({
    destination: 'Quanzhou',
    constraints: { naturalLanguage: 'a'.repeat(4000), tags: Array.from({ length: 50 }, () => 'tag'), nested: { child: true } },
  })
  assert.equal(result.success, true)
})

test('brief constraints cannot exceed the total JSON budget', () => {
  const result = briefSchema.safeParse({ constraints: { text: 'a'.repeat(12_001) } })
  assert.equal(result.success, false)
})

test('natural language has a separate 4000 character limit', () => {
  const result = briefSchema.safeParse({ constraints: { naturalLanguage: 'a'.repeat(4001) } })
  assert.equal(result.success, false)
})

test('deep nesting and large arrays are rejected before model use', () => {
  const deep = { a: { b: { c: { d: { e: { f: { g: true } } } } } } }
  assert.equal(briefSchema.safeParse({ constraints: deep }).success, false)
  assert.equal(briefSchema.safeParse({ constraints: { values: Array.from({ length: 51 }, () => 1) } }).success, false)
  assert.equal(briefSchema.safeParse({ constraints: { naturalLanguage: 123 } }).success, false)
})
