# 正式 MVP 验证报告

更新时间：2026-12-16
状态：开发验证中，**不是上线许可**。

## 当前自动化结果

| 范围 | 结果 | 说明 |
|---|---|---|
| 前端单元测试 | 34 passed | API、AI 任务轮询、真实数据映射、规划规则、云端保存与冲突协调 |
| 后端单元测试 | 46 passed | 账号、Origin、AI jobs、walking、静态 PNG 地图、确认门槛与权限 |
| 浏览器检查 | 16 passed | 桌面/手机原型、法律页面、登录注册、空行程、mock 邮箱验证 |
| 真实全栈浏览器 | 11 checks passed | 真实应用/数据库 + walking + 私有静态 PNG；fake 上游 |
| 部署静态安全检查 | 22 passed | 演示模式、SMTP、AI 配额、端口、Caddy、密钥示例与忽略规则 |
| 前端生产构建 | PASS | TypeScript + Vite |
| 后端生产构建 | PASS | TypeScript + Fastify runtime load |
| PostgreSQL 现场集成 | 30 passed / 0 failed / 0 skipped | 六个套件：001–004、AI jobs、walking、静态地图、生命周期与并发 |
| Docker/Caddy Linux 冒烟 | PASS | GitHub Ubuntu 真实镜像、Compose、Caddy、4 个迁移、health/ready/SPA；run 49749379834 |
| 生产 preflight 自检 | PASS | 合法配置接受，演示开启/HTTP/缺 SMTP 配置拒绝，不输出密钥 |

## 真实 PostgreSQL 验证

- 工具来源：EDB 官方 PostgreSQL 17.12 Windows x64 便携包。
- 官方页面：https://www.enterprisedb.com/download-postgresql-binaries
- 官方 SHA-256 清单：https://get.enterprisedb.com/postgresql/postgresql-17.12-4-windows-x64-binaries.zip.sha256
- 包 SHA-256：`a8cc32b7b87f849fe02f53a07a08f3fea1941bd607d347f1454e0502806a08`
- `postgres.exe`、`initdb.exe`、`pg_ctl.exe`、`psql.exe` Authenticode：Valid，EnterpriseDB Corporation。
- 实例仅监听 `127.0.0.1:55432`，无真实用户数据，无密码持久化，未创建系统服务或防火墙规则。
- 实际业务测试库编码：UTF8。
- Node：24.21.0；pnpm：11.28.5。
- TAP：30 tests / 30 pass / 0 fail / 0 skip（六个 integration suites）。

### 现场覆盖

- 编译后执行 `001_initial.sql`、`002_email_verification.sql`、`003_generation_jobs.sql`、`004_account_lifecycle.sql`。
- 随机 schema 隔离、health/readiness。
- 邀请码并发单次消费、邮箱验证、真实 session、登录/登出。
- 行程权限、revision 并发冲突、成员角色与移除。
- 投票、增量事件。
- 邮件失败、token 错误/过期/重发/复用、防枚举和未验证成员限制。
- AI 任务幂等、原子配额、双 worker claim、stale 恢复、revision 冲突与权限撤销。
- 找回密码、session 撤销、导出敏感字段扫描、个人执行进度。
- 非 owner 删除拒绝、trip/account 级联删除、迟到 worker 无法复活数据。
- walking 路线排程与元数据持久化、超午夜冲突、路线上游失败不修改 trip。
- confirmed 人工/路线核验门槛、修改 confirmed days 自动回到 planning。
- 静态地图成员鉴权、私有 PNG、缓存 revision、无坐标/未配置与伪造图片拒绝。

### 清理核验

- 随机 `td_it_*` schema 残留：0。
- 其他测试库连接：0。
- 最新临时实例：`pg_ctl fast stop` 正常关闭，后台任务退出码 0。
- `pg_isready 127.0.0.1:55432`：no response。

## Linux Docker / Caddy 现场验证

GitHub Actions run `49749379834` 的 `docker-smoke` 任务已在 Ubuntu 实际完成：两种 Compose 配置校验、Caddy validate、前后端镜像构建、PostgreSQL/API healthy、SPA fallback、health/ready 和 4 个迁移检查。日志最终输出 `DOCKER_SMOKE_OK migrations=4 health=ok ready=ok spa=ok caddy=ok`，随后销毁临时容器与卷。

该结果证明 Linux 容器拓扑可运行，不证明真实域名 HTTPS、SMTP、地图/模型、云数据库或备份恢复已验收。

## 真实全栈浏览器验证

在隔离随机 schema 中运行 migrations 001–004，启动真实 Fastify、持久化 worker、Vite、FILE mail 和 Chrome；地图/模型为 127.0.0.1 fake 协议上游。完成：

- 邀请码注册、fragment 邮件验证与自动会话。
- 新建泉州行程、持久化 AI job、方案校验与选择。
- 首节点 `not_applicable`、后续 `verified` walking 元数据（500m/600s），保存与导出后仍存在。
- 地理地图通过鉴权 `map.png` 代理返回并被浏览器解码；无示例图回退。
- 工作台时间/费用修改显示“云端已保存”，独立 API 复核一致。
- 执行页“已到达”只在 progress API 成功后推进。
- 浏览器导出包含 AI 元数据/进度，不含凭据、session、token 或其他成员邮箱。
- 非本机浏览器请求被阻断；无未捕获页面错误。
- 测试 schema、邮件目录、浏览器和所有应用子进程已清理；PostgreSQL 已正常 fast stop。

该结果证明系统协议与数据链路，不证明真实地图/模型内容质量、SMTP 投递或云服务可用性。

## 浏览器 mock 边界

登录、注册、会话恢复、空行程和邮箱验证浏览器检查使用 mock API，不证明真实 SMTP、数据库或第三方 provider 已连通。真实 PostgreSQL 测试不调用真实地图或模型。

## 尚需外部现场验证

001–004 与六个 integration suites 已在真实 PostgreSQL 全部通过。每次后续变更仍须重跑：

```bash
pnpm test:all
pnpm --dir server test:integration
pnpm build:all
pnpm verify:ui
```

还需要在目标云主机完成真实域名 HTTPS、SMTP、地图、模型、云数据库、备份恢复和回滚验收，才能重新评估公开上线。
