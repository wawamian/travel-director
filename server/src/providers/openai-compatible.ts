import { z } from 'zod'
import { AppError } from '../lib/errors.js'
import { fetchJson } from './http.js'
import type { TravelModelProvider, TravelPlanPrompt } from './types.js'

const completionSchema = z.object({
  choices: z.array(z.object({
    message: z.object({ content: z.string() }).passthrough(),
  }).passthrough()).min(1),
}).passthrough()

export class OpenAiCompatibleProvider implements TravelModelProvider {
  readonly name = 'openai-compatible'
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly timeoutMs: number,
    private readonly maxTokens = 4000,
  ) {}

  async generateTravelPlan(input: TravelPlanPrompt): Promise<unknown> {
    const url = new URL(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`)
    const candidates = input.candidates.map((poi) => ({
      id: poi.id,
      name: poi.name,
      address: poi.address,
      longitude: poi.longitude,
      latitude: poi.latitude,
    }))
    const raw = await fetchJson(url, {
      method: 'POST',
      timeoutMs: this.timeoutMs,
      invalidResponseCode: 'MODEL_PROVIDER_INVALID_RESPONSE',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: {
        model: this.model,
        max_tokens: this.maxTokens,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: 'You create executable travel plan skeletons. Use only supplied candidate POI IDs. Never invent POIs, prices, opening hours, travel times, or reservations. Return JSON only.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              destination: input.destination,
              brief: input.brief,
              candidates,
              outputSchema: {
                plans: [{
                  id: 'plan-1', name: 'string', description: 'string',
                  days: [{ dayIndex: 1, theme: 'string', activities: [{ poiId: 'candidate-id', startTime: 'HH:mm', durationMinutes: 90 }] }],
                }],
              },
            }),
          },
        ],
      },
    })
    const parsed = completionSchema.safeParse(raw)
    if (!parsed.success) throw new AppError(502, 'MODEL_PROVIDER_INVALID_RESPONSE', 'Model provider returned an invalid response')
    const completion = parsed.data
    const content = completion.choices[0]?.message.content
    if (!content) throw new AppError(502, 'GENERATION_EMPTY', 'Model returned no plan')
    try {
      return JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ''))
    } catch {
      throw new AppError(502, 'GENERATION_INVALID_JSON', 'Model returned invalid plan JSON')
    }
  }
}
