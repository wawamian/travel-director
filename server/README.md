# 旅行导演 Server

中国大陆邀请制 MVP 的后端基础：Node 22+、Fastify、TypeScript、PostgreSQL、Zod 和 REST API。默认监听 `0.0.0.0:3001`，所有业务路由统一使用 `/api/*`，适合前端/Caddy 同源反向代理。

## 已实现

- 邮箱 + 密码 + 邀请码注册；注册后必须完成邮箱验证，才创建正式会话
- SMTP 邮件与开发 file outbox；验证 token 只保存哈希，原始 token 仅出现在邮件/本地 outbox
- scrypt 加盐密码哈希；数据库不保存明文密码、原始 session token 或原始邀请码
- HttpOnly / SameSite=Lax Cookie，生产环境默认 Secure
- 登录、注册及全局请求限流
- 行程 CRUD、方案选择、成员邀请/移除/角色、投票和增量事件轮询
- owner/editor/voter/viewer 权限；所有行程写操作要求 `expectedRevision`
- 事务、行锁、条件更新和 `trip_events`，防止并发覆盖
- 高德 Web 服务 POI provider、OpenAI-compatible model provider
- 真实 POI 白名单、模型 JSON Schema 和重复节点校验
- 健康检查、统一公开错误结构、敏感请求头/字段日志脱敏
- 所有 `/api` 写请求显式校验 Origin/Referer 白名单，不仅依赖 CORS 或 SameSite
- provider 上游 JSON 边界校验及生产上游 HTTPS 强制要求
- PostgreSQL 持久化生成任务、同 trip+key 幂等、原子用户/行程配额
- DB worker 有限并发、SKIP LOCKED claim、lease/heartbeat、重启 queued/stale 恢复
- AMap walking 真实路线、坐标对缓存、限并发交通查询和确定性时间轴排程
- 节点人工核实字段、confirmed 完整性门槛及修改 days 自动退回 planning

## 1. 环境准备

- Node.js 24（CI、Docker 与现场测试版本）
- pnpm 11
- PostgreSQL 15+

创建数据库后，复制环境模板：

```bash
cp .env.example .env
```

Windows PowerShell：

```powershell
Copy-Item .env.example .env
```

在 `.env` 中填写自己的 `DATABASE_URL`，例如本地开发：

```text
postgresql://postgres:<你的本地密码>@127.0.0.1:5432/travel_director
```

不要把 `.env` 提交到 Git。`.env.example` 不包含真实密钥。

## 2. 安装、构建与迁移

```bash
pnpm install
pnpm build
pnpm migrate
```

仓库内的 `pnpm-workspace.yaml` 与 `.npmrc` 使用 hoisted 依赖布局，避免 Windows junction 环境下 Fastify CommonJS 嵌套依赖解析问题；Docker 构建也会复制这些配置。

**每次数据库结构有更新时，都先构建再执行 `pnpm migrate`。**迁移文件位于 `migrations/`，已应用的文件记录在 `schema_migrations`。命令需在 `server/` 目录执行；也可用 `MIGRATIONS_DIR` 指定迁移目录。

初始迁移创建：

- `users`
- `sessions`
- `invite_codes`
- `trips`
- `trip_members`
- `trip_events`
- `trip_votes`

初始迁移创建上述基础表；`002_email_verification.sql` 另外添加 `users.email_verified_at` 和 `email_verification_tokens`，不会改写已经应用的 `001_initial.sql`。已有账号不会被自动视为已验证，需要通过 resend 获取验证邮件。`003_generation_jobs.sql` 添加持久化生成任务，仅保存必要输入、状态、结果摘要和 lease，不复制完整 brief/plans。`004_account_lifecycle.sql` 添加一次性密码重置 token 与个人 `trip_progress`。

## 3. 创建邀请码

先完成数据库迁移，然后运行：

```bash
pnpm invite:create --days 7 --uses 1 --label "首批邀请测试"
```

- `--days`：有效天数，默认 7，范围 1–365
- `--uses`：最大使用次数，默认 1，范围 1–1000
- `--label`：可选运营备注，不会提供给注册接口

原始邀请码只在 CLI 输出一次；数据库只保存标准化后的 SHA-256 哈希。邀请码默认有过期时间和使用次数限制。

## 4. 启动

### 开发模式

```bash
pnpm dev
```

开发脚本先编译，然后并行监听 TypeScript 和编译后的 Node 服务。源码变化会重新编译并重启服务。

