import { z } from 'zod'

export const poiSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  address: z.string(),
  city: z.string(),
  longitude: z.number().finite().min(-180).max(180),
  latitude: z.number().finite().min(-90).max(90),
  categories: z.array(z.string()),
  source: z.string(),
}).strict()

export type Poi = z.infer<typeof poiSchema>

export interface PoiSearchInput {
  destination: string
  keywords: string[]
  limit?: number
}

export interface PoiProvider {
  readonly name: string
  searchPois(input: PoiSearchInput): Promise<Poi[]>
}

export interface TravelPlanPrompt {
  destination: string
  brief: Record<string, unknown>
  candidates: Poi[]
}

export interface TravelModelProvider {
  readonly name: string
  generateTravelPlan(input: TravelPlanPrompt): Promise<unknown>
}

export interface WalkingRouteInput {
  origin: { longitude: number; latitude: number }
  destination: { longitude: number; latitude: number }
}

export interface WalkingRoute {
  distanceMeters: number
  durationSeconds: number
  source: 'amap'
}

export interface WalkingRouteProvider {
  readonly name: string
  walkingRoute(input: WalkingRouteInput): Promise<WalkingRoute>
}
