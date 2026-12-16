import { ZodError } from 'zod'

export type ErrorDetails = Record<string, unknown> | undefined

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: ErrorDetails,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export function errorBody(code: string, message: string, details?: ErrorDetails) {
  return { error: { code, message, ...(details ? { details } : {}) } }
}

export function toPublicError(error: unknown) {
  if (error instanceof AppError) {
    return { statusCode: error.statusCode, body: errorBody(error.code, error.message, error.details) }
  }
  if (error instanceof ZodError) {
    return {
      statusCode: 400,
      body: errorBody('VALIDATION_ERROR', 'Request validation failed', {
        fields: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      }),
    }
  }
  return null
}