开发默认 `MAIL_PROVIDER=file`，验证邮件写入 `.mail-outbox/`，不会连接 SMTP 或输出 token 到 console。Outbox 含真实原始验证 token，仅可用于本地开发，已加入 Git 忽略；请限制访问并及时清理。生产配置禁止使用 file provider。

### 生产模式

```bash
pnpm build
pnpm migrate
pnpm start
```

默认地址：

```text
http://127.0.0.1:3001/api/health
```

### Docker

```bash
docker build -t travel-director-server .
```

迁移（确保容器中的 `DATABASE_URL` 能访问数据库）：

```bash
docker run --rm --env-file .env travel-director-server pnpm migrate
```

启动：

```bash
docker run --rm --env-file .env -p 3001:3001 travel-director-server
```

镜像构建阶段会运行 TypeScript 构建和单元测试，再以非 root 用户运行。默认主进程同时启动内嵌生成 worker；单进程 MVP 不需要额外内存队列。多副本部署时每个进程的 worker 并发分别受配置限制，应据此设置更小的单进程值。

## 5. Caddy / 同源部署

生产推荐前端与 API 同源，Caddy 将 `/api/*` 原样转发到本服务：

```caddyfile
example.com {
  reverse_proxy /api/* travel-director-server:3001
  reverse_proxy /* travel-director-web:80
}
```

生产环境至少设置：

```text
NODE_ENV=production
COOKIE_SECURE=true
TRUST_PROXY=true
CORS_ORIGIN=
PUBLIC_APP_URL=https://travel.example.com
MAIL_PROVIDER=smtp
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<your-smtp-user>
SMTP_PASSWORD=<your-smtp-password>
SMTP_FROM=Travel Director <mail@example.com>
```

只有代理正确设置且受信任时才启用 `TRUST_PROXY`。生产启动强制要求完整 SMTP 配置和 HTTPS `PUBLIC_APP_URL`，缺少时直接拒绝启动，不会退化为 console 或 file 泄露 token。同源部署保持 `CORS_ORIGIN` 为空；如果前后端确实跨域，再配置精确的逗号分隔来源白名单，不能使用任意来源 + credentials。

### 写请求 Origin/Referer 防护

所有 `/api` 的 POST/PUT/PATCH/DELETE 等非 GET/HEAD/OPTIONS 请求都会检查 `Origin` 和 `Referer`：白名单由 `PUBLIC_APP_URL` 与 `CORS_ORIGINS` 的 origin 部分推导。`null`、空值或不匹配返回 403 `ORIGIN_FORBIDDEN`，不会记录原始敏感值。生产环境两个头都缺失也会拒绝；development/test 仅对 app.inject 等无头测试豁免，但显式提供非法值仍会拒绝。

非浏览器客户端在生产调用写接口时也必须发送正确的 `Origin` 或 `Referer`，例如 `Origin: https://travel.example.com`。未来如需独立服务间凭证，应设计单独的认证机制，不能通过关闭此检查解决。CORS 和 SameSite Cookie 仍保留，但不作为唯一 CSRF 防护。

