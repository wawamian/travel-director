import type { Activity, DayPlan, PlanOption } from '../types'
import type { ApiActivity, ApiDay, ApiPlan } from './client'

function planBNote(value: ApiActivity['planB']) {
  if (!value) return '暂未配置备用方案，请手动调整。'
  const candidate = value.note ?? value.description ?? value.text
  return typeof candidate === 'string' && candidate.trim() ? candidate : '备用方案包含结构化信息，请在正式地图服务中查看。'
}

function coordinatePositions(activities: ApiActivity[]) {
  const valid = activities.filter((item) => Number.isFinite(item.longitude) && Number.isFinite(item.latitude))
  if (valid.length !== activities.length || valid.length === 0) {
    return activities.map((_, index) => ({ x: 18 + index * 15 % 70, y: 25 + index * 17 % 55 }))
  }
  const longitudes = valid.map((item) => item.longitude!)
  const latitudes = valid.map((item) => item.latitude!)
  const minLon = Math.min(...longitudes)
  const maxLon = Math.max(...longitudes)
  const minLat = Math.min(...latitudes)
  const maxLat = Math.max(...latitudes)
  const lonRange = maxLon - minLon || 1
  const latRange = maxLat - minLat || 1
  return activities.map((item, index) => ({
    x: valid.length === 1 ? 50 : 12 + ((item.longitude! - minLon) / lonRange) * 76,
    y: valid.length === 1 ? 45 + index * 3 : 80 - ((item.latitude! - minLat) / latRange) * 62,
  }))
}

function toUiActivity(item: ApiActivity, destination: string, position: { x: number; y: number }): Activity {
  const costStatus = item.costStatus ?? (item.costAmount === null ? 'unknown' : 'estimated')
  return {
    id: item.id,
    poiId: item.poiId ?? undefined,
    title: item.title,
    kind: item.kind,
    time: item.time,
    duration: item.durationMinutes,
    cost: item.costAmount ?? 0,
    costStatus,
    location: item.locationText,
    area: destination,
    description: '该节点由地图候选地点与模型生成。地址、营业时间和预约信息请在出发前核实。',
    tags: ['真实 POI', costStatus === 'unknown' ? '费用待核实' : costStatus === 'confirmed' ? '价格已确认' : '费用估算', 'AI 辅助 · 请核验'],
    planB: planBNote(item.planB),
    x: position.x,
    y: position.y,
    longitude: item.longitude,
    latitude: item.latitude,
    travelFromPrevious: item.travelFromPrevious,
    verificationStatus: item.verificationStatus ?? 'unverified',
    openingHoursText: item.openingHoursText,
    verificationSource: item.verificationSource,
    locked: item.locked,
    alternatives: [],
  }
}

export function toUiDays(days: ApiDay[], destination = '泉州'): DayPlan[] {
  return days.map((day, dayIndex) => {
    const positions = coordinatePositions(day.activities)
    const parsedDate = day.date ? new Date(`${day.date}T00:00:00+08:00`) : null
    const validDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null
    return {
      id: day.id,
      label: `第 ${day.dayIndex ?? dayIndex + 1} 天`,
      date: validDate ? `${validDate.getMonth() + 1}月${validDate.getDate()}日` : '日期待定',
      weekday: validDate ? new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'Asia/Shanghai' }).format(validDate) : '',
      theme: day.theme || `第 ${day.dayIndex ?? dayIndex + 1} 天旅行安排`,
      activities: day.activities.map((item, index) => toUiActivity(item, destination, positions[index]!)),
    }
  })
}

export function toUiPlans(plans: ApiPlan[]): PlanOption[] {
  const colors = ['#758b78', '#173f35', '#b7613f']
  const softColors = ['#e5ebe1', '#e3ebe5', '#f3e5dd']
  return plans.map((plan, index) => ({
    id: plan.id,
    name: plan.name,
    english: 'VERIFIED POI PLAN',
    tagline: '真实候选地点生成',
    description: plan.description,
    color: colors[index % colors.length],
    softColor: softColors[index % softColors.length],
    highlights: plan.routingStatus === 'verified' ? ['真实 POI', '路线已校验', 'AI 生成 · 需核验'] : ['真实 POI', 'AI 生成 · 需核验'],
    tradeoff: plan.scheduleAdjusted ? '部分节点已按真实步行时间顺延；营业与预约信息仍需人工核验。' : '费用、路线与营业信息仍需核验；未计算的信息不会以演示数字填充。',
    scheduleAdjusted: plan.scheduleAdjusted,
    routingStatus: plan.routingStatus,
    adjustedActivityIds: plan.adjustedActivityIds,
  }))
}

export function toApiActivity(item: Activity, position: number): ApiActivity {
  return {
    id: item.id,
    poiId: item.poiId,
    title: item.title,
    kind: item.kind,
    time: item.time,
    durationMinutes: item.duration,
    costAmount: item.costStatus === 'unknown' ? null : item.cost,
    costStatus: item.costStatus ?? 'estimated',
    locationText: item.location,
    longitude: item.longitude,
    latitude: item.latitude,
    travelFromPrevious: item.travelFromPrevious,
    verificationStatus: item.verificationStatus ?? 'unverified',
    openingHoursText: item.openingHoursText,
    verificationSource: item.verificationSource,
    locked: item.locked,
    position,
    planB: item.planB ? { note: item.planB } : undefined,
  }
}

export function toApiDay(day: DayPlan, index: number): ApiDay {
  return {
    id: day.id,
    dayIndex: index + 1,
    date: /^\d{4}-\d{2}-\d{2}$/.test(day.date) ? day.date : undefined,
    theme: day.theme,
    activities: day.activities.map(toApiActivity),
  }
}

export function toApiDays(days: DayPlan[]): ApiDay[] {
  return days.map(toApiDay)
}
