import { buildApp } from './app.js'
import { loadConfig } from './config.js'
import { createPool } from './db/pool.js'
import { GenerationWorker } from './generation/worker.js'

const config = loadConfig()
const pool = createPool(config)
const app = await buildApp({ config, pool })
const worker = new GenerationWorker({ pool, config })
let closing = false

async function shutdown(signal: string) {
  if (closing) return
  closing = true
  app.log.info({ signal }, 'Shutting down')
  await worker.stop()
  await app.close()
  await pool.end()
  process.exitCode = 0
}

process.on('SIGINT', () => { void shutdown('SIGINT') })
process.on('SIGTERM', () => { void shutdown('SIGTERM') })

try {
  await app.listen({ host: config.HOST, port: config.PORT })
  if (config.GENERATION_WORKER_ENABLED) worker.start()
} catch {
  app.log.error('Could not start HTTP server')
  await worker.stop()
  await app.close()
  await pool.end()
  process.exitCode = 1
}