## 6. 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `NODE_ENV` | `development` | development/test/production |
| `HOST` | `0.0.0.0` | HTTP 监听地址 |
| `PORT` | `3001` | HTTP 端口 |
| `LOG_LEVEL` | `info` | 日志级别 |
| `TRUST_PROXY` | `false` | 是否信任代理 IP 头 |
| `DATABASE_URL` | 无，必填 | PostgreSQL 连接 URL |
| `DATABASE_SSL` | `false` | 是否启用校验证书的 TLS |
| `DB_POOL_MAX` | `10` | 连接池上限 |
| `MIGRATIONS_DIR` | `migrations` | SQL 迁移目录 |
| `SESSION_TTL_DAYS` | `14` | 会话有效天数 |
| `EMAIL_VERIFICATION_TTL_HOURS` | `24` | 邮箱验证 token 有效小时数，1–168 |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | 密码重置 token 有效分钟数，5–180 |
| `PUBLIC_APP_URL` | 开发为 localhost | 邮件验证链接的公开前端 origin；生产必须 HTTPS |
| `MAIL_PROVIDER` | 开发 file / 生产 smtp | 生产只允许 smtp |
| `FILE_MAIL_OUTBOX` | `.mail-outbox` | 开发邮件 outbox 目录 |
| `SMTP_HOST` | 空 | SMTP 主机；SMTP 模式必填 |
| `SMTP_PORT` | `587` | SMTP 端口 |
| `SMTP_SECURE` | `false` | 是否使用直接 TLS，通常 465 为 true |
| `SMTP_USER` | 空 | SMTP 用户；SMTP 模式必填 |
| `SMTP_PASSWORD` | 空 | SMTP 密码；SMTP 模式必填 |
| `SMTP_FROM` | 空 | 发件人地址；SMTP 模式必填 |
| `COOKIE_SECURE` | 生产为 true | 是否仅 HTTPS 发送 Cookie |
| `CORS_ORIGIN` | 空 | 精确跨域来源白名单，逗号分隔 |
| `HTTP_TIMEOUT_MS` | `10000` | 地图 HTTP 超时 |
| `AMAP_WEB_SERVICE_KEY` | 空 | 高德 Web 服务密钥 |
| `AMAP_API_BASE` | 高德地址 | 地图 API base URL |
| `LLM_API_KEY` | 空 | 模型服务密钥 |
| `LLM_BASE_URL` | 空 | 包含 `/v1` 的 OpenAI-compatible base URL |
| `LLM_MODEL` | 空 | 模型名称 |
| `LLM_TIMEOUT_MS` | `30000` | 模型 HTTP 超时 |
| `GENERATION_USER_DAILY_LIMIT` | `5` | 每用户 24 小时新任务配额，默认安全小值 |
| `GENERATION_TRIP_HOURLY_LIMIT` | `3` | 每行程 1 小时新任务配额 |
| `GENERATION_MODEL_MAX_TOKENS` | `4000` | OpenAI-compatible `max_tokens` 上限 |
| `GENERATION_ROUTE_CONCURRENCY` | `3` | 每个 job 内不同坐标对的 walking 路线查询并发上限 |
| `GENERATION_WORKER_ENABLED` | `true` | 主进程是否启动内嵌 DB worker |
| `GENERATION_WORKER_CONCURRENCY` | `2` | 单进程全局执行任务并发上限 |
| `GENERATION_WORKER_POLL_MS` | `1000` | queued/stale 任务轮询间隔 |
| `GENERATION_HEARTBEAT_MS` | `15000` | running lease 心跳间隔 |
| `GENERATION_JOB_STALE_MS` | `120000` | running 心跳多久后可被其他 worker 恢复 |

未配置地图或模型时，生成接口分别返回 503 `MAP_PROVIDER_NOT_CONFIGURED` 或 `MODEL_PROVIDER_NOT_CONFIGURED`。不会使用演示 POI 或演示行程降级。生产环境 `AMAP_API_BASE` 与配置后的 `LLM_BASE_URL` 必须 HTTPS；本地 development/test 可使用 HTTP。上游 envelope 不符合 schema 或返回非法 JSON 时，分别返回 502 `MAP_PROVIDER_INVALID_RESPONSE` / `MODEL_PROVIDER_INVALID_RESPONSE`，不会误当作客户端 400。Walking 路线使用官方 `/v3/direction/walking`，路线错误统一为 502/504 `MAP_ROUTE_*`，不会泄露 key。生产保存生成结果前必须完成所需路线的 verified 校验，不能默认把交通时间视为 0。

## 7. API 摘要

### 认证

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | 创建未验证用户并消费邀请码，返回 202，不建立会话 |
| POST | `/api/auth/verify-email` | `{ userId, token }` 原子核销，成功返回用户并创建会话 |
| POST | `/api/auth/resend-verification` | 限流重发，始终返回 202 `{ "accepted": true }` |
| POST | `/api/auth/forgot-password` | 统一 202 防枚举，限流发送一次性重置邮件 |
| POST | `/api/auth/reset-password` | 原子核销、更新密码并撤销全部 session，不自动登录 |
| POST | `/api/auth/login` | 已验证邮箱 + 密码，写会话 Cookie |
| POST | `/api/auth/logout` | 删除当前会话并清 Cookie，返回 `{ "ok": true }` |
| GET | `/api/auth/me` | 当前用户 |

注册密码长度 12–128，显示名必填且最多 40 字。注册成功响应为 202 `{ "verificationRequired": true, "email": "person@example.com" }`，不会返回 session Cookie。邮件链接格式为 `PUBLIC_APP_URL/verify-email#userId=...&token=...`。密码重置链接为 `PUBLIC_APP_URL/reset-password#userId=...&token=...`。token 位于 fragment，不进入 HTTP query、反向代理访问日志或 Referer；前端需解析 hash。

