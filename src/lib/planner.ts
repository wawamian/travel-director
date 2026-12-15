import type { Activity, DayPlan } from '../types'

export const BASE_COST_PER_PERSON = 1280

export function timeToMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function minutesToTime(total: number) {
  const normalized = Math.max(0, Math.min(total, 23 * 60 + 59))
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`
}

export function shiftTime(time: string, amount: number) {
  return minutesToTime(timeToMinutes(time) + amount)
}

export function getTotalCost(days: DayPlan[]) {
  return BASE_COST_PER_PERSON + days.reduce(
    (total, day) => total + day.activities.reduce((sum, item) => sum + item.cost, 0),
    0,
  )
}

export function getActivityCount(days: DayPlan[]) {
  return days.reduce((total, day) => total + day.activities.length, 0)
}

export function reorderActivities(days: DayPlan[], dayId: string, sourceId: string, targetId: string) {
  if (sourceId === targetId) return days
  const selectedDay = days.find((day) => day.id === dayId)
  const source = selectedDay?.activities.find((item) => item.id === sourceId)
  const target = selectedDay?.activities.find((item) => item.id === targetId)
  if (!selectedDay || !source || !target || source.locked || target.locked) return days

  const reordered = selectedDay.activities.filter((item) => item.id !== sourceId)
  reordered.splice(reordered.findIndex((item) => item.id === targetId), 0, source)
  const timeSlots = selectedDay.activities.map((item) => item.time)

  return days.map((day) => day.id === dayId ? {
    ...day,
    activities: reordered.map((item, index) => ({ ...item, time: timeSlots[index] })),
  } : day)
}

export function applyLateReplan(days: DayPlan[], dayId: string) {
  let removedTitle = ''
  const nextDays = days.map((day) => {
    if (day.id !== dayId) return day
    const removableIndex = day.activities.findIndex(
      (item, index) => index > 0 && !item.locked && (item.kind === 'cafe' || item.kind === 'experience'),
    )
    const kept = day.activities.filter((_, index) => {
      if (index !== removableIndex) return true
      removedTitle = day.activities[index].title
      return false
    })
    return {
      ...day,
      activities: kept.map((item, index) => {
        if (index === 0 || item.locked) return item
        const previous = kept[index - 1]
        const earliest = timeToMinutes(previous.time) + previous.duration + 30
        return { ...item, time: minutesToTime(Math.max(timeToMinutes(item.time) + 45, earliest)) }
      }),
    }
  })
  return { days: nextDays, removedTitle }
}

export function applyRainReplan(days: DayPlan[], dayId: string) {
  const nextDays = days.map((day) => {
    if (day.id !== dayId) return day
    return {
      ...day,
      activities: day.activities.map((item) => {
        if (item.locked || item.kind === 'food' || item.kind === 'cafe') return item
        if (item.alternatives.length > 0) return replaceWithAlternative(item)
        return {
          ...item,
          title: `${item.title} · 雨天轻量版`,
          duration: Math.max(40, item.duration - 20),
          description: `${item.description} 已启用雨天预案：缩短户外停留，优先有遮蔽的路线。`,
          tags: ['雨天预案', ...item.tags.slice(0, 2)],
        }
      }),
    }
  })
  return nextDays
}

export function replaceWithAlternative(item: Activity): Activity {
  const alternative = item.alternatives[0]
  if (!alternative) return item
  return {
    ...item,
    title: alternative.title,
    location: alternative.location,
    duration: alternative.duration,
    cost: alternative.cost,
    description: alternative.description,
    tags: alternative.tags,
    alternatives: [
      {
        title: item.title,
        location: item.location,
        duration: item.duration,
        cost: item.cost,
        description: item.description,
        tags: item.tags,
      },
    ],
  }
}

export function applyBudgetReplan(days: DayPlan[]) {
  let saved = 0
  const nextDays = days.map((day) => ({
    ...day,
    activities: day.activities.map((item) => {
      if (item.locked || item.cost < 60 || item.alternatives.length === 0) return item
      const alternative = item.alternatives[0]
      if (alternative.cost >= item.cost) return item
      saved += item.cost - alternative.cost
      return replaceWithAlternative(item)
    }),
  }))
  return { days: nextDays, saved }
}

export function getDayDuration(day: DayPlan) {
  return day.activities.reduce((total, item) => total + item.duration, 0)
}
