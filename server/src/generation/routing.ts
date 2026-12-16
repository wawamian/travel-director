import { AppError } from '../lib/errors.js'
import type { WalkingRoute, WalkingRouteProvider } from '../providers/types.js'
import type { validateGeneratedPlans } from '../providers/generation.js'

type ValidatedPlans = ReturnType<typeof validateGeneratedPlans>['plans']
type ValidatedPlan = ValidatedPlans[number]
type ValidatedActivity = ValidatedPlan['days'][number]['activities'][number]

interface RouteTask {
  key: string
  from: ValidatedActivity
  to: ValidatedActivity
}

interface RoutingOptions {
  provider?: WalkingRouteProvider | undefined
  allowUnverified: boolean
  concurrency: number
}

function minutes(value: string) {
  const [hours, minute] = value.split(':').map(Number)
  return hours! * 60 + minute!
}

function clock(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}

function routeKey(from: ValidatedActivity, to: ValidatedActivity) {
  return `${from.longitude},${from.latitude}->${to.longitude},${to.latitude}`
}

export async function schedulePlansWithRoutes(plans: ValidatedPlans, options: RoutingOptions) {
  if (!options.allowUnverified && !options.provider) {
    throw new AppError(503, 'MAP_ROUTE_NOT_CONFIGURED', 'Walking route verification is required')
  }
  const tasks = new Map<string, RouteTask>()
  if (!options.allowUnverified) {
    for (const plan of plans) for (const day of plan.days) {
      for (let index = 1; index < day.activities.length; index += 1) {
        const from = day.activities[index - 1]!
        const to = day.activities[index]!
        const key = routeKey(from, to)
        if (!tasks.has(key)) tasks.set(key, { key, from, to })
      }
    }
  }
  const routes = new Map<string, WalkingRoute>()
  const pending = [...tasks.values()]
  let cursor = 0
  const runners = Array.from({ length: Math.min(Math.max(1, options.concurrency), pending.length) }, async () => {
    while (cursor < pending.length) {
      const task = pending[cursor++]!
      const route = await options.provider!.walkingRoute({
        origin: { longitude: task.from.longitude, latitude: task.from.latitude },
        destination: { longitude: task.to.longitude, latitude: task.to.latitude },
      })
      routes.set(task.key, route)
    }
  })
  await Promise.all(runners)

  return plans.map((plan) => {
    const adjustedActivityIds: string[] = []
    const days = plan.days.map((day) => {
      let previousEnd = 0
      const activities = day.activities.map((activity, index) => {
        const requestedStart = minutes(activity.time)
        let start = requestedStart
        let travelFromPrevious
        if (index === 0) {
          travelFromPrevious = { distanceMeters: 0, durationSeconds: 0, source: 'system' as const, status: 'not_applicable' as const }
        } else {
          const previous = day.activities[index - 1]!
          const route = options.allowUnverified ? undefined : routes.get(routeKey(previous, activity))
          if (!options.allowUnverified && !route) throw new AppError(502, 'MAP_ROUTE_INVALID_RESPONSE', 'A verified route is missing')
          const travelMinutes = route ? Math.max(1, Math.ceil(route.durationSeconds / 60)) : 0
          start = Math.max(requestedStart, previousEnd + travelMinutes)
          if (activity.locked && start !== requestedStart) {
            throw new AppError(422, 'GENERATION_ROUTE_CONFLICT', 'A locked activity cannot be shifted for walking time')
          }
          travelFromPrevious = route ? {
            ...route,
            status: 'verified' as const,
          } : { distanceMeters: 0, durationSeconds: 0, source: 'test' as const, status: 'unverified' as const }
        }
        if (start >= 1440 || start + activity.durationMinutes > 1440) {
          throw new AppError(422, 'GENERATION_ROUTE_CONFLICT', 'Walking schedule exceeds midnight')
        }
        if (start !== requestedStart) adjustedActivityIds.push(activity.id)
        previousEnd = start + activity.durationMinutes
        return { ...activity, time: clock(start), travelFromPrevious }
      })
      return { ...day, activities }
    })
    return {
      ...plan,
      days,
      scheduleAdjusted: adjustedActivityIds.length > 0,
      routingStatus: options.allowUnverified ? 'unverified' as const : 'verified' as const,
      adjustedActivityIds,
    }
  })
}
