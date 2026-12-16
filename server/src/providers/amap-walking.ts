import { z } from 'zod'
import { AppError } from '../lib/errors.js'
import { fetchJson } from './http.js'
import type { WalkingRoute, WalkingRouteInput, WalkingRouteProvider } from './types.js'

const numericValue = z.preprocess(
  (value) => typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
  z.number().finite(),
)
const responseSchema = z.object({
  status: z.string(),
  route: z.object({
    paths: z.array(z.object({ distance: numericValue, duration: numericValue }).passthrough()).default([]),
  }).passthrough(),
}).passthrough()

export class AmapWalkingRouteProvider implements WalkingRouteProvider {
  readonly name = 'amap'
  constructor(private readonly apiKey: string, private readonly baseUrl: string, private readonly timeoutMs: number) {}

  async walkingRoute(input: WalkingRouteInput): Promise<WalkingRoute> {
    const url = new URL('/v3/direction/walking', this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`)
    url.searchParams.set('origin', `${input.origin.longitude},${input.origin.latitude}`)
    url.searchParams.set('destination', `${input.destination.longitude},${input.destination.latitude}`)
    url.searchParams.set('key', this.apiKey)
    let raw: unknown
    try {
      raw = await fetchJson(url, { timeoutMs: this.timeoutMs, invalidResponseCode: 'MAP_ROUTE_INVALID_RESPONSE' })
    } catch (error) {
      if (error instanceof AppError && error.code === 'MAP_ROUTE_INVALID_RESPONSE') throw error
      if (error instanceof AppError && error.code === 'PROVIDER_TIMEOUT') {
        throw new AppError(504, 'MAP_ROUTE_TIMEOUT', 'Walking route provider timed out')
      }
      throw new AppError(502, 'MAP_ROUTE_UPSTREAM', 'Walking route provider is unavailable')
    }
    const parsed = responseSchema.safeParse(raw)
    if (!parsed.success) throw new AppError(502, 'MAP_ROUTE_INVALID_RESPONSE', 'Walking route provider returned an invalid response')
    if (parsed.data.status !== '1') throw new AppError(502, 'MAP_ROUTE_REJECTED', 'Walking route provider rejected the request')
    const paths = parsed.data.route.paths
      .map((path) => ({ distanceMeters: path.distance, durationSeconds: path.duration }))
      .filter((path) => path.distanceMeters >= 0 && path.durationSeconds > 0)
      .sort((a, b) => a.durationSeconds - b.durationSeconds || a.distanceMeters - b.distanceMeters)
    const selected = paths[0]
    if (!selected) throw new AppError(502, 'MAP_ROUTE_INVALID_RESPONSE', 'Walking route provider returned no usable path')
    return {
      distanceMeters: Math.round(selected.distanceMeters),
      durationSeconds: Math.max(1, Math.round(selected.durationSeconds)),
      source: 'amap',
    }
  }
}
