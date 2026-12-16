import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const baseURL = process.env.PROTOTYPE_URL || 'http://127.0.0.1:4173'
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
await mkdir('artifacts', { recursive: true })

const browser = await chromium.launch({ executablePath: chromePath, headless: true })
const errors = []
const results = []

async function verifyDesktop() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(`desktop: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`desktop console: ${message.text()}`)
  })

  await page.goto(baseURL, { waitUntil: 'networkidle' })
  assert.match(await page.title(), /旅行导演/)
  await page.getByRole('heading', { name: /把模糊的向往/ }).waitFor()
  await page.screenshot({ path: 'artifacts/home-desktop.png', fullPage: true })
  results.push('首页加载与需求输入')

  await page.getByRole('button', { name: '隐私政策', exact: true }).click()
  await page.getByRole('heading', { name: /你的旅程，默认只属于你/ }).waitFor()
  await page.locator('.legal-config-warning').waitFor()
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await page.getByRole('button', { name: '用户协议', exact: true }).click()
  await page.getByRole('heading', { name: /把建议当作参考/ }).waitFor()
  await page.getByRole('button', { name: '返回', exact: true }).click()
  results.push('法律页面与预发布配置提示')

  await page.getByRole('button', { name: /生成旅行剧本/ }).click()
  await page.getByRole('heading', { name: '泉州，三种打开方式。' }).waitFor({ timeout: 7000 })
  await page.screenshot({ path: 'artifacts/plans-desktop.png', fullPage: true })
  results.push('生成动画与三方案选择')

  await page.getByRole('button', { name: /进入导演工作台/ }).click()
  await page.locator('.director-workspace').waitFor()
  assert.match(await page.locator('.summary-metric').first().innerText(), /1,810/)
  await page.screenshot({ path: 'artifacts/workspace-desktop.png', fullPage: true })
  results.push('工作台与初始预算')

  await page.getByRole('button', { name: '餐饮', exact: true }).click()
  assert.equal(await page.locator('.map-marker').count(), 2)
  await page.getByRole('button', { name: '全部', exact: true }).click()
  assert.equal(await page.locator('.map-marker').count(), 5)
  results.push('地图分类筛选')

  await page.getByRole('button', { name: '想省钱' }).click()
  await page.getByText('每人可少花 ¥35', { exact: true }).waitFor()
  assert.match(await page.locator('.summary-metric').first().innerText(), /1,775/)
  results.push('预算重排与金额联动')

  await page.locator('.itinerary-card').filter({ hasText: '天台咖啡' }).click()
  await page.getByRole('button', { name: '换一个选择' }).click()
  await page.locator('.inspector-content h2').getByText('巷里茶室 · 闽南茶饮', { exact: true }).waitFor()
  results.push('节点替换与备选保留')

  await page.getByRole('button', { name: /分享协作/ }).click()
  await page.getByRole('dialog', { name: '邀请朋友，一起导演' }).waitFor()
  await page.getByRole('button', { name: '关闭弹窗' }).click()
  results.push('协作分享弹窗')

  await page.getByRole('button', { name: /进入执行模式/ }).click()
  await page.locator('.next-scene-card').waitFor()
  await page.screenshot({ path: 'artifacts/live-desktop.png', fullPage: true })
  await page.getByRole('button', { name: '已到达' }).click()
  await page.locator('.next-scene-card h1').getByText('独立书店与旧物小店', { exact: true }).waitFor()
  results.push('执行模式与完成下一站')

  await page.locator('.live-bottom-nav button').nth(2).click()
  await page.locator('.budget-hero').waitFor()
  assert.match(await page.locator('.budget-hero').innerText(), /1,768/)
  results.push('执行预算与修改结果同步')
  await context.close()
}

async function verifyMobile() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(`mobile: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`mobile console: ${message.text()}`)
  })

  await page.goto(baseURL, { waitUntil: 'networkidle' })
  await page.screenshot({ path: 'artifacts/home-mobile.png', fullPage: true })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  assert.equal(overflow, false, '手机首页不应横向溢出')
  results.push('手机首页无横向溢出')

  await page.getByRole('button', { name: '查看演示' }).click()
  await page.locator('.director-workspace').waitFor()
  await page.screenshot({ path: 'artifacts/workspace-mobile.png', fullPage: true })
  results.push('手机工作台响应式布局')

  await page.getByRole('button', { name: /进入执行模式/ }).click()
  await page.locator('.next-scene-card').waitFor()
  assert.equal(await page.locator('.live-desktop-aside').isVisible(), false, '手机执行模式应直接显示执行界面')
  await page.screenshot({ path: 'artifacts/live-mobile.png', fullPage: true })
  const liveOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  assert.equal(liveOverflow, false, '手机执行模式不应横向溢出')
  results.push('手机执行模式无横向溢出')
  await context.close()
}

