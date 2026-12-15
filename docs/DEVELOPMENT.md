# 从原型到正式产品：开发指南

## 1. 先明确当前代码的位置

当前仓库是**无后端的高保真前端原型**。`src/lib/planner.ts` 中的重排算法用于演示产品规则，不是通用旅行求解器；`src/data.ts` 是固定示例数据。

建议保留现有 React + TypeScript 前端，不要为了“正式化”立刻重写。优先补齐账号、真实数据、结构化生成与云端保存。

## 2. 推荐 MVP 架构

```text
浏览器：React + TypeScript + Vite
  │
  ├─ Supabase Auth：邮箱 / 手机号登录
  ├─ Fastify + TypeScript API：行程、协作、AI 编排
  │     ├─ PostgreSQL：业务数据
  │     ├─ PostGIS：地点与空间查询（需要时）
  │     ├─ Redis：任务队列、缓存、限流（生成量增加后）
  │     ├─ 地图 / POI / 路线 / 天气服务商
  │     └─ 大模型服务（密钥只在服务端）
  └─ 对象存储：用户上传内容与导出文件
```

### 技术选择建议

| 模块 | 建议 | 原因 |
|---|---|---|
| 前端 | 保留 Vite + React，按需要增加 React Router、TanStack Query | 复用原型，清晰处理服务端状态 |
| 后端 | Fastify + TypeScript | 与前端共享类型，适合结构化 JSON API |
| 数据库 | PostgreSQL；快速开发可使用 Supabase | 行程关系明确，支持事务、权限和实时能力 |
| ORM | Prisma 或 Drizzle，二选一 | 管理 schema 与迁移 |
| 身份认证 | Supabase Auth 或成熟身份服务 | 避免自行实现密码与验证码安全 |
| 地图 | 国内场景优先合规的国内地图服务；海外再评估 Mapbox / Google | 减少坐标、合规和可用性问题 |
| AI | 服务端适配层，不绑定单一模型 | 可替换模型、控制成本与审计输出 |
| 异步生成 | 简单阶段用 API 任务状态；复杂后再加队列 | 避免过早建设基础设施 |

不要把大模型密钥、地图服务端密钥或数据库管理员密钥放在 `VITE_*` 环境变量中。所有 `VITE_*` 内容都会进入公开前端产物。

## 3. 前端改造顺序

### 第一步：把演示状态改为可路由的真实资源

建议路由：

```text
/                       首页
/trips/new              需求输入
/trips/:tripId/plans    方案选择
/trips/:tripId/studio   导演工作台
/trips/:tripId/live     执行模式
/trips/:tripId/share    受控分享入口
/login                  登录
```

- 将 `App.tsx` 中的 `screen` 状态迁移到路由。
- 将 `days` 改为从 API 获取，并用 TanStack Query 管理缓存、重试和失效。
- 本地编辑先进入草稿，自动保存成功后才能显示“已保存”。
- 为每次行程保存 `revision`，防止两位成员互相覆盖。

### 第二步：扩展规划引擎

保留当前纯函数便于测试，再逐步加入：

- 节点交通方式与交通时长
- 营业时间和预约截止
- 锁定约束
- 总预算、单日预算
- 最大步行与最长连续移动
- 撤销操作记录
- 服务端权威校验

### 第三步：执行模式离线降级

- 缓存已确认行程、地址、预约凭证和紧急联系方式。
- 网络恢复后再同步修改。
- 精确定位必须按需授权；没有定位也应能正常使用完整执行页。

## 4. 建议数据模型

核心表：

```text
users
- id, display_name, avatar_url, locale, created_at

trips
- id, owner_id, title, origin, destination, start_date, end_date
- traveler_count, budget_total, currency, status, revision
- brief_json, preference_json, created_at, updated_at

trip_members
- id, trip_id, user_id, role, permission, status
- budget_limit, preference_json, joined_at

trip_days
- id, trip_id, day_index, date, theme

activities
- id, trip_day_id, poi_id, position, title, kind
- starts_at, duration_minutes, cost_amount, cost_type
- location_text, locked, reservation_status, plan_b_json
- source, source_updated_at, version

activity_alternatives
- id, activity_id, alternative_poi_id, reason, difference_json

votes
- id, trip_id, activity_id, member_id, value, updated_at

trip_events
- id, trip_id, actor_id, event_type, payload_json, created_at
```

### 必须有的约束

