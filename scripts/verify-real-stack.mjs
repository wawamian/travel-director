#!/usr/bin/env node

/**
 * travel-director real full-stack browser acceptance.
 *
 * The local AMap/OpenAI-compatible servers below are PROTOCOL FAKES. They only
 * prove that the browser, Fastify, persistent generation worker, PostgreSQL,
 * mail outbox, and export/progress APIs are connected correctly. They do not
 * validate real map quality, model quality, prices, routes, or travel safety.
 *
 * No production database or public schema is used. The caller supplies a local
 * disposable test database; this script creates and finally drops only its own
 * random schema. It never runs DROP DATABASE or clears the public schema.
 */

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, readdir, rm } from 'node:fs/promises'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(SCRIPT_DIR, '..')
const SERVER_ROOT = path.join(ROOT, 'server')
const ARTIFACTS = path.join(ROOT, 'artifacts')
const rootRequire = createRequire(path.join(ROOT, 'package.json'))
const serverRequire = createRequire(path.join(SERVER_ROOT, 'package.json'))
const MIGRATIONS = ['001_initial.sql', '002_email_verification.sql', '003_generation_jobs.sql', '004_account_lifecycle.sql']
const API_ORIGIN = 'http://127.0.0.1:3001'
const DEFAULT_TIMEOUT = 30_000
const AI_TIMEOUT = 120_000

const HELP = `
travel-director 真实全栈浏览器验收

用法：
  node scripts/verify-real-stack.mjs --self-check
  REAL_STACK_DATABASE_URL=... REAL_STACK_MAIL_OUTBOX=... node scripts/verify-real-stack.mjs

必需环境变量：
  REAL_STACK_DATABASE_URL   本机 PostgreSQL 一次性测试库 URL。数据库名必须包含
                            travel_director_test 或 _test；禁止远程主机。
  REAL_STACK_MAIL_OUTBOX    一次性 FILE 邮件输出根目录。脚本在其中创建并清理
                            自己的随机子目录，不读取其他邮件。

可选环境变量：
  REAL_STACK_ORIGIN         默认 http://127.0.0.1:4174，仅允许本机 HTTP origin。
  CHROME_PATH               本机 Chrome 可执行文件；未设置时尝试常见安装路径。
  REAL_STACK_DATABASE_SSL   true/false，默认 false。

前置条件：
  - 调用方已启动 PostgreSQL；脚本不会启动数据库。
  - server/dist 已构建，migrations 001-004 存在。
  - 根项目 Vite、playwright-core 和 server 的 pg 依赖已安装。
  - Fastify 使用 127.0.0.1:3001，Vite 使用 REAL_STACK_ORIGIN。

覆盖：邀请码注册 → FILE 邮件 fragment 验证并自动登录 → 新建泉州旅行 →
持久化 AI job、确定性 walking 路线与方案页 → 地理地图 PNG 代理及编辑示意 →
工作台费用/时间修改及云端保存 → API 复核 →
执行页已到达及 progress API → 浏览器导出 JSON 与敏感字段检查。

注意：fake AMap / OpenAI-compatible 上游只验证链路，不验证真实旅行内容。
脚本不访问外网，不启动或清理 PostgreSQL 服务，不 DROP DATABASE，不清 public。
`