async function verifyAccountPages() {
  const authContext = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const authPage = await authContext.newPage()
  await authPage.route('**/api/auth/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'No session' } }) }))
  await authPage.goto(baseURL, { waitUntil: 'networkidle' })
  await authPage.getByRole('button', { name: '账号登录或我的旅程' }).click()
  await authPage.getByRole('heading', { name: '欢迎回来，继续导演旅程。' }).waitFor()
  await authPage.getByRole('button', { name: '邀请码注册' }).click()
  await authPage.getByRole('button', { name: '注册公测账号' }).click()
  await authPage.getByText('请先检查标出的输入项。', { exact: true }).waitFor()
  await authPage.getByLabel('显示名称').fill('测试用户')
  await authPage.getByLabel('邮箱', { exact: true }).fill('test@example.com')
  await authPage.getByLabel('密码', { exact: true }).fill('short')
  await authPage.getByLabel('邀请码').fill('test-invite-code')
  await authPage.getByRole('button', { name: '注册公测账号' }).click()
  await authPage.getByText('密码至少需要 12 个字符。', { exact: true }).waitFor()
  await authPage.screenshot({ path: 'artifacts/auth-desktop.png', fullPage: true })
  results.push('登录与邀请码注册校验')
  await authContext.close()

  const tripsContext = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const tripsPage = await tripsContext.newPage()
  await tripsPage.route('**/api/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'test-user', email: 'test@example.com', displayName: '测试用户' } }) }))
  await tripsPage.route('**/api/trips', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ trips: [] }) }))
  await tripsPage.goto(baseURL, { waitUntil: 'networkidle' })
  await tripsPage.getByRole('button', { name: '账号登录或我的旅程' }).click()
  await tripsPage.getByRole('heading', { name: '你的第一份旅行剧本，从这里开始。' }).waitFor()
  await tripsPage.screenshot({ path: 'artifacts/trips-empty-desktop.png', fullPage: true })
  results.push('云端行程空状态与会话恢复')
  await tripsContext.close()

  const verifyContext = await browser.newContext({ viewport: { width: 1100, height: 800 } })
  const verifyPage = await verifyContext.newPage()
  let verificationBody = null
  await verifyPage.route('**/api/auth/verify-email', async (route) => {
    verificationBody = route.request().postDataJSON()
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'test-user', email: 'test@example.com', displayName: '测试用户' } }) })
  })
  await verifyPage.route('**/api/trips', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ trips: [] }) }))
  await verifyPage.goto(baseURL, { waitUntil: 'networkidle' })
  await verifyPage.evaluate(() => {
    window.history.pushState({}, '', '/verify-email#userId=test-user&token=one-time-token')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await verifyPage.getByRole('heading', { name: '你的第一份旅行剧本，从这里开始。' }).waitFor()
  assert.deepEqual(verificationBody, { userId: 'test-user', token: 'one-time-token' })
  results.push('邮箱验证链接与自动会话')
  await verifyContext.close()
}

try {
  await verifyDesktop()
  await verifyMobile()
  await verifyAccountPages()
  assert.deepEqual(errors, [], `浏览器错误：${errors.join('\n')}`)
  console.log(JSON.stringify({ ok: true, url: baseURL, checks: results, screenshots: 9, browserErrors: errors }, null, 2))
} catch (error) {
  console.error(JSON.stringify({ ok: false, completedChecks: results, browserErrors: errors, error: error.message }, null, 2))
  process.exitCode = 1
} finally {
  await browser.close()
}
