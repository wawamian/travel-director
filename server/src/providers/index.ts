import type { AppConfig } from '../config.js'
import { AppError } from '../lib/errors.js'
import { AmapPoiProvider } from './amap.js'
import { OpenAiCompatibleProvider } from './openai-compatible.js'
import type { PoiProvider, TravelModelProvider } from './types.js'

export function getPoiProvider(config: AppConfig): PoiProvider {
  if (!config.AMAP_WEB_SERVICE_KEY) {
    throw new AppError(503, 'MAP_PROVIDER_NOT_CONFIGURED', 'Map provider is not configured')
  }
  return new AmapPoiProvider(config.AMAP_WEB_SERVICE_KEY, config.AMAP_API_BASE, config.HTTP_TIMEOUT_MS)
}

export function getTravelModelProvider(config: AppConfig): TravelModelProvider {
  if (!config.LLM_API_KEY || !config.LLM_BASE_URL || !config.LLM_MODEL) {
    throw new AppError(503, 'MODEL_PROVIDER_NOT_CONFIGURED', 'Model provider is not configured')
  }
  return new OpenAiCompatibleProvider(config.LLM_API_KEY, config.LLM_BASE_URL, config.LLM_MODEL, config.LLM_TIMEOUT_MS, config.GENERATION_MODEL_MAX_TOKENS)
}