const resources = {
  children: new Map(),
  servers: new Set(),
  logStreams: new Set(),
  browser: null,
  adminPool: null,
  appPool: null,
  schema: null,
  schemaDropped: false,
  mailDirectory: null,
  mailRoot: null,
  mailRemoved: false,
  screenshots: [],
  logs: {},
  cleanupErrors: [],
}
const redactionSecrets = []
const completedChecks = []
let activeConfig = null
let currentRunId = null

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function redact(value) {
  let text = String(value ?? '')
  for (const secret of redactionSecrets.filter(Boolean).sort((a, b) => b.length - a.length)) {
    text = text.split(secret).join('[REDACTED]')
  }
  return text
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[REDACTED_DATABASE_URL]')
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/TRIP-[A-Z0-9-]+/gi, '[REDACTED_INVITE]')
    .replace(/(token|password|inviteCode|DATABASE_URL)=([^\s&"']+)/gi, '$1=[REDACTED]')
    .slice(0, 2500)
}

function fail(message) {
  throw new Error(message)
}

function isLoopback(hostname) {
  const value = hostname.toLowerCase()
  return value === 'localhost' || value === '127.0.0.1' || value === '::1' || value === '[::1]'
}

function validateOrigin(raw = process.env.REAL_STACK_ORIGIN || 'http://127.0.0.1:4174') {
  let url
  try {
    url = new URL(raw)
  } catch {
    fail('REAL_STACK_ORIGIN must be a valid HTTP origin')
  }
  if (url.protocol !== 'http:' || !isLoopback(url.hostname)) {
    fail('REAL_STACK_ORIGIN must use http:// on localhost, 127.0.0.1, or ::1')
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    fail('REAL_STACK_ORIGIN must be an origin only, without credentials, path, query, or fragment')
  }
  return url.origin
}

function validateDatabaseUrl(raw) {
  if (!raw?.trim()) {
    fail('REAL_STACK_DATABASE_URL is required. Supply a running LOCAL disposable PostgreSQL database whose name contains travel_director_test or _test. Refusing to guess or use a production database.')
  }
  let url
  try {
    url = new URL(raw)
  } catch {
    fail('REAL_STACK_DATABASE_URL must be a valid PostgreSQL URL')
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    fail('REAL_STACK_DATABASE_URL must use postgresql:// or postgres://')
  }
  if (!isLoopback(url.hostname)) {
    fail('REAL_STACK_DATABASE_URL must use a local PostgreSQL host; remote hosts are always refused by this browser acceptance script')
  }
  if (url.searchParams.has('host') || url.searchParams.has('options')) {
    fail('REAL_STACK_DATABASE_URL must not override host or options through query parameters')
  }
  const segments = url.pathname.split('/').filter(Boolean)
  if (segments.length !== 1 || !segments[0]) fail('REAL_STACK_DATABASE_URL must name exactly one database')
  let databaseName
  try {
    databaseName = decodeURIComponent(segments[0])
  } catch {
    fail('REAL_STACK_DATABASE_URL contains an invalid database name')
  }
  const normalized = databaseName.toLowerCase()
  if (!normalized.includes('travel_director_test') && !normalized.includes('_test')) {
    fail('The database name must contain travel_director_test or _test; refusing a possible production database')
  }
  return { url: url.toString(), databaseName }
}

function schemaConnection(base, schema) {
  const url = new URL(base)
  url.searchParams.set('options', `-csearch_path=${schema},pg_catalog`)
  return url.toString()
}

function chromePath(required = true) {
  const configured = process.env.CHROME_PATH?.trim()
  const candidates = configured ? [configured] : process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  const found = candidates.find((candidate) => candidate && fs.existsSync(candidate))
  if (!found && required) fail('Chrome was not found; set CHROME_PATH to a local Chrome executable')
  return found ?? null
}

function staticCheck() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 24) fail(`Node.js 24+ is required by the server; current version is ${process.versions.node}`)
  const requiredFiles = [
    'server/dist/src/index.js',
    'server/dist/src/db/migrate.js',
    'server/dist/src/lib/crypto.js',
    'server/dist/src/providers/amap-walking.js',
    'server/dist/src/generation/routing.js',
    'server/dist/src/providers/amap-static.js',
    'server/dist/src/routes/map.js',
    'node_modules/vite/bin/vite.js',
    ...MIGRATIONS.map((name) => `server/migrations/${name}`),
  ]
  for (const relative of requiredFiles) {
    if (!fs.existsSync(path.join(ROOT, relative))) fail(`Missing required file: ${relative}; build the server and install dependencies first`)
  }
  rootRequire.resolve('playwright-core')
  serverRequire.resolve('pg')
  chromePath(true)
  return {
    node: process.versions.node,
    compiledServer: true,
    migrations: [...MIGRATIONS],
    vite: true,
    playwrightCore: true,
    pg: true,
    chrome: true,
  }
}

function runConfiguration() {
  const database = validateDatabaseUrl(process.env.REAL_STACK_DATABASE_URL)
  const rawMailRoot = process.env.REAL_STACK_MAIL_OUTBOX?.trim()
  if (!rawMailRoot) fail('REAL_STACK_MAIL_OUTBOX is required; provide a disposable FILE-mail output root directory')
  const mailRoot = path.resolve(rawMailRoot)
  if (mailRoot === path.parse(mailRoot).root) fail('REAL_STACK_MAIL_OUTBOX must not be a filesystem root')
  return {
    databaseUrl: database.url,
    databaseName: database.databaseName,
    mailRoot,
    origin: validateOrigin(),
  }
}

function loadPg() {
  return serverRequire('pg')
}

async function startFakeUpstream(name, handler) {
  const server = http.createServer((request, response) => {
    Promise.resolve(handler(request, response)).catch(() => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: 'fake upstream failure' }))
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') fail(`Unable to allocate a local port for ${name}`)
  const close = async () => {
    if (!server.listening) return
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(resolve))
  }
  resources.servers.add({ server, close })
  return { baseUrl: `http://127.0.0.1:${address.port}`, close }
}

async function readRequestJson(request) {
  let text = ''
  for await (const chunk of request) {
    text += chunk
    if (text.length > 1_000_000) fail('Fake upstream request body exceeded 1 MiB')
  }
  return JSON.parse(text || '{}')
}