邮件在数据库事务提交后发送。注册邮件失败返回 502 `EMAIL_DELIVERY_FAILED`，用户和邀请码消费保留，但仍未验证且没有会话，可调用 resend。为避免邮箱枚举，resend 对不存在、已验证和投递失败均保持 202 `{ "accepted": true }`；投递失败只记录不含邮箱/token 的内部事件。

正确密码但未验证的登录返回 403 `EMAIL_NOT_VERIFIED`；错误密码仍统一返回 `INVALID_CREDENTIALS`。验证 token 错误、过期或重复使用统一返回 400 `VERIFICATION_TOKEN_INVALID`。

Forgot password 对存在、不存在及投递失败均返回 202 `{ "accepted": true }`，避免邮箱枚举。Reset 请求体为 `{ userId, token, newPassword }`，新密码 12–128 位；token 错误、过期或重复使用返回 400 `RESET_TOKEN_INVALID`。成功返回 `{ "ok": true }`，删除该用户全部 session、清当前 Cookie，但不创建新会话。

### 行程与生成

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/trips` | 登录用户 | 创建行程及 owner 成员 |
| GET | `/api/trips` | 成员 | 当前用户行程列表 |
| GET | `/api/trips/:id` | 所有成员 | 行程详情 |
| PATCH | `/api/trips/:id` | owner/editor | 更新 title/status/brief/days |
| POST | `/api/trips/:id/plan-selection` | owner/editor | 选择方案并应用其 days |
| POST | `/api/trips/:id/generate` | owner/editor | 创建持久化生成任务，202 返回 job |
| GET | `/api/generation-jobs/:jobId` | 当前 trip 成员 | 查询状态、planIds、revision、candidateCount 和公开 error |
| GET | `/api/trips/:id/export` | 当前成员 | 导出可读 trip、成员 displayName/role、votes 和本人 progress |
| GET | `/api/trips/:id/map.png?dayId=...&revision=...` | 当前成员 | 代理所选 day 的真实坐标 AMap staticmap PNG |
| DELETE | `/api/trips/:id` | owner | `{ expectedRevision, confirmation: "DELETE" }` 硬删除及全部级联数据 |
| GET | `/api/trips/:id/events?afterId=0&limit=100` | 所有成员 | 增量事件轮询 |

### 持久化 AI 生成任务

`POST /api/trips/:id/generate` 请求体：

```json
{
  "expectedRevision": 1,
  "destination": "泉州",
  "keywords": ["古城", "小吃"],
  "idempotencyKey": "client-generated-unique-key"
}
```

`idempotencyKey` 为 8–128 位字母、数字、点、下划线、冒号或短横线。接口只创建 PostgreSQL job，返回 202 和 Location，不在请求内调用地图/模型。相同 trip+key 的顺序或并发重试返回原 job；前端超时后必须用同 key 查询/重试，不能换 key 重复生成。失败 job 同 key 也保持原结果，需要明确新建任务时才使用新 key。

```json
{
  "job": {
    "id": "uuid",
    "status": "queued",
    "expectedRevision": 1,
    "planIds": [],
    "revision": null,
    "candidateCount": null,
    "error": null
  }
}
```

前端通过 `GET /api/generation-jobs/:jobId` 轮询 queued/running/succeeded/failed。任何当前 trip 成员可读取，非成员返回 404。成功时 plans 只写入 trip，并增加 revision、写 `plans.generated` 事件；job 仅保存 planIds/resultRevision/candidateCount/errorCode，不复制完整 brief 或 plans。失败仅暴露公开 error code。

每用户 24h、每 trip 1h 配额在事务内原子检查，所有新 job（包括失败）都计入；超限返回 429 `GENERATION_QUOTA_EXCEEDED`，details.scope 为 user 或 trip。幂等 replay 不消耗新配额。

内嵌 worker 使用 `FOR UPDATE SKIP LOCKED` claim，单进程并发由配置限制。每次 claim 写唯一 lease，running 期间 heartbeat；queued 在重启后可立即领取，超时 running 会被新 lease 恢复。外部调用在事务外，最终成功写入前再次锁定 job/trip，并检查 lease、成员权限和 expectedRevision，旧 worker 无法覆盖新 lease 的结果。当前未实现生成任务取消；`GENERATION_WORKER_ENABLED=false` 时任务会持续排队，直到启用 worker。Trip/account 硬删除会级联删除相关 jobs；worker 最终按 trip→job 顺序加锁并条件更新，已删除数据不会被迟到的模型结果复活。

### 交通感知排程与人工确认

模型结构校验后、落库前，worker 会对每个 plan/day 的相邻真实 POI 查询 walking 路线。相同坐标对在同一批三方案中共享缓存，不同坐标对按 `GENERATION_ROUTE_CONCURRENCY` 限并发。外部路线调用仍在事务外，最终 lease/权限/revision 检查不变。

后续活动开始时间确定性取 `max(模型开始时间, 上一活动实际结束时间 + ceil(步行秒数/60))`，保留 duration 和锁定项；需要移动的锁定项、超过午夜或不可行安排返回 job 失败 `GENERATION_ROUTE_CONFLICT`，不保存 plans。模型原始重叠不再提前阻断，而是在该阶段统一消解；原始活动自身超过午夜仍属非法输入。

生成节点新增字段：

```json
{
  "time": "11:10",
  "travelFromPrevious": {
    "distanceMeters": 500,
    "durationSeconds": 600,
    "source": "amap",
    "status": "verified"
  },
  "verificationStatus": "unverified",
  "openingHoursText": "人工核实后填写",
  "verificationSource": "人工核实来源"
}
```

每 day 第一节点 travel 为 `system/not_applicable`。Plan 另有 `scheduleAdjusted`、`routingStatus`、`adjustedActivityIds`，前端可提示发生过的顺延。测试显式使用 `test/unverified`，生产禁止该绕过。真实 POI/未知费用保持不变；模型和路线 provider 不会自动把 `verificationStatus` 标为 verified。

PATCH status 改为 confirmed 时，服务端检查所选 days：所有 activity 必须人工 verified；相邻真实地图生成节点必须具有 verified walking route，首节点和无 poiId 的自定义节点可豁免。缺失返回 409 `TRIP_VERIFICATION_INCOMPLETE`，details 包含 `missingActivityVerifications`、`missingRouteVerifications`、`missingCount`。已 confirmed 行程 PATCH days 时，除非同请求重新通过 confirmed 校验，否则自动回到 planning。

### 真实地理静态图代理

`GET /api/trips/:id/map.png?dayId=...&revision=...` 仅当前 trip 成员可访问。`dayId` 必须精确匹配所选 days 中的一天；可选 `revision` 为正整数，仅作为前端缓存 key，不改变业务结果。服务端筛选该 day 的有效经纬度，按 activity 原 position 生成有序 markers，并根据坐标边界确定性计算 center/zoom，尺寸为 `750*560`。

服务端复用 `AMAP_WEB_SERVICE_KEY`、`AMAP_API_BASE`、`HTTP_TIMEOUT_MS` 请求官方 `/v3/staticmap`；上游 key/URL 不返回客户端或写入日志。仅接受有效 `image/png`，校验 PNG 签名、Content-Length 与流式 5MB 上限，返回 `Cache-Control: private, max-age=60`。

无有效坐标返回 422 `MAP_NO_COORDINATES`，绝不返回示例图；day 不存在返回 404 `MAP_DAY_NOT_FOUND`；未配置返回 503 `MAP_STATIC_NOT_CONFIGURED`；上游超时、HTTP/流错误、错误 Content-Type、超限或非法 PNG 使用 502 `MAP_STATIC_*`。没有新增密钥环境变量。

### 成员与投票

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/trips/:id/members` | 所有成员 | 成员列表 |
| POST | `/api/trips/:id/members` | owner/editor | 按已注册且已验证邮箱邀请 editor/voter/viewer |
| PATCH | `/api/trips/:id/members/:userId` | owner | 修改非 owner 角色 |
| DELETE | `/api/trips/:id/members/:userId` | owner/editor | 移除非 owner 成员 |
| PUT | `/api/trips/:id/votes` | owner/editor/voter | must/like/neutral/dislike 投票 |
| GET | `/api/trips/:id/votes` | 所有成员 | 投票列表 |
| GET | `/api/trips/:id/progress` | 所有成员 | 仅返回当前用户自己的执行进度 |
| PUT | `/api/trips/:id/progress` | 所有成员 | `{ activityId, completed }` 更新本人进度，不改变 revision |

