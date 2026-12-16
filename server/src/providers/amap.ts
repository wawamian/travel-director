import { z } from 'zod'
import { AppError } from '../lib/errors.js'
import { fetchJson } from './http.js'
import { poiSchema, type Poi, type PoiProvider, type PoiSearchInput } from './types.js'

const amapResponseSchema = z.object({
  status: z.string(),
  pois: z.array(z.object({
    id: z.string(),
    name: z.string(),
    address: z.union([z.string(), z.array(z.unknown()).transform(() => '')]).default(''),
    location: z.string(),
  }).passthrough()).default([]),
}).passthrough()

export class AmapPoiProvider implements PoiProvider {
  readonly name = 'amap'
  constructor(private readonly apiKey: string, private readonly baseUrl: string, private readonly timeoutMs: number) {}

  async searchPois(input: PoiSearchInput): Promise<Poi[]> {
    const url = new URL('/v3/place/text', this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`)
    url.searchParams.set('keywords', [input.destination, ...input.keywords].filter(Boolean).join(' '))
    url.searchParams.set('city', input.destination)
    url.searchParams.set('citylimit', 'true')
    url.searchParams.set('offset', String(Math.min(25, Math.max(1, input.limit ?? 20))))
    url.searchParams.set('page', '1')
    url.searchParams.set('extensions', 'base')
    url.searchParams.set('key', this.apiKey)
    const parsed = amapResponseSchema.safeParse(await fetchJson(url, { timeoutMs: this.timeoutMs, invalidResponseCode: 'MAP_PROVIDER_INVALID_RESPONSE' }))
    if (!parsed.success) throw new AppError(502, 'MAP_PROVIDER_INVALID_RESPONSE', 'Map provider returned an invalid response')
    const raw = parsed.data
    if (raw.status !== '1') throw new AppError(502, 'MAP_PROVIDER_REJECTED', 'Map provider rejected the request')

    const candidates: Poi[] = []
    for (const item of raw.pois) {
      const [longitudeText, latitudeText] = item.location.split(',')
      const candidate = poiSchema.safeParse({
        id: item.id,
        name: item.name,
        address: item.address,
        city: input.destination,
        longitude: Number(longitudeText),
        latitude: Number(latitudeText),
        categories: [],
        source: this.name,
      })
      if (candidate.success) candidates.push(candidate.data)
    }
    return candidates
  }
}
