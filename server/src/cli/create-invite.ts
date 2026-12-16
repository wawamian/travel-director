import { loadConfig } from '../config.js'
import { createPool } from '../db/pool.js'
import { createInviteCode, hashInviteCode } from '../lib/crypto.js'

function parseArguments(args: string[]) {
  const options = { days: 7, uses: 1, label: null as string | null }
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index]
    const value = args[index + 1]
    if (!value) throw new Error('Missing option value')
    if (key === '--days') options.days = Number(value)
    else if (key === '--uses') options.uses = Number(value)
    else if (key === '--label') options.label = value.slice(0, 120)
    else throw new Error(`Unknown option: ${key}`)
    index += 1
  }
  if (!Number.isInteger(options.days) || options.days < 1 || options.days > 365) throw new Error('days must be 1-365')
  if (!Number.isInteger(options.uses) || options.uses < 1 || options.uses > 1000) throw new Error('uses must be 1-1000')
  return options
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const config = loadConfig()
  const pool = createPool(config)
  const code = createInviteCode()
  const expiresAt = new Date(Date.now() + options.days * 24 * 60 * 60 * 1000)
  try {
    await pool.query(
      `INSERT INTO invite_codes (code_hash, label, max_uses, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [hashInviteCode(code), options.label, options.uses, expiresAt],
    )
    console.log(`Invite code (shown once): ${code}`)
    console.log(`Expires at: ${expiresAt.toISOString()}; maximum uses: ${options.uses}`)
  } finally {
    await pool.end()
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error && !/password|token|postgres/i.test(error.message) ? error.message : 'Could not create invite code'
  console.error(message)
  process.exitCode = 1
})
