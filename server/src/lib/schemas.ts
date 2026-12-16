import { z } from 'zod'

export const idSchema = z.string().uuid()
export const expectedRevisionSchema = z.number().int().positive()

const constraintsSchema = z.record(z.unknown()).superRefine((constraints, context) => {
  let serialized: string
  try {
    serialized = JSON.stringify(constraints)
  } catch {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Constraints must be JSON serializable' })
    return
  }
  if (serialized.length > 12_000) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Constraints exceed 12000 characters' })
    return
  }
  const naturalLanguage = constraints.naturalLanguage
  if (naturalLanguage !== undefined && typeof naturalLanguage !== 'string') {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'naturalLanguage must be a string' })
  } else if (typeof naturalLanguage === 'string' && naturalLanguage.length > 4000) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'naturalLanguage exceeds 4000 characters' })
  }

  const inspect = (value: unknown, depth: number, path: Array<string | number>) => {
    if (depth > 5) {
      context.addIssue({ code: z.ZodIssueCode.custom, path, message: 'Constraints nesting exceeds 5 levels' })
      return
    }
    if (Array.isArray(value)) {
      if (value.length > 50) context.addIssue({ code: z.ZodIssueCode.custom, path, message: 'Constraints arrays are limited to 50 items' })
      value.slice(0, 51).forEach((item, index) => inspect(item, depth + 1, [...path, index]))
      return
    }
    if (value && typeof value === 'object') {
      const entries = Object.entries(value)
      if (entries.length > 50) context.addIssue({ code: z.ZodIssueCode.custom, path, message: 'Constraint objects are limited to 50 keys' })
      entries.slice(0, 51).forEach(([key, item]) => inspect(item, depth + 1, [...path, key]))
    }
  }
  inspect(constraints, 0, ['constraints'])
})

export const briefSchema = z.object({
  origin: z.string().trim().max(120).optional(),
  destination: z.string().trim().max(120).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  travelerCount: z.number().int().min(1).max(50).optional(),
  budgetTotal: z.number().finite().nonnegative().max(100_000_000).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  preferences: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  constraints: constraintsSchema.optional(),
}).strict()

const travelFromPreviousSchema = z.object({
  distanceMeters: z.number().finite().nonnegative(),
  durationSeconds: z.number().int().nonnegative(),
  source: z.enum(['amap', 'test', 'system']),
  status: z.enum(['verified', 'unverified', 'not_applicable']),
}).strict().superRefine((travel, context) => {
  if (travel.status === 'verified' && (travel.source !== 'amap' || travel.durationSeconds <= 0)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Verified walking routes must use AMap and a positive duration' })
  }
})

export const activitySchema = z.object({
  id: z.string().trim().min(1).max(120),
  poiId: z.string().trim().min(1).max(200).nullable().optional(),
  title: z.string().trim().min(1).max(200),
  kind: z.enum(['food', 'sight', 'experience', 'cafe', 'transport', 'hotel', 'other']),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().min(0).max(1440),
  costAmount: z.number().finite().nonnegative().max(100_000_000).nullable().default(null),
  locationText: z.string().trim().max(300).default(''),
  costStatus: z.enum(['unknown', 'estimated', 'confirmed']).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  travelFromPrevious: travelFromPreviousSchema.optional(),
  verificationStatus: z.enum(['unverified', 'verified']).default('unverified'),
  openingHoursText: z.string().trim().max(500).optional(),
  verificationSource: z.string().trim().max(200).optional(),
  locked: z.boolean().default(false),
  position: z.number().int().min(0).max(10_000),
  planB: z.record(z.unknown()).optional(),
}).strict()

export const daySchema = z.object({
  id: z.string().trim().min(1).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dayIndex: z.number().int().min(1).max(31).optional(),
  theme: z.string().trim().max(200).default(''),
  activities: z.array(activitySchema).max(60),
}).strict()

export const daysSchema = z.array(daySchema).max(31).superRefine((days, context) => {
  const dayIds = new Set<string>()
  const activityIds = new Set<string>()
  for (const day of days) {
    if (dayIds.has(day.id)) context.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate day id: ${day.id}` })
    dayIds.add(day.id)
    const positions = new Set<number>()
    for (const activity of day.activities) {
      if (activityIds.has(activity.id)) context.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate activity id: ${activity.id}` })
      if (positions.has(activity.position)) context.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate activity position in day: ${day.id}` })
      activityIds.add(activity.id)
      positions.add(activity.position)
    }
  }
})
export const tripStatusSchema = z.enum(['draft', 'planning', 'confirmed', 'archived'])
export const memberRoleInputSchema = z.enum(['editor', 'voter', 'viewer'])

export const generatedPlanSchema = z.object({
  plans: z.array(z.object({
    id: z.string().trim().min(1).max(120),
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).default(''),
    days: z.array(z.object({
      dayIndex: z.number().int().min(1).max(31),
      theme: z.string().trim().max(200).default(''),
      activities: z.array(z.object({
        poiId: z.string().trim().min(1).max(200),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        durationMinutes: z.number().int().min(15).max(720),
      }).strict()).min(1).max(30),
    }).strict()).min(1).max(31),
  }).strict()).min(1).max(3),
}).strict()
