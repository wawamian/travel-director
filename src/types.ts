export type Screen = 'home' | 'plans' | 'workspace' | 'live'

export type ActivityKind = 'food' | 'sight' | 'experience' | 'cafe'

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
  id: 'slow' | 'balanced' | 'full'
  name: string
  english: string
  tagline: string
  description: string
  price: number
  walking: string
  wake: string
  intensity: number
  color: string
  softColor: string
  highlights: string[]
  tradeoff: string
  recommended?: boolean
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
