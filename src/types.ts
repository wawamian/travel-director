export type Screen = 'home' | 'plans' | 'workspace' | 'live' | 'privacy' | 'terms' | 'auth' | 'trips' | 'verify' | 'reset' | 'account'

export type ActivityKind = 'food' | 'sight' | 'experience' | 'cafe' | 'transport' | 'hotel' | 'other'

export interface Alternative {
  title: string
  location: string
  duration: number
  cost: number
  description: string
  tags: string[]
}

export interface Activity {
  id: string
  title: string
  kind: ActivityKind
  time: string
  duration: number
  cost: number
  costStatus?: 'unknown' | 'estimated' | 'confirmed'
  poiId?: string
  longitude?: number
  latitude?: number
  travelFromPrevious?: {
    distanceMeters: number
    durationSeconds: number
    source: string
    status: 'verified' | 'unverified' | 'not_applicable'
  }
  verificationStatus?: 'unverified' | 'verified'
  openingHoursText?: string
  verificationSource?: string
  location: string
  area: string
  description: string
  tags: string[]
  planB: string
  x: number
  y: number
  locked: boolean
  reservation?: string
  alternatives: Alternative[]
}

export interface DayPlan {
  id: string
  label: string
  date: string
  weekday: string
  theme: string
  activities: Activity[]
}

export interface PlanOption {
  id: string
  name: string
  english?: string
  tagline?: string
  description: string
  price?: number
  walking?: string
  wake?: string
  intensity?: number
  color?: string
  softColor?: string
  highlights?: string[]
  tradeoff?: string
  recommended?: boolean
  scheduleAdjusted?: boolean
  routingStatus?: 'verified' | 'unverified'
  adjustedActivityIds?: string[]
}

export interface Member {
  id: number
  name: string
  initials: string
  color: string
  role: string
  preference: string
  must: string
  avoid: string
  budget: number
}

export interface ToastMessage {
  id: number
  title: string
  detail?: string
}
