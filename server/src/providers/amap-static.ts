import { AppError } from '../lib/errors.js'

export interface StaticMapPoint {
  longitude: number
  latitude: number
  position: number
}

export interface StaticMapProvider {
  renderPng(points: StaticMapPoint[]): Promise<Buffer>
}

export function staticMapParameters(points: StaticMapPoint[]) {
  const longitudes = points.map((point) => point.longitude)
  const latitudes = points.map((point) => point.latitude)
  const minLongitude = Math.min(...longitudes)
  const maxLongitude = Math.max(...longitudes)
  const minLatitude = Math.min(...latitudes)
  const maxLatitude = Math.max(...latitudes)
  const centerLongitude = (minLongitude + maxLongitude) / 2
  const centerLatitude = (minLatitude + maxLatitude) / 2
  const latitudeSpan = maxLatitude - minLatitude
  const longitudeSpan = (maxLongitude - minLongitude) * Math.cos(centerLatitude * Math.PI / 180)
  const span = Math.max(latitudeSpan, longitudeSpan)
  let zoom = 15
  for (const threshold of [0.01, 0.03, 0.07, 0.15, 0.35, 0.8, 1.8, 4, 10, 25, 60, 150]) {
    if (span > threshold) zoom -= 1
  }
  zoom = Math.max(3, zoom)
  return {
    location: `${centerLongitude.toFixed(6)},${centerLatitude.toFixed(6)}`,
    zoom: String(zoom),
    size: '750*560',
    markers: points.map((point) => `mid,0xE77E53,${point.position}:${point.longitude},${point.latitude}`).join(';'),
  }
}

const MAX_STATIC_MAP_BYTES = 5_000_000
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export class AmapStaticMapProvider implements StaticMapProvider {
  constructor(private readonly apiKey: string, private readonly baseUrl: string, private readonly timeoutMs: number) {}

  async renderPng(points: StaticMapPoint[]) {
    const url = new URL('/v3/staticmap', this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`)
    for (const [key, value] of Object.entries(staticMapParameters(points))) url.searchParams.set(key, value)
    url.searchParams.set('key', this.apiKey)
    let response: Response
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) })
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new AppError(502, 'MAP_STATIC_TIMEOUT', 'Static map provider timed out')
      }
      throw new AppError(502, 'MAP_STATIC_UPSTREAM', 'Static map provider is unavailable')
    }
    if (!response.ok) throw new AppError(502, 'MAP_STATIC_UPSTREAM', 'Static map provider returned an error')
    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    if (contentType !== 'image/png') throw new AppError(502, 'MAP_STATIC_INVALID_RESPONSE', 'Static map provider did not return PNG')
    const declaredLength = Number(response.headers.get('content-length') ?? 0)
    if (declaredLength > MAX_STATIC_MAP_BYTES) throw new AppError(502, 'MAP_STATIC_TOO_LARGE', 'Static map response is too large')
    if (!response.body) throw new AppError(502, 'MAP_STATIC_INVALID_RESPONSE', 'Static map response is empty')
    const reader = response.body.getReader()
    const chunks: Buffer[] = []
    let total = 0
    while (true) {
      let chunk: Awaited<ReturnType<typeof reader.read>>
      try {
        chunk = await reader.read()
      } catch {
        throw new AppError(502, 'MAP_STATIC_UPSTREAM', 'Static map response stream failed')
      }
      const { done, value } = chunk
      if (done) break
      total += value.byteLength
      if (total > MAX_STATIC_MAP_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new AppError(502, 'MAP_STATIC_TOO_LARGE', 'Static map response is too large')
      }
      chunks.push(Buffer.from(value))
    }
    if (total === 0) throw new AppError(502, 'MAP_STATIC_INVALID_RESPONSE', 'Static map response is empty')
    const image = Buffer.concat(chunks, total)
    if (!image.subarray(0, 8).equals(PNG_SIGNATURE)) {
      throw new AppError(502, 'MAP_STATIC_INVALID_RESPONSE', 'Static map provider returned an invalid PNG')
    }
    return image
  }
}