- 成员必须属于该行程，才能投票或修改。
- `position` 在同一天内唯一。
- 费用非负，货币代码统一。
- `trip_events` 只追加，用于撤销和审计。
- 分享令牌只存哈希，设置过期时间和权限范围。
- 使用数据库事务处理重排、替换和版本号更新。

## 5. API 草案

```text
POST   /api/trips
GET    /api/trips/:id
PATCH  /api/trips/:id
POST   /api/trips/:id/generate
GET    /api/trips/:id/generation/:jobId
POST   /api/trips/:id/plans/:planId/select
PATCH  /api/days/:dayId/activities/:activityId
POST   /api/days/:dayId/reorder
POST   /api/activities/:id/replace
POST   /api/trips/:id/replan
POST   /api/trips/:id/undo
GET    /api/trips/:id/events
POST   /api/trips/:id/members
POST   /api/trips/:id/votes
POST   /api/trips/:id/share-links
```

所有修改接口携带预期 `revision`；冲突时返回 `409`，前端合并或提示，而不是最后写入者无条件覆盖。

## 6. AI 生成的正确打开方式

不要让模型直接返回一篇 Markdown 攻略。采用“检索 + 约束 + 结构化生成 + 校验”的流水线：

```text
用户需求
→ 提取结构化硬约束与软偏好
→ 检索真实候选 POI 和路线
→ 约束求解形成可执行骨架
→ 大模型生成主题、解释与备选理由
→ 代码校验时间、预算、地点、坐标和锁定项
→ 返回带数据来源的结构化 JSON
```

### 模型输出约束

- 使用 JSON Schema / Zod 校验，不接受自由格式。
- 模型只能从候选 POI ID 中选择，不能自行创造地点。
- 时间、交通、费用由确定性服务计算，不让模型猜测。
- 数据不足时返回 `needs_verification`，不能伪造营业时间。
- 记录模型版本、提示词版本、候选数据版本和失败原因。
- 设置超时、重试、Token 限额、用户限流和成本告警。

### 前端需要处理的生成状态

`queued → collecting_pois → routing → composing → validating → succeeded / partial / failed`

部分信息无法核验时可以交付“待确认方案”，但必须标出具体待确认字段。

## 7. 多人协作

- 权限至少区分：所有者、可编辑、可投票、只读。
- 修改通过服务端广播，其他客户端收到后按 `revision` 更新。
- 投票不直接覆盖行程，先呈现冲突，再由有权限的人确认。
- 分享链接默认只读，编辑权限需要登录。
- 可撤销分享链接，离开行程后立刻失去访问权限。

## 8. 测试策略

### 单元测试

继续扩展 `planner.test.ts`：

- 锁定项永不改变
- 重排后时间不冲突
- 费用与人数口径一致
- 删除后不会自动补满
- 营业时间与预约冲突能被识别
- 撤销能精确恢复前一版本

### 集成测试

- 未登录和越权访问被拒绝
- 两位成员并发编辑不会静默覆盖
- 分享链接过期与撤销生效
- AI 返回无效 JSON、未知 POI 或超时会被拒绝或降级
- 第三方服务不可用时仍能查看已保存行程

### 端到端测试

沿用 `scripts/verify-prototype.mjs`，将 Chrome 路径改为 CI 可配置，并补充：

- 注册登录 → 创建 → 生成 → 协作 → 确认 → 执行
- 390px、768px、1440px 视口
- 键盘操作与关键可访问性检查
- 弱网、断网、保存失败和会话过期

## 9. 推荐开发里程碑

### 里程碑 A：真实数据可用

账号、数据库、云端行程、一个城市的人工校验 POI 数据、地图与路线。

### 里程碑 B：真实生成可用

结构化需求、AI 编排、约束校验、生成失败降级、撤销与版本记录。

### 里程碑 C：多人完成闭环

权限、投票、协作同步、执行页、反馈埋点和基础监控。

### 里程碑 D：邀请制公测

3～5 个城市、小规模用户、服务质量复核、隐私与安全检查、成本核算。

每个里程碑都以“真实用户完成一次旅行规划”为验收，不以接入了多少服务为验收。

## 10. 最容易踩的坑

1. 让大模型直接决定事实、坐标和价格。
2. 每次修改都重新生成整趟旅行，破坏用户已确认内容。
3. 先接支付和大量城市，后验证方案是否真的可用。
4. 把地图密钥、模型密钥或私密行程暴露在前端。
5. 只统计生成次数，不统计确认和实际执行。
6. 把“预计费用”展示成“实时价格”。
7. 没有撤销、版本历史和协作权限。