async function startFakeProviders() {
  const fakePois = [
    { id: 'e2e-poi-kaiyuan', name: '验收地点·开元寺（模拟）', address: '泉州测试地址 A', location: '118.5860,24.9080' },
    { id: 'e2e-poi-weststreet', name: '验收地点·西街（模拟）', address: '泉州测试地址 B', location: '118.5900,24.9120' },
    { id: 'e2e-poi-tea', name: '验收地点·茶室（模拟）', address: '泉州测试地址 C', location: '118.5960,24.9160' },
    { id: 'e2e-poi-museum', name: '验收地点·展馆（模拟）', address: '泉州测试地址 D', location: '118.6020,24.9200' },
  ]
  const calls = { amap: 0, walking: 0, staticMap: 0, model: 0 }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z3k8AAAAASUVORK5CYII=', 'base64')
  const expectedKey = 'real-stack-protocol-fixture'

  const amap = await startFakeUpstream('AMap', async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    if (request.method === 'GET' && url.pathname === '/v3/staticmap') {
      const location = url.searchParams.get('location')?.split(',').map(Number)
      const markers = url.searchParams.get('markers') ?? ''
      const validLocation = location?.length === 2 && location.every(Number.isFinite)
      const validMarkers = ['1:', '2:', '3:'].every((label) => markers.includes(label)) && markers.startsWith('mid,0xE77E53,1:')
      const zoom = Number(url.searchParams.get('zoom'))
      if (url.searchParams.get('key') !== expectedKey || !validLocation || !validMarkers || url.searchParams.get('size') !== '750*560' || !Number.isInteger(zoom)) {
        response.writeHead(400, { 'content-type': 'text/plain' }).end('invalid static map fixture request')
        return
      }
      calls.staticMap += 1
      response.writeHead(200, { 'content-type': 'image/png', 'content-length': String(png.byteLength) })
      response.end(png)
      return
    }
    if (request.method === 'GET' && url.pathname === '/v3/direction/walking') {
      const coordinates = [url.searchParams.get('origin'), url.searchParams.get('destination')]
      const validCoordinates = coordinates.every((value) => {
        const parts = value?.split(',').map(Number)
        return parts?.length === 2 && parts.every(Number.isFinite)
      })
      if (url.searchParams.get('key') !== expectedKey || !validCoordinates) {
        response.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ status: '0' }))
        return
      }
      calls.walking += 1
      response.writeHead(200, { 'content-type': 'application/json;charset=utf-8' })
      response.end(JSON.stringify({
        status: '1',
        info: 'OK',
        route: { paths: [{ distance: '500', duration: '600' }] },
      }))
      return
    }
    if (request.method !== 'GET' || url.pathname !== '/v3/place/text') {
      response.writeHead(404).end()
      return
    }
    if (url.searchParams.get('key') !== expectedKey || url.searchParams.get('city') !== '泉州') {
      response.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ status: '0' }))
      return
    }
    calls.amap += 1
    response.writeHead(200, { 'content-type': 'application/json;charset=utf-8' })
    response.end(JSON.stringify({ status: '1', info: 'OK', pois: fakePois }))
  })

  const model = await startFakeUpstream('OpenAI-compatible', async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    if (request.method !== 'POST' || url.pathname !== '/chat/completions') {
      response.writeHead(404).end()
      return
    }
    if (request.headers.authorization !== `Bearer ${expectedKey}`) {
      response.writeHead(401).end()
      return
    }
    const body = await readRequestJson(request)
    const userMessage = body.messages?.find((message) => message.role === 'user')
    const prompt = JSON.parse(userMessage.content)
    const candidateIds = prompt.candidates.map((candidate) => candidate.id)
    if (candidateIds.length < 3 || body.response_format?.type !== 'json_object') fail('Model fixture received an incompatible request')
    const times = [['09:30', '12:30', '15:30'], ['10:00', '13:30', '16:30'], ['10:30', '14:00', '17:00']]
    const plans = times.map((dayTimes, planIndex) => ({
      id: `e2e-plan-${planIndex + 1}`,
      name: `真实链路验收方案 ${planIndex + 1}`,
      description: '固定协议 fixture：仅用于验证真实服务之间的数据链路。',
      days: [{
        dayIndex: 1,
        theme: '泉州全栈验收日',
        activities: candidateIds.slice(0, 3).map((poiId, index) => ({
          poiId,
          startTime: dayTimes[index],
          durationMinutes: 60 + index * 15,
        })),
      }],
    }))
    calls.model += 1
    response.writeHead(200, { 'content-type': 'application/json;charset=utf-8' })
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ plans }) } }] }))
  })
  return { amap, model, calls, expectedKey }
}

