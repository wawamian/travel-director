import { AppError } from '../lib/errors.js'

interface FetchJsonOptions {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: unknown
  timeoutMs: number
  invalidResponseCode?: string
}

export async function fetchJson(url: URL, options: FetchJsonOptions): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      ...(options.headers ? { headers: options.headers } : {}),
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(options.timeoutMs),
    })
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new AppError(504, 'PROVIDER_TIMEOUT', 'External provider timed out')
    }
    throw new AppError(502, 'PROVIDER_UNAVAILABLE', 'External provider is unavailable')
  }
  if (!response.ok) throw new AppError(502, 'PROVIDER_RESPONSE_ERROR', 'External provider returned an error')
  try {
    return await response.json()
  } catch {
    throw new AppError(502, options.invalidResponseCode ?? 'PROVIDER_INVALID_RESPONSE', 'External provider returned invalid JSON')
  }
}