所有上述**行程写接口**都需要：

```json
{
  "expectedRevision": 1
}
```

成员邀请、角色修改、方案选择和投票还要加上各自字段。成功修改后 revision 增加 1 并追加事件；过期 revision 返回：

```json
{
  "error": {
    "code": "REVISION_CONFLICT",
    "message": "Trip was modified by someone else",
    "details": { "expectedRevision": 1, "actualRevision": 2 }
  }
}
```

调用方应重新读取详情，合并后使用最新 revision 重试，不应强制覆盖。

`brief.constraints` 在创建、更新和生成前都会校验：JSON 总长度最多 12000 字符，嵌套最多 5 层，数组最多 50 项、对象最多 50 个键；`naturalLanguage` 必须是字符串且最多 4000 字符。超限返回 400 `VALIDATION_ERROR`，生成接口也会重新检查已有 brief，避免遗留超大约束进入模型。

### 账号导出与删除

- `GET /api/account/export`：导出本人基本资料、拥有/加入的 trips、本人 votes/progress，含导出时间和 `aiAssisted` 元数据；不包含密码 hash、session、token、邀请码 hash 或其他成员邮箱。
- `GET /api/trips/:id/export`：仅当前成员可用；成员仅 displayName/role，progress 仅为本人数据。
- `DELETE /api/account`：请求体 `{ "currentPassword": "...", "confirmation": "DELETE ACCOUNT" }`。密码错误返回 401；成功返回 `{ "deleted": true }` 并清 Cookie。
- `DELETE /api/trips/:id`：仅 owner，需要预期 revision 和确切 `confirmation: "DELETE"`；非 owner 返回 403。