function spawnManaged(name, args, options) {
  const logPath = path.join(ARTIFACTS, `real-stack-${currentRunId}-${name}.log`)
  resources.logs[name] = logPath
  const stream = createWriteStream(logPath, { flags: 'a', mode: 0o600 })
  resources.logStreams.add(stream)
  const child = spawn(process.execPath, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
  })
  resources.children.set(child, { name, stream })
  child.stdout.on('data', (chunk) => stream.write(chunk))
  child.stderr.on('data', (chunk) => stream.write(chunk))
  child.once('error', (error) => stream.end(`Child process error: ${error.message}\n`))
  child.once('close', () => {
    stream.end()
    resources.logStreams.delete(stream)
  })
  return child
}

async function waitForChild(child, label) {
  const code = await new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(`${label} could not start`)))
    child.once('close', resolve)
  })
  if (code !== 0) fail(`${label} exited with code ${code ?? 'unknown'}; inspect the controlled log artifact`)
}

function childBaseEnvironment(config, schema) {
  return {
    NODE_ENV: 'development',
    LOG_LEVEL: 'warn',
    DATABASE_URL: schemaConnection(config.databaseUrl, schema),
    DATABASE_SSL: process.env.REAL_STACK_DATABASE_SSL ?? 'false',
    MIGRATIONS_DIR: path.join(SERVER_ROOT, 'migrations'),
    PUBLIC_APP_URL: config.origin,
    MAIL_PROVIDER: 'file',
    FILE_MAIL_OUTBOX: resources.mailDirectory,
    COOKIE_SECURE: 'false',
  }
}

async function waitForHttp(label, url, child, timeout = DEFAULT_TIMEOUT, frontend = false) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) fail(`${label} exited before becoming ready; inspect its controlled log artifact`)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1200) })
      if (response.ok) {
        if (!frontend || (await response.text()).includes('id="root"')) return
      }
    } catch {
      // Startup polling only; no external URL is contacted.
    }
    await delay(250)
  }
  fail(`${label} did not become ready within ${timeout} ms`)
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const closed = new Promise((resolve) => child.once('close', resolve))
  child.kill('SIGTERM')
  if (await Promise.race([closed.then(() => true), delay(4000).then(() => false)])) return
  child.kill('SIGKILL')
  await Promise.race([closed, delay(2000)])
}

async function createSchemaAndMigrate(config) {
  const { Pool } = loadPg()
  resources.adminPool = new Pool({
    connectionString: config.databaseUrl,
    max: 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 1000,
  })
  const actual = await resources.adminPool.query('SELECT current_database() AS database')
  if (actual.rows[0]?.database !== config.databaseName) fail('Connected database does not match the validated test database name')
  resources.schema = `td_e2e_${randomUUID().replaceAll('-', '')}`
  await resources.adminPool.query(`CREATE SCHEMA "${resources.schema}"`)
  const migration = spawnManaged('migrate', [path.join(SERVER_ROOT, 'dist/src/db/migrate.js')], {
    cwd: SERVER_ROOT,
    env: childBaseEnvironment(config, resources.schema),
  })
  await waitForChild(migration, 'Compiled migrations')
  resources.appPool = new Pool({
    connectionString: schemaConnection(config.databaseUrl, resources.schema),
    max: 4,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 1000,
  })
  const schemaCheck = await resources.appPool.query('SELECT current_schema() AS schema')
  if (schemaCheck.rows[0]?.schema !== resources.schema) fail('Schema isolation failed after migrations')
  const applied = await resources.appPool.query('SELECT name FROM schema_migrations ORDER BY name')
  assert.deepEqual(applied.rows.map((row) => row.name), MIGRATIONS)
  completedChecks.push('local test database validated; random schema and migrations 001-004 isolated')
}

async function insertInvite() {
  const { createInviteCode, hashInviteCode } = await import(pathToFileURL(path.join(SERVER_ROOT, 'dist/src/lib/crypto.js')).href)
  const code = createInviteCode()
  redactionSecrets.push(code)
  await resources.appPool.query(
    `INSERT INTO invite_codes (code_hash, label, max_uses, used_count, expires_at)
     VALUES ($1, 'disposable real-stack browser fixture', 1, 0, $2)`,
    [hashInviteCode(code), new Date(Date.now() + 60 * 60 * 1000)],
  )
  return code
}

