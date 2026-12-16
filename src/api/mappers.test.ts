import { describe, expect, it } from 'vitest'
import { toApiDays, toUiDays, toUiPlans } from './mappers'
import type { ApiDay } from './client'

const realDay: ApiDay = {
  id: 'plan-a-day-1',
  dayIndex: 1,
  date: '2027-01-01',
  theme: '古城真实路线',
  activities: [
    {
      id: 'activity-1',
      poiId: 'poi-a',
      title: '真实地点 A',
      kind: 'other',
      time: '10:00',
      durationMinutes: 90,
      costAmount: null,
      costStatus: 'unknown',
      locationText: '泉州市示例地址 A',
      longitude: 118.6,
      latitude: 24.9,
      locked: false,
      position: 0,
    },
    {
      id: 'activity-2',
      poiId: 'poi-b',
      title: '真实地点 B',
      kind: 'food',
      time: '12:00',
      durationMinutes: 60,
      costAmount: 80,
      costStatus: 'estimated',
      locationText: '泉州市示例地址 B',
      longitude: 118.7,
      latitude: 25,
      locked: true,
      position: 1,
    },
  ],
}

describe('API and UI mappers', () => {
  it('preserves real POI data and does not turn unknown cost into free', () => {
    const [day] = toUiDays([realDay])
    expect(day.activities[0]).toMatchObject({ poiId: 'poi-a', costStatus: 'unknown', cost: 0 })
    expect(day.activities[0].tags).toContain('费用待核实')
    expect(day.activities[0].longitude).toBe(118.6)
    expect(day.activities[0].x).toBeGreaterThanOrEqual(0)
  })

  it('round-trips only backend fields and preserves null cost', () => {
    const uiDays = toUiDays([realDay])
    const [apiDay] = toApiDays(uiDays)
    expect(apiDay.activities[0].costAmount).toBeNull()
    expect(apiDay.activities[1]).toMatchObject({ durationMinutes: 60, costAmount: 80, locked: true, position: 1 })
    expect(apiDay.activities[0]).not.toHaveProperty('area')
    expect(apiDay.activities[0]).not.toHaveProperty('alternatives')
  })

  it('leaves uncomputed plan metrics undefined instead of inventing them', () => {
    const [plan] = toUiPlans([{ id: 'real-plan', name: '真实方案', description: '基于候选 POI', days: [realDay] }])
    expect(plan.price).toBeUndefined()
    expect(plan.walking).toBeUndefined()
    expect(plan.intensity).toBeUndefined()
    expect(plan.highlights).toContain('真实 POI')
  })
})
