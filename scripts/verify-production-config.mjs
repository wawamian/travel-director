import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const checks = []
const check = (name, condition) => {
  assert.ok(condition, name)
  checks.push(name)
}

const dockerfile = read('deploy/Dockerfile.web')
check('Docker web requires an explicit demo build argument', dockerfile.includes('ARG VITE_DEMO_ENABLED\n') && dockerfile.includes('VITE_DEMO_ENABLED must be explicitly true or false'))
check('Docker web accepts public legal build arguments', ['VITE_OPERATOR_NAME', 'VITE_SUPPORT_EMAIL', 'VITE_MODEL_PROVIDER_NAME', 'VITE_MAP_PROVIDER_NAME', 'VITE_ICP_NUMBER'].every((key) => dockerfile.includes(`ARG ${key}`)))

for (const file of ['deploy/docker-compose.yml', 'deploy/docker-compose.managed-db.yml']) {
  const compose = read(file)
  check(`${file} defaults production demo mode off`, compose.includes('VITE_DEMO_ENABLED: "${VITE_DEMO_ENABLED:-false}"'))
  check(`${file} injects legal build arguments`, compose.includes('VITE_OPERATOR_NAME:') && compose.includes('VITE_ICP_NUMBER:'))
  check(`${file} configures real email verification`, compose.includes('PUBLIC_APP_URL:') && compose.includes('MAIL_PROVIDER:') && compose.includes('SMTP_PASSWORD:'))
  check(`${file} configures persistent generation quotas and worker`, compose.includes('GENERATION_USER_DAILY_LIMIT:') && compose.includes('GENERATION_TRIP_HOURLY_LIMIT:') && compose.includes('GENERATION_WORKER_CONCURRENCY:') && compose.includes('GENERATION_ROUTE_CONCURRENCY:'))
  const postgresSection = compose.split(/\n  postgres:\n/)[1]?.split(/\n  \w[\w-]*:\n/)[0]
  if (postgresSection) check(`${file} does not publish PostgreSQL`, !postgresSection.includes('ports:'))
  const apiSection = compose.split(/\n  api:\n/)[1]?.split(/\n  \w[\w-]*:\n/)[0]
  check(`${file} does not publish API directly`, apiSection && !apiSection.includes('ports:'))
}

const caddy = read('deploy/Caddyfile')
check('Caddy proxies same-origin API', caddy.includes('reverse_proxy api:3001'))
check('Caddy has SPA fallback', caddy.includes('try_files {path} /index.html'))
check('Caddy does not use a wildcard CSP', !caddy.includes('Content-Security-Policy') || !caddy.match(/Content-Security-Policy[^;\n]*\*/))

const example = read('deploy/.env.example')
check('Deployment example defaults demo off and SMTP on', example.includes('VITE_DEMO_ENABLED=false') && example.includes('MAIL_PROVIDER=smtp'))
for (const key of ['POSTGRES_PASSWORD', 'SMTP_PASSWORD', 'AMAP_WEB_SERVICE_KEY', 'LLM_API_KEY']) {
  const line = example.split('\n').find((candidate) => candidate.startsWith(`${key}=`))
  check(`Example ${key} is empty`, line === `${key}=`)
}

const ignored = read('.gitignore') + '\n' + read('deploy/.gitignore')
check('Deployment secrets and backups are ignored', ignored.includes('.env') && ignored.includes('*.dump') && ignored.includes('*.dump.sha256'))

console.log(JSON.stringify({ ok: true, checks: checks.length, details: checks }, null, 2))