async function waitForVerificationMail(email) {
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    let files = []
    try {
      files = await readdir(resources.mailDirectory)
    } catch {
      // The mailer creates the directory on first delivery.
    }
    for (const file of files.filter((name) => name.endsWith('.json')).sort().reverse()) {
      try {
        const message = JSON.parse(await readFile(path.join(resources.mailDirectory, file), 'utf8'))
        if (message.type === 'email-verification' && message.to?.toLowerCase() === email.toLowerCase()) {
          const verificationUrl = new URL(message.verificationUrl)
          if (verificationUrl.origin !== activeConfig.origin || verificationUrl.pathname !== '/verify-email') fail('Verification URL has an unexpected target')
          const fragment = new URLSearchParams(verificationUrl.hash.slice(1))
          if (!fragment.get('userId') || !fragment.get('token') || verificationUrl.search) fail('Verification URL is not the expected fragment-only link')
          redactionSecrets.push(fragment.get('token'), fragment.get('userId'), message.verificationUrl)
          return message.verificationUrl
        }
      } catch (error) {
        if (error instanceof SyntaxError) continue
        throw error
      }
    }
    await delay(200)
  }
  fail('No matching FILE verification email arrived within 20 seconds')
}

async function apiJson(request, method, apiPath, body) {
  const options = body === undefined ? {} : { data: body }
  const response = await request.fetch(`${API_ORIGIN}${apiPath}`, { method, ...options, timeout: 20_000 })
  if (!response.ok()) fail(`API ${method} ${apiPath} returned ${response.status()}`)
  return response.json()
}

async function pollApi(request, apiPath, predicate, timeout = DEFAULT_TIMEOUT) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    last = await apiJson(request, 'GET', apiPath)
    if (predicate(last)) return last
    await delay(300)
  }
  fail(`API condition was not met for ${apiPath} within ${timeout} ms`)
}

function assertDayRoutes(days, label) {
  if (!Array.isArray(days) || days.length === 0) fail(`${label} contains no days`)
  for (const day of days) {
    if (!Array.isArray(day.activities) || day.activities.length < 3) fail(`${label} does not contain the expected fixture activities`)
    const firstTravel = day.activities[0].travelFromPrevious
    if (firstTravel?.status !== 'not_applicable' || firstTravel.source !== 'system' || firstTravel.distanceMeters !== 0 || firstTravel.durationSeconds !== 0) {
      fail(`${label} has an invalid first-node travelFromPrevious marker`)
    }
    for (const activity of day.activities.slice(1)) {
      const travel = activity.travelFromPrevious
      if (travel?.status !== 'verified' || travel.source !== 'amap' || travel.distanceMeters !== 500 || travel.durationSeconds !== 600) {
        fail(`${label} is missing a verified deterministic AMap walking route`)
      }
    }
  }
}

function assertGeneratedPlanRoutes(plans) {
  if (!Array.isArray(plans) || plans.length !== 3) fail('Expected three routed generated plans')
  for (const plan of plans) {
    if (plan.routingStatus !== 'verified') fail('Generated plan routingStatus is not verified')
    assertDayRoutes(plan.days, 'generated plan days')
  }
}

function assertSafeTripExport(data, context) {
  const forbiddenKeys = /(password|token|secret|cookie|session|invite|authorization|database_url)/i
  const visit = (value) => {
    if (!value || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value)) {
      if (forbiddenKeys.test(key)) fail(`Trip export contains forbidden key ${key}`)
      visit(child)
    }
  }
  visit(data)
  const text = JSON.stringify(data)
  for (const forbidden of ['password_hash', 'token_hash', 'invite_codes', 'sessions', 'DATABASE_URL']) {
    if (text.includes(forbidden)) fail('Trip export contains sensitive storage data')
  }
  if (text.includes(context.email) || text.includes(context.password) || text.includes(context.inviteCode)) {
    fail('Trip export leaked test credentials or account email')
  }
  if (!Array.isArray(data.members) || data.members.some((member) => 'email' in member)) fail('Trip export exposed a member email')
  if (data.meta?.aiAssisted !== true || data.trip?.id !== context.tripId) fail('Trip export metadata or trip identity is invalid')
  if (!data.progress?.some((item) => item.activityId === context.activityId && item.completedAt)) fail('Trip export omitted completed execution progress')
  assertDayRoutes(data.trip.days, 'exported trip days')
}

