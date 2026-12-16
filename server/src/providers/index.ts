import type { AppConfig } from '../config.js'
import { AppError } from '../lib/errors.js'
import { AmapPoiProvider } from './amap.js'
import { AmapStaticMapProvider } from './amap-static.js'
import { AmapWalkingRouteProvider } from './amap-walking.js'
import { OpenAiCompatibleProvider } from './openai-compatible.js'
import type { StaticMapProvider } from './amap-static.js'
import type { PoiProvider, TravelModelProvider, WalkingRouteProvider } from './types.js'

export function getPoiProvider(config: AppConfig): PoiProvider {
  if (!config.AMAP_WEB_SERVICE_KEY) {
    throw new AppError(503, 'MAP_PROVIDER_NOT_CONFIGURED', 'Map provider is not configured')
  }
  return new AmapPoiProvider(config.AMAP_WEB_SERVICE_KEY, config.AMAP_API_BASE, config.HTTP_TIMEOUT_MS)
}

export function getStaticMapProvider(config: AppConfig): StaticMapProvider {
  if (!config.AMAP_WEB_SERVICE_KEY) {
    throw new AppError(503, 'MAP_STATIC_NOT_CONFIGURED', 'Static map provider is not configured')
  }
  return new AmapStaticMapProvider(config.AMAP_WEB_SERVICE_KEY, config.AMAP_API_BASE, config.HTTP_TIMEOUT_MS)
}

export function getWalkingRouteProvider(config: AppConfig): WalkingRouteProvider {
  if (!config.AMAP_WEB_SERVICE_KEY) {
    throw new AppError(503, 'MAP_ROUTE_NOT_CONFIGURED', 'Walking route provider is not configured')
  }
  return new AmapWalkingRouteProvider(config.AMAP_WEB_SERVICE_KEY, config.AMAP_API_BASE, config.HTTP_TIMEOUT_MS)
}

export function getTravelModelProvider(config: AppConfig): TravelModelProvider {
  if (!config.LLM_API_KEY || !config.LLM_BASE_URL || !config.LLM_MODEL) {
    throw new AppError(503, 'MODEL_PROVIDER_NOT_CONFIGURED', 'Model provider is not configured')
  }
  return new OpenAiCompatibleProvider(config.LLM_API_KEY, config.LLM_BASE_URL, config.LLM_MODEL, config.LLM_TIMEOUT_MS, config.GENERATION_MODEL_MAX_TOKENS)
}