**账号删除是不可恢复硬删除：其拥有的全部 trips 也会删除，其他成员将失去这些 trips 的访问。**用户在他人 trips 中的成员关系、votes/progress、jobs、sessions 和 tokens 同样删除；他人拥有的非删除 trips 保留。前端必须提供强确认，不能以“停用账号”文案呈现。

个人 progress 使用 `(trip_id,user_id,activity_id)` 主键。任何当前成员（包括 viewer）只能操作自己的进度，活动必须仍存在于所选 days；completed=false 删除记录。进度不推进 trip revision、不写 trip events，也不影响其他成员。

### 健康检查

- `GET /api/health`：进程存活，不访问数据库
- `GET /api/ready`：执行 `SELECT 1`，数据库不可用返回 503

## 8. 错误与日志

公开错误统一为：

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Public message",
    "details": {}
  }
}
```

生产日志对 authorization、cookie、password、inviteCode、验证 token、Set-Cookie 做脱敏。健康检查静默记录，provider 和邮件错误不会输出密码、验证 token 或带 key 的 URL。仍应在部署平台进一步限制日志访问与保留周期。

## 9. 测试

### 单元测试（默认，不连接数据库）

```bash
pnpm test
```

默认脚本保持原有行为：先执行 TypeScript 构建，再使用 Node 内置测试运行器，以同进程模式执行 `dist/tests/*.test.js`。`*.integration.js` 不会被默认命令匹配。覆盖：

- 密码哈希、随机盐和错误密码
- 随机会话 token、邮箱验证 token、邀请码标准化及哈希
- 邮件验证链接、SMTP/HTTPS 生产配置校验和本地 file 默认行为
- 成员权限矩阵
- revision 冲突语义
- provider 未配置错误
- 生成 schema、真实 POI 白名单、重复 POI 和时间格式
- 健康检查及关键 HTTP 契约
- 生产 Origin/Referer 白名单、null/不匹配拒绝及测试注入豁免
- provider 非法 JSON/schema 的 502 映射与生产 HTTPS 上游限制
- brief constraints 总大小、深度、数组和自然语言上限
- job API 不泄露 brief/plans、保守配额默认值和模型 max_tokens
- walking 交通顺延、超午夜、坐标缓存、路线限并发及生产禁止 unverified 绕过
- confirmed 人工/路线核实缺失计数和自定义节点豁免
- staticmap 确定性参数、activity marker 顺序、PNG binary、Content-Type、签名及 5MB 限制

### 真实 PostgreSQL 集成测试

```bash
pnpm test:integration
```

该命令先构建，再只执行 `dist/tests/*.integration.js`。**只有显式设置 `TEST_DATABASE_URL` 才会连接 PostgreSQL**；未设置时整个集成套件清楚 skip，不读取 `DATABASE_URL`，也不会尝试连接开发或生产数据库。

必须创建一个专用、可随时销毁的测试数据库，绝不能指向开发或生产库。数据库名必须包含 `travel_director_test` 或 `_test`。主机默认仅允许 `localhost` / `127.0.0.1`。

PowerShell 示例（占位符不要原样使用）：

```powershell
$env:TEST_DATABASE_URL = 'postgresql://postgres:<local-test-password>@127.0.0.1:5432/travel_director_test'
pnpm test:integration
Remove-Item Env:TEST_DATABASE_URL
```

Linux/macOS 示例：

```bash
export TEST_DATABASE_URL='postgresql://postgres:<local-test-password>@127.0.0.1:5432/travel_director_test'
pnpm test:integration
unset TEST_DATABASE_URL
```

只有使用一次性远程测试库时，才额外设置：

```bash
export TEST_DATABASE_ALLOW_REMOTE=true
```

远程测试库如需要校验证书的 TLS，可设置 `TEST_DATABASE_SSL=true`。安全校验在创建任何连接池之前执行；协议、主机或数据库名不符合要求会立即停止。不要把真实连接串、测试密码、邀请码或会话 token 写入日志、截图或提交。

#### 隔离与清理方式

- 测试套件创建带随机后缀的 `td_it_*` schema；不创建或删除数据库。
- 通过连接参数将迁移和应用连接的 `search_path` 限制为自己的随机 schema 与 `pg_catalog`，不操作 `public` 或其他业务 schema。
- 测试直接启动已编译的 `dist/src/db/migrate.js`，验证真实 SQL migration，而不是复制一份表结构。现有事务级 advisory lock 与该方式兼容，不需要修改生产迁移。
- 每个测试文件只清理自己创建的随机 schema；成功、失败及初始化失败路径都会尽力清理。
- 测试用户需要在该专用数据库中创建 schema 和执行现有迁移（包括 `pgcrypto` 扩展）的权限。不要为运行测试而放宽生产账号权限。
- 临时邮箱、密码、邀请码和会话只用于当前测试，不输出敏感值。

#### 集成覆盖

- 真实迁移成功、隔离 schema、health 与 ready
- 邀请码过期、次数限制、两个并发注册竞争同一个一次性邀请码最多一个成功
- 注册 → 未验证登录 403 → 邮箱验证 → 会话 → 登录、me、logout 的完整流程
- 错误、过期、重发和重复 token；邮件失败无会话；未验证账号不可被邀请
- 行程创建、读取、列表、非成员访问阻断
- 两个并发 `expectedRevision` 更新只有一个成功，另一个返回 409
- 成员邀请、editor 写入、viewer 降级后的 403、移除后的写入失败
- 投票持久化、事件列表和增量轮询
- 持久化生成任务的同 key 并发幂等、原子用户/行程配额、job 鉴权
- 双 worker claim、stale 重启恢复、revision 冲突、权限撤销、成功及模型失败
- 密码重置防枚举、过期/复用、session 撤销
- 导出敏感字段扫描、个人 progress 隔离、非 owner 删除阻断
- trip/account 级联删除与运行中 worker 防复活
- fake walking 路线导致顺延、超午夜拒绝、上游失败不改 trip、route 字段持久化
- confirmed 缺失人工核实阻断、完整核实通过、修改 days 自动 planning
- fake binary staticmap 成员鉴权、revision 缓存 key、无坐标 422 和未配置 503

当前生产接口对**非成员**返回 404 `TRIP_NOT_FOUND`，用于避免泄露行程是否存在；测试按这一实际契约验证。对仍是成员但权限不足的 viewer，写操作验证为 403 `FORBIDDEN`。如果产品决定让非成员也统一返回 403，需要先调整生产权限路由及对应测试。

## 10. 主应用集成边界

- 当前是 API 基础，不包含前端页面或第三方密钥。
- 地图 provider 目前使用高德文本搜索的基础 POI 字段，不等于完整路线规划。
- 模型只生成真实候选 POI 的结构化骨架；交通时间、实时营业、真实价格与预约需要后续确定性服务补全。
- 未实现找回密码、站内通知和分布式限流；公测前应按实际入口补充。
- 生产部署需使用 HTTPS、备份、迁移审批、数据库最小权限、监控和密钥管理。
