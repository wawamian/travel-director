import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import type { AppConfig } from '../config.js'
import { withTransaction } from '../db/pool.js'
import { clearSessionCookie, requireUser } from '../lib/auth.js'
import { verifyPassword } from '../lib/crypto.js'
import { AppError } from '../lib/errors.js'

const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  confirmation: z.literal('DELETE ACCOUNT'),
}).strict()

export function registerAccountRoutes(app: FastifyInstance, pool: Pool, config: AppConfig) {
  app.delete('/api/account', async (request, reply) => {
    const input = deleteAccountSchema.parse(request.body)
    const user = await requireUser(pool, request)
    await withTransaction(pool, async (client) => {
      const result = await client.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1 FOR UPDATE',
        [user.id],
      )
      const account = result.rows[0]
      if (!account || !(await verifyPassword(input.currentPassword, account.password_hash))) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect')
      }
      await client.query('DELETE FROM trips WHERE owner_id = $1', [user.id])
      const deleted = await client.query('DELETE FROM users WHERE id = $1', [user.id])
      if (deleted.rowCount !== 1) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found')
    })
    clearSessionCookie(reply, config.COOKIE_SECURE)
    return { deleted: true }
  })
}
