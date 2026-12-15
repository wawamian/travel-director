import { describe, expect, it } from 'vitest'
import { initialDays } from '../data'
import {
  applyBudgetReplan,
  applyLateReplan,
  applyRainReplan,
  getTotalCost,
  minutesToTime,
  reorderActivities,
  replaceWithAlternative,
  shiftTime,
  timeToMinutes,
} from './planner'

describe('planner utilities', () => {
  it('converts and shifts times', () => {
    expect(timeToMinutes('09:30')).toBe(570)
    expect(shiftTime('09:30', 45)).toBe('10:15')
    expect(minutesToTime(24 * 60 + 20)).toBe('23:59')
  })

  it('calculates the complete per-person budget', () => {
    expect(getTotalCost(initialDays)).toBe(1810)
  })

  it('moves an unlocked activity without moving locked items', () => {
    const next = reorderActivities(initialDays, 'day-1', 'coffee', 'bookstore')
    const day = next[0]
    expect(day.activities.map((item) => item.id)).toEqual(['brunch', 'kaiyuan', 'coffee', 'bookstore', 'dinner'])
    const unchanged = reorderActivities(initialDays, 'day-1', 'kaiyuan', 'coffee')
    expect(unchanged).toBe(initialDays)
  })

  it('swaps an activity and retains the original as an alternative', () => {
    const item = initialDays[0].activities[4]
    const replaced = replaceWithAlternative(item)
    expect(replaced.cost).toBe(60)
    expect(replaced.alternatives[0].title).toBe(item.title)
  })

  it('creates a lower-cost plan', () => {
    const result = applyBudgetReplan(initialDays)
    expect(result.saved).toBe(35)
    expect(getTotalCost(result.days)).toBe(1775)
  })

  it('removes a flexible item when running late', () => {
    const result = applyLateReplan(initialDays, 'day-1')
    expect(result.removedTitle).toBe('独立书店与旧物小店')
    expect(result.days[0].activities).toHaveLength(4)
  })

  it('adds rainy-day handling without changing food stops', () => {
    const result = applyRainReplan(initialDays, 'day-1')
    expect(result[0].activities[0].title).toBe(initialDays[0].activities[0].title)
    expect(result[0].activities[1].title).toBe(initialDays[0].activities[1].title)
    expect(result[0].activities[2].title).toContain('非遗展示空间')
  })
})