async function runBrowser(config, inviteCode) {
  const { chromium } = rootRequire('playwright-core')
  const executablePath = chromePath(true)
  resources.browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--no-first-run'],
  })
  const context = await resources.browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  })
  const pageErrors = []
  await context.route('**/*', async (route) => {
    const raw = route.request().url()
    if (/^(data|blob|about):/.test(raw)) return route.continue()
    try {
      const url = new URL(raw)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && isLoopback(url.hostname)) return route.continue()
    } catch {
      // Fall through to a blocked non-local request.
    }
    return route.abort('blockedbyclient')
  })
  const page = await context.newPage()
  page.setDefaultTimeout(DEFAULT_TIMEOUT)
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('dialog', (dialog) => void dialog.accept())

  const email = `e2e-${currentRunId}@example.test`
  const password = `E2e-${randomBytes(24).toString('base64url')}-Password`
  redactionSecrets.push(email, password)

  await page.goto(`${config.origin}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '邀请码注册', exact: true }).click()
  await page.getByLabel('显示名称', { exact: true }).fill('全栈验收用户')
  await page.getByLabel('邮箱', { exact: true }).fill(email)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByLabel('邀请码', { exact: true }).fill(inviteCode)
  await page.getByRole('button', { name: '注册公测账号', exact: true }).click()
  await page.getByRole('heading', { name: '请验证你的邮箱。', exact: true }).waitFor()
  completedChecks.push('browser invitation registration reached the real pending-verification state')

  const verificationUrl = await waitForVerificationMail(email)
  await page.goto(verificationUrl, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: '我的旅程', exact: true }).waitFor()
  if (new URL(page.url()).hash) fail('Verification fragment was not removed after verification')
  completedChecks.push('FILE outbox fragment link verified email and established an authenticated browser session')

  const createdResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return response.request().method() === 'POST' && url.origin === API_ORIGIN && url.pathname === '/api/trips'
  })
  await page.getByRole('button', { name: '新建旅行', exact: true }).click()
  const createdResponse = await createdResponsePromise
  if (createdResponse.status() !== 201) fail(`Trip creation returned ${createdResponse.status()}`)
  const createdBody = await createdResponse.json()
  const tripId = createdBody.trip.id
  await page.getByRole('heading', { name: '泉州，为你生成的旅行方案。', exact: true }).waitFor({ timeout: AI_TIMEOUT })
  if (await page.locator('.plan-card').count() !== 3) fail('Expected three validated fake-protocol plans on the real plans page')
  const plansScreenshot = path.join(ARTIFACTS, `real-stack-${currentRunId}-plans.png`)
  await page.screenshot({ path: plansScreenshot, fullPage: true })
  resources.screenshots.push(plansScreenshot)

  const storedJobs = await resources.appPool.query(
    'SELECT id, status FROM generation_jobs WHERE trip_id = $1 ORDER BY created_at DESC LIMIT 1',
    [tripId],
  )
  if (storedJobs.rows[0]?.status !== 'succeeded') fail('Persistent generation job did not succeed in PostgreSQL')
  const job = await apiJson(context.request, 'GET', `/api/generation-jobs/${storedJobs.rows[0].id}`)
  if (job.job.status !== 'succeeded' || job.job.candidateCount !== 4 || job.job.planIds.length !== 3) fail('Generation job API result is incomplete')
  const generatedTrip = (await apiJson(context.request, 'GET', `/api/trips/${tripId}`)).trip
  assertGeneratedPlanRoutes(generatedTrip.plans)
  completedChecks.push('generated plans persisted first-node not_applicable and subsequent verified AMap walking metadata (500m/600s)')
  completedChecks.push('new Quanzhou trip waited for the persistent AI job and displayed validated real-protocol plans')

  await page.getByRole('button', { name: /进入导演工作台/ }).click()
  await page.locator('.director-workspace').waitFor()
  const geographicImage = page.locator('.geographic-map img')
  await geographicImage.waitFor({ timeout: 30_000 })
  await page.waitForFunction(() => {
    const image = document.querySelector('.geographic-map img')
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
  })
  const mapUrl = new URL(await geographicImage.getAttribute('src'), config.origin)
  if (mapUrl.pathname !== `/api/trips/${tripId}/map.png` || !mapUrl.searchParams.get('dayId') || !mapUrl.searchParams.get('revision')) {
    fail('Geographic map image URL does not match the authenticated map proxy contract')
  }
  completedChecks.push('workspace geographic map loaded a decoded PNG through map.png with dayId/revision; fake static map supplied only local bytes')
  await page.getByRole('button', { name: '编辑示意', exact: true }).click()
  await page.locator('.map-canvas-inner').waitFor()
  let selectedTrip = (await apiJson(context.request, 'GET', `/api/trips/${tripId}`)).trip
  assertDayRoutes(selectedTrip.days, 'selected trip days')
  const activityId = selectedTrip.days[0]?.activities[0]?.id
  if (!activityId) fail('Selected plan has no first activity')
  const previousRevision = selectedTrip.revision
  await page.locator('.inspector-fields input[type="time"]').fill('11:15')
  await page.locator('.cost-input input[type="number"]').fill('88')
  await page.locator('.saved-status.save-saved').waitFor({ timeout: 30_000 })
  selectedTrip = (await pollApi(context.request, `/api/trips/${tripId}`, (body) => {
    const activity = body.trip.days[0]?.activities[0]
    return body.trip.revision > previousRevision && activity?.time === '11:15' && activity?.costAmount === 88
  })).trip
  const persistedActivity = selectedTrip.days[0].activities[0]
  if (persistedActivity.costStatus !== 'estimated') fail('Cloud save did not preserve the edited cost status')
  assertDayRoutes(selectedTrip.days, 'cloud-saved trip days')
  const workspaceScreenshot = path.join(ARTIFACTS, `real-stack-${currentRunId}-workspace.png`)
  await page.screenshot({ path: workspaceScreenshot, fullPage: true })
  resources.screenshots.push(workspaceScreenshot)
  completedChecks.push('workspace time/cost edits reached 云端已保存; API confirmed edits and verified walking metadata persisted')

  await page.getByRole('button', { name: '进入执行模式', exact: true }).click()
  await page.locator('.next-scene-card').waitFor()
  const liveScreenshot = path.join(ARTIFACTS, `real-stack-${currentRunId}-live.png`)
  await page.screenshot({ path: liveScreenshot, fullPage: true })
  resources.screenshots.push(liveScreenshot)
  await page.getByRole('button', { name: '已到达', exact: true }).click()
  await pollApi(context.request, `/api/trips/${tripId}/progress`, (body) => body.progress.some((item) => item.activityId === activityId && item.completedAt))
  completedChecks.push('execution 已到达 advanced only after the API persisted personal trip progress')

  await page.goto(`${config.origin}/trips`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: '我的旅程', exact: true }).waitFor()
  const tripCard = page.locator('.trip-list-item').filter({ hasText: '泉州旅行' }).first()
  const downloadPromise = page.waitForEvent('download')
  await tripCard.getByRole('button', { name: '导出', exact: true }).click()
  const download = await downloadPromise
  const downloadPath = await download.path()
  if (!downloadPath) fail('Browser export did not produce a downloaded JSON file')
  const exported = JSON.parse(await readFile(downloadPath, 'utf8'))
  assertSafeTripExport(exported, { email, password, inviteCode, tripId, activityId })
  await download.delete()
  completedChecks.push('browser trip JSON export contained AI metadata, progress, and verified walking routes while excluding sensitive fields')

  if (pageErrors.length > 0) fail(`Browser page errors occurred: ${redact(pageErrors.join('; '))}`)
  completedChecks.push('no uncaught browser page errors; browser network routing blocked non-local requests')
}

async function cleanup() {
  if (resources.browser) {
    try { await resources.browser.close() } catch (error) { resources.cleanupErrors.push(redact(error.message)) }
    resources.browser = null
  }
  for (const child of [...resources.children.keys()].reverse()) {
    try { await stopChild(child) } catch (error) { resources.cleanupErrors.push(redact(error.message)) }
  }
  resources.children.clear()
  for (const entry of [...resources.servers].reverse()) {
    try { await entry.close() } catch (error) { resources.cleanupErrors.push(redact(error.message)) }
  }
  resources.servers.clear()
  if (resources.appPool) {
    try { await resources.appPool.end() } catch (error) { resources.cleanupErrors.push(redact(error.message)) }
    resources.appPool = null
  }
  if (resources.adminPool) {
    try {
      if (resources.schema) {
        await resources.adminPool.query(`DROP SCHEMA IF EXISTS "${resources.schema}" CASCADE`)
        resources.schemaDropped = true
      }
    } catch (error) {
      resources.cleanupErrors.push(`Own-schema cleanup failed: ${redact(error.message)}`)
    } finally {
      try { await resources.adminPool.end() } catch (error) { resources.cleanupErrors.push(redact(error.message)) }
      resources.adminPool = null
    }
  }
  for (const stream of resources.logStreams) {
    try { stream.end() } catch { /* best-effort stream cleanup */ }
  }
  resources.logStreams.clear()
  if (resources.mailDirectory) {
    try {
      const resolved = path.resolve(resources.mailDirectory)
      const expectedPrefix = `${path.resolve(resources.mailRoot)}${path.sep}`
      if (!resolved.startsWith(expectedPrefix) || !resolved.includes(currentRunId)) fail('Refusing to remove an unexpected mail directory')
      await rm(resolved, { recursive: true, force: true })
      resources.mailRemoved = true
    } catch (error) {
      resources.cleanupErrors.push(redact(error.message))
    }
  }
}

function publicLogPaths() {
  return Object.fromEntries(Object.entries(resources.logs).map(([name, value]) => [name, path.relative(ROOT, value)]))
}

async function selfCheck() {
  const dependencies = staticCheck()
  let database = 'not configured (no connection opened)'
  if (process.env.REAL_STACK_DATABASE_URL) {
    validateDatabaseUrl(process.env.REAL_STACK_DATABASE_URL)
    database = 'URL safety valid (no connection opened)'
  }
  const origin = validateOrigin()
  console.log(JSON.stringify({
    ok: true,
    mode: 'self-check',
    dependencies,
    database,
    origin,
    mailOutbox: process.env.REAL_STACK_MAIL_OUTBOX ? 'configured (not created)' : 'not configured',
    startedDatabase: false,
    startedServices: false,
  }, null, 2))
}

async function run() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP.trim())
    return
  }
  if (args.some((arg) => !['--self-check'].includes(arg))) fail(`Unknown argument. Use --help for usage.`)
  if (args.includes('--self-check')) {
    await selfCheck()
    return
  }

  staticCheck()
  activeConfig = runConfiguration()
  redactionSecrets.push(activeConfig.databaseUrl)
  currentRunId = randomUUID().replaceAll('-', '').slice(0, 16)
  await mkdir(ARTIFACTS, { recursive: true })
  await mkdir(activeConfig.mailRoot, { recursive: true })
  resources.mailRoot = activeConfig.mailRoot
  resources.mailDirectory = path.join(activeConfig.mailRoot, `real-stack-${currentRunId}`)
  await mkdir(resources.mailDirectory, { recursive: false, mode: 0o700 })

  let failure = null
  let fakeCalls = null
  try {
    await createSchemaAndMigrate(activeConfig)
    const inviteCode = await insertInvite()
    const providers = await startFakeProviders()
    fakeCalls = providers.calls
    const common = childBaseEnvironment(activeConfig, resources.schema)
    const api = spawnManaged('api', [path.join(SERVER_ROOT, 'dist/src/index.js')], {
      cwd: SERVER_ROOT,
      env: {
        ...common,
        HOST: '127.0.0.1',
        PORT: '3001',
        TRUST_PROXY: 'false',
        CORS_ORIGIN: activeConfig.origin,
        DB_POOL_MAX: '8',
        HTTP_TIMEOUT_MS: '5000',
        AMAP_WEB_SERVICE_KEY: providers.expectedKey,
        AMAP_API_BASE: providers.amap.baseUrl,
        LLM_API_KEY: providers.expectedKey,
        LLM_BASE_URL: providers.model.baseUrl,
        LLM_MODEL: 'real-stack-protocol-fixture',
        LLM_TIMEOUT_MS: '5000',
        GENERATION_USER_DAILY_LIMIT: '100',
        GENERATION_TRIP_HOURLY_LIMIT: '100',
        GENERATION_MODEL_MAX_TOKENS: '4000',
        GENERATION_WORKER_ENABLED: 'true',
        GENERATION_WORKER_CONCURRENCY: '1',
        GENERATION_WORKER_POLL_MS: '100',
        GENERATION_HEARTBEAT_MS: '1000',
        GENERATION_JOB_STALE_MS: '30000',
      },
    })
    await waitForHttp('Fastify health', `${API_ORIGIN}/api/health`, api)
    await waitForHttp('Fastify readiness', `${API_ORIGIN}/api/ready`, api)
    const vite = spawnManaged('vite', [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--host', new URL(activeConfig.origin).hostname, '--port', new URL(activeConfig.origin).port, '--strictPort'], {
      cwd: ROOT,
      env: {
        ...process.env,
        VITE_DEMO_ENABLED: 'false',
        VITE_API_BASE_URL: API_ORIGIN,
      },
    })
    await waitForHttp('Vite frontend', activeConfig.origin, vite, DEFAULT_TIMEOUT, true)
    completedChecks.push('real Fastify/worker and Vite started with local fake upstreams, FILE mail, correct CORS, and insecure cookies limited to local HTTP')
    await runBrowser(activeConfig, inviteCode)
    if (!fakeCalls.amap || !fakeCalls.walking || !fakeCalls.staticMap || !fakeCalls.model) fail('The flow did not call POI, walking-route, static-map, and model local protocol fixtures')
  } catch (error) {
    failure = error
  } finally {
    await cleanup()
  }

  const output = {
    ok: !failure && resources.cleanupErrors.length === 0,
    checks: completedChecks,
    fakeUpstreams: fakeCalls ? { amapRequests: fakeCalls.amap, walkingRouteRequests: fakeCalls.walking, staticMapRequests: fakeCalls.staticMap, openAiCompatibleRequests: fakeCalls.model, note: 'protocol fixtures only; not real travel-content validation' } : null,
    screenshots: resources.screenshots.map((file) => path.relative(ROOT, file)),
    logs: publicLogPaths(),
    cleanup: {
      ownSchemaDropped: resources.schemaDropped,
      mailOutboxRemoved: resources.mailRemoved,
      browserClosed: !resources.browser,
      childProcessesRemaining: resources.children.size,
      errors: resources.cleanupErrors.map(redact),
    },
  }
  if (failure) output.error = redact(failure.message)
  console.log(JSON.stringify(output, null, 2))
  if (failure || resources.cleanupErrors.length > 0) process.exitCode = 1
}

run().catch((error) => {
  console.log(JSON.stringify({ ok: false, error: redact(error.message), hint: 'Use --help for required environment and --self-check for static validation without opening PostgreSQL.' }, null, 2))
  process.exitCode = 1
})
