import { randomUUID } from 'node:crypto'
import { AppError } from '../lib/errors.js'
import { generatedPlanSchema } from '../lib/schemas.js'
import type { Poi } from './types.js'

function timeInMinutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
}

export function validateGeneratedPlans(raw: unknown, candidates: Poi[]) {
  const parsed = generatedPlanSchema.safeParse(raw)
  if (!parsed.success) throw new AppError(502, 'GENERATION_SCHEMA_INVALID', 'Model output does not match the plan schema')
  const candidateMap = new Map(candidates.map((poi) => [poi.id, poi]))
  const planIds = new Set<string>()

  const plans = parsed.data.plans.map((plan) => {
    if (planIds.has(plan.id)) throw new AppError(502, 'GENERATION_DUPLICATE_PLAN', 'Model returned duplicate plan IDs')
    planIds.add(plan.id)
    const dayIndexes = new Set<number>()
    return {
      id: plan.id,
      name: plan.name,
      description: plan.description,
      days: plan.days.map((day) => {
        if (dayIndexes.has(day.dayIndex)) throw new AppError(502, 'GENERATION_DUPLICATE_DAY', 'Model returned duplicate day indexes')
        dayIndexes.add(day.dayIndex)
        const seenPois = new Set<string>()
        const activities = day.activities.map((activity, index) => {
          const poi = candidateMap.get(activity.poiId)
          if (!poi) throw new AppError(502, 'GENERATION_UNKNOWN_POI', 'Model selected a POI outside the real candidate set')
          if (seenPois.has(poi.id)) throw new AppError(502, 'GENERATION_DUPLICATE_POI', 'Model repeated a POI within one day')
          seenPois.add(poi.id)
          return {
            id: randomUUID(),
            poiId: poi.id,
            title: poi.name,
            kind: 'other',
            time: activity.startTime,
            durationMinutes: activity.durationMinutes,
            costAmount: null,
            costStatus: 'unknown',
            locationText: poi.address,
            longitude: poi.longitude,
            latitude: poi.latitude,
            locked: false,
            position: index,
          }
        }).sort((a, b) => a.time.localeCompare(b.time)).map((activity, index, ordered) => {
          const start = timeInMinutes(activity.time)
          const previous = ordered[index - 1]
          if (previous && start < timeInMinutes(previous.time) + previous.durationMinutes) {
            throw new AppError(502, 'GENERATION_TIME_OVERLAP', 'Model returned overlapping activities without a valid schedule')
          }
          if (start + activity.durationMinutes > 24 * 60) {
            throw new AppError(502, 'GENERATION_TIME_OVERLAP', 'Model returned an activity extending past midnight')
          }
          return { ...activity, position: index }
        })
        return { id: `${plan.id}-day-${day.dayIndex}`, dayIndex: day.dayIndex, theme: day.theme, activities }
      }).sort((a, b) => a.dayIndex - b.dayIndex),
    }
  })
  return { plans }
}
