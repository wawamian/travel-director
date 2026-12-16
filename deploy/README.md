# 旅行导演：生产 MVP 部署基础设施

本目录提供 Linux 云主机上的单机构建与运行方案：

```text
Internet
  │ 80 / 443（仅 Web 发布）
  ▼
Caddy 静态前端 + SPA fallback + 同域反向代理
  │ /api/*
  ▼
Node.js API（仅 Compose 内部网络，自动执行 migration）
  │
  ▼
PostgreSQL（仅 Compose 内部网络，持久卷）
```

**当前没有提供主域名或备案信息。域名、DNS、所需备案和公网验收未完成前，不得将此配置描述为已经可以公开上线。**

## 1. 文件说明

| 文件 | 用途 |
|---|---|
| `Dockerfile.web` | 多阶段 pnpm 安装、Vite 构建，最终 Caddy 托管 `dist` |
| `Dockerfile.api` | 多阶段 API 构建与生产依赖，非 root 运行，启动前迁移 |
| `docker-compose.yml` | 预发布/单机模式：内置 PostgreSQL、API、Web、持久卷与健康检查 |
| `docker-compose.managed-db.yml` | **正式首选**：CVM + 同 VPC 托管 PostgreSQL，直接注入 `DATABASE_URL`，无内置数据库服务或依赖 |
| `Caddyfile` | 同域 `/api/*` 反代、SPA fallback、安全头、压缩与 HTTPS |
| `.env.example` | 无密钥示例；复制为 `deploy/.env` 后填写 |
| `backup.sh` | 经 Compose 执行 `pg_dump`，禁止覆盖已有备份 |
| `restore.sh` | 高风险恢复，显式确认、校验、停 API、恢复及健康等待 |
| `ci-smoke.sh` | GitHub Ubuntu 真实构建镜像、启动 Compose/Caddy/PostgreSQL 并验证迁移与健康 |
| `preflight.mjs` | 生产环境字段自检，只报告缺失字段，不输出密钥 |

## 1.1 生产配置自检

填写 `deploy/.env` 后，在云主机执行（不要输出该文件内容）：

```bash
set -a
source deploy/.env
set +a
node deploy/preflight.mjs
```

自检要求正式域名与 HTTPS、关闭演示、Secure Cookie、运营与备案信息、SMTP、真实地图/模型、数据库 TLS 和生成配额。`REQUIRE_ICP` 目前由检查项默认要求正式备案号；预发布请勿将 `:80` 配置冒充生产。可先运行无副作用的 `node deploy/preflight.mjs --self-test` 验证检查器。

## 2. 前置条件

### 云主机与网络

建议使用受支持的 64 位 Linux（例如 Ubuntu LTS 或 Debian）、Docker Engine 及 Docker Compose v2 插件。安装方式以 Docker 官方文档为准，不要在生产主机执行来源不明的安装脚本。

云厂商安全组和主机防火墙：

- 仅向需要公开服务的地址开放 `80/tcp`、`443/tcp`。
- SSH 仅向管理 IP 开放。
- **不要开放 `3001` 或 `5432`。** Compose 没有为 API/PostgreSQL 配置宿主机端口发布。
- 为系统更新、容器拉取、DNS、NTP、地图和大模型服务保留必要的出站访问。

### 中国大陆公开服务

如使用中国大陆节点，需按云厂商和现行规定完成域名实名认证、ICP 备案等手续；其他许可或备案取决于实际业务。备案、隐私政策、地图/AI 服务合规与安全验收是上线前置工作，不是 Caddy 配置可以替代的。

### 域名与 HTTPS

- `SITE_ADDRESS=:80`：仅用于本机或预发布 HTTP 验证，不提供自动 HTTPS。
- `SITE_ADDRESS=travel.example.com`：替换为实际域名。Caddy 自动申请和续期证书。
- 正式域名需先将 A/AAAA 记录指向该主机，并保证公网 80/443 可达。
- 若主机没有公网 IPv6，不要配置指向它的 AAAA 记录。
- Caddy 证书状态保存在 `caddy_data`、`caddy_config` 卷中，不要随升级删除。

## 3. 配置环境变量

在项目根目录执行：

```bash
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
openssl rand -hex 32
```

将生成的随机字符串填入 `POSTGRES_PASSWORD`。推荐使用 64 位十六进制密码，因为 Compose 会把它拼入 `DATABASE_URL`；如果使用 `@ : / %` 或空白字符，必须另行进行 URL 编码。不要把密码提交到 Git、写入镜像或粘贴到工单。

### 预发布示例

```dotenv
SITE_ADDRESS=:80
POSTGRES_DB=travel_director
POSTGRES_USER=travel_director
POSTGRES_PASSWORD=替换为随机值
COOKIE_SECURE=false
TRUST_PROXY=true
```

`COOKIE_SECURE=false` 只适用于明确的非生产 `:80` 环境。Secure Cookie 在普通 HTTP 下无法按生产策略工作。

### 正式域名示例

```dotenv
SITE_ADDRESS=travel.example.com
POSTGRES_DB=travel_director
POSTGRES_USER=travel_director
POSTGRES_PASSWORD=替换为独立的生产随机值
COOKIE_SECURE=true
TRUST_PROXY=true
AMAP_WEB_SERVICE_KEY=按实际服务填写
LLM_API_KEY=按实际服务填写
LLM_BASE_URL=按实际服务填写
LLM_MODEL=按实际服务填写
```

生产应与预发布使用不同数据库和不同密钥。

### 当前变量边界

| 变量 | 当前行为 |
|---|---|
| `SITE_ADDRESS` | 必填；`:80` 或实际域名，没有生产弱默认 |
| `POSTGRES_DB/USER/PASSWORD` | 必填；密码没有默认值，缺失时 Compose 配置失败 |
| `COOKIE_SECURE` | Compose 缺省为 `true`；`:80` 预发布需显式设为 `false` |
| `CORS_ORIGIN` | 同域部署留空；跨域时填精确逗号分隔 origin，不填路径 |
| `DATABASE_SSL` | 内置 PostgreSQL 固定为 `false`；托管模式默认 `true`，按云厂商证书能力配置 |
| `AMAP_WEB_SERVICE_KEY`、`AMAP_API_BASE` | 对齐当前 `server/src/config.ts` |
| `LLM_API_KEY/BASE_URL/MODEL/TIMEOUT_MS` | 对齐当前 server；密钥为空时相关功能应返回配置错误 |
| `APP_ORIGIN`、`PUBLIC_APP_URL` | **当前 server 未读取；仅为 TODO 注释，不会注入 API** |
| `SMTP_*` | **当前无邮件实现；仅为 TODO 注释，不会注入 API** |

地图和大模型密钥为空不会伪造结果，但相应业务可能返回明确的 503/配置错误。正式验收前必须填写并按功能验证，或明确关闭相关入口。

`deploy/.env` 已被根目录 `.gitignore`、`.dockerignore` 排除。不要在 `docker-compose.yml`、Dockerfile 或前端 `VITE_*` 变量中存放服务端密钥。

### 托管 PostgreSQL（正式首选）

正式环境优先使用 **CVM + 同 VPC 托管 PostgreSQL**，使用独立的 `docker-compose.managed-db.yml`。它不是 override，**不要与 `docker-compose.yml` 叠加**：文件中没有 `postgres` 服务，也没有 API 对它的 `depends_on`，因此不会强制启动内置数据库。

1. 在云厂商创建同 VPC 的托管 PostgreSQL，使用内网地址。
2. 数据库安全组仅允许来自 CVM 所在安全组/子网的 `5432` 访问，不开放公网。
3. 为应用准备独立数据库和最小权限账号。账号需具备当前迁移所需的 DDL/DML 权限，但不使用云数据库超级用户。
4. 在 `deploy/.env` 配置直连 URL 和 TLS：

```dotenv
DATABASE_URL=postgresql://app_user:percent-encoded-password@private-db-host:5432/travel_director
DATABASE_SSL=true
```

用户名和密码中的保留字符必须进行 URL 编码。若密码含 `$`，同时遵循 Compose `.env` 的转义/单引号规则，避免变量插值改变密码。当前 server 在 `DATABASE_SSL=true` 时执行严格证书校验；优先使用云厂商受信任证书。仅在经过私有网络与风险评审后才考虑 `DATABASE_SSL=false`，不要为了绕过证书错误而默认关闭。

5. 使用独立命令验证和启动：

```bash
export COMPOSE_MANAGED="docker compose --env-file deploy/.env -f deploy/docker-compose.managed-db.yml"
$COMPOSE_MANAGED config --quiet
$COMPOSE_MANAGED build --pull
$COMPOSE_MANAGED up -d
$COMPOSE_MANAGED ps
```

API 启动前仍执行同一个 migration；数据库网络、DNS、账号或迁移权限失败会阻止 API 启动。Web 只依赖 API 健康，不依赖容器数据库。

**备份恢复差异：**`backup.sh`、`restore.sh` 仅适用于 `docker-compose.yml` 的内置 PostgreSQL，不能用于托管模式。正式托管数据库必须启用云厂商自动快照、异地备份和按时间点恢复（PITR，如服务支持），并在隔离实例定期验证恢复。不要把生产恢复脚本指向托管 Compose 文件。

## 4. 验证、构建与启动

以下命令均在项目根目录执行。为便于阅读，先设置：

```bash
export COMPOSE="docker compose --env-file deploy/.env -f deploy/docker-compose.yml"
```

当前 shell 结束或重新登录后需重新设置，也可以每次都写出完整命令。

```bash
# Linux 上先检查脚本语法
bash -n deploy/backup.sh
bash -n deploy/restore.sh

# 可选：拉取 Caddy 镜像后单独验证 Caddyfile
docker run --rm \
  -e SITE_ADDRESS=:80 \
  -v "$PWD/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile

# 必填变量缺失或 YAML/插值错误时失败
$COMPOSE config --quiet

# 构建镜像并拉取新的基础镜像补丁
$COMPOSE build --pull

# 启动；API 会等待数据库健康，Web 会等待 API 健康
$COMPOSE up -d

# 查看容器和健康状态
$COMPOSE ps
```

注意：`$COMPOSE config` 的完整输出包含拼接后的 `DATABASE_URL`。排障时优先使用 `config --quiet`，不要把完整配置或 `.env` 粘贴到公开日志。

## 5. 数据库迁移

API 镜像内的启动命令与 `server/package.json` 对齐：

```text
node dist/src/db/migrate.js && exec node dist/src/index.js
```

只有迁移成功后 API 才启动；迁移失败则容器退出，不能假装服务正常。迁移目录在镜像内为 `/app/migrations`，对应 `MIGRATIONS_DIR=migrations`。

需要单独手动执行迁移时：

```bash
$COMPOSE run --rm --no-deps api node dist/src/db/migrate.js
```

迁移使用事务和 PostgreSQL advisory lock，但仍应先在预发布验证。**代码回滚不会自动回滚数据库迁移**；破坏性迁移上线前必须有独立的数据库回滚/恢复方案。

## 6. 健康检查与日志

```bash
$COMPOSE ps
$COMPOSE logs --tail=200 api
$COMPOSE logs --tail=200 web
$COMPOSE logs --tail=100 postgres
$COMPOSE logs -f api
```

- PostgreSQL：容器内 `pg_isready`。
- API：Node 请求真实 `GET /api/ready`；后端会执行数据库 `SELECT 1`，失败或非 2xx 均为不健康。`GET /api/health` 可用于不含数据库检查的存活性验证。
- Web：检查仅监听容器本地的 Caddy admin 地址。

预发布主机验证：

```bash
curl -I http://127.0.0.1
curl --fail http://127.0.0.1/api/health
curl --fail http://127.0.0.1/api/ready
```

正式域名验证：

```bash
curl -I https://travel.example.com
curl -I https://travel.example.com/assets/实际构建资源.js
```

还应验证浏览器首页、SPA 刷新、真实 `/api/*` 请求、Cookie、CORS、地图和 AI 失败降级。TCP/容器健康不代表业务验收通过。

日志可能包含 URL 查询参数或用户输入，禁止在 URL 中传密码、令牌和私密行程。不要在公开工单中直接贴生产日志。

## 7. 备份

脚本要求 Linux、Docker Compose、可读的 `deploy/.env`，并显式匹配环境：

```bash
DEPLOY_ENV=production CONFIRM_ENV=production bash deploy/backup.sh
```

默认生成：

```text
deploy/backups/production_UTC时间.dump
deploy/backups/production_UTC时间.dump.sha256
```

也可指定一个**不存在**的新路径：

```bash
DEPLOY_ENV=production CONFIRM_ENV=production \
BACKUP_FILE=/secure-backups/travel-director/new-file.dump \
bash deploy/backup.sh
```

保护机制：文件权限为 600、原子临时文件、禁止覆盖、可选 SHA-256、不会在终端打印数据库密码。备份本身包含业务数据，仍需：

1. 加密并复制到另一台主机或独立对象存储。
2. 设置保留周期和最小访问权限。
3. 定期在隔离的预发布环境执行恢复演练。
4. 不在生产备份目录中堆积未加密长期副本。

## 8. 恢复（高风险）

**恢复不是普通重启。`restore.sh` 会停止 API、终止目标数据库的其他连接，并用 `DROP SCHEMA public CASCADE` 清空当前 public schema，再导入归档。错误的目标环境、数据库或备份会造成不可逆数据损失。**

恢复前必须：

- 在独立预发布验证同一归档可恢复。
- 确认应用版本与归档/迁移兼容。
- 为当前数据库创建一份新的备份。
- 安排维护窗口并通知负责人。

预发布示例：

```bash
DEPLOY_ENV=staging \
CONFIRM_ENV=staging \
CONFIRM_RESTORE=staging \
CONFIRM_DATABASE=travel_director \
BACKUP_FILE=/secure-backups/travel-director/verified-file.dump \
bash deploy/restore.sh
```

生产恢复还必须增加 `CONFIRM_PRODUCTION_WIPE=YES`：

```bash
DEPLOY_ENV=production \
CONFIRM_ENV=production \
CONFIRM_RESTORE=production \
CONFIRM_DATABASE=travel_director \
CONFIRM_PRODUCTION_WIPE=YES \
BACKUP_FILE=/secure-backups/travel-director/verified-file.dump \
bash deploy/restore.sh
```

脚本先校验归档，再停 API 和恢复。成功后启动 API，由正常启动流程检查/执行后续 migration，并等待 API 健康。失败时不要盲目重跑；先检查数据库状态和日志。恢复完成后还要做应用级数据核验，再开放流量。

## 9. 升级

```bash
# 先备份并确认预发布验证通过
DEPLOY_ENV=production CONFIRM_ENV=production bash deploy/backup.sh

# 获取经过评审的代码版本后
$COMPOSE config --quiet
$COMPOSE build --pull
$COMPOSE up -d
$COMPOSE ps
$COMPOSE logs --tail=200 api
```

建议为镜像和发布使用可追溯的版本标签。基础镜像目前按主要版本引用，验证稳定后可在私有发布流程中固定镜像 digest，并定期更新安全补丁。

不要执行 `$COMPOSE down -v`：`-v` 会删除 PostgreSQL 和 Caddy 持久卷。普通 `$COMPOSE down` 也应确认不会中断正在进行的重要业务。

## 10. 回滚

### 仅应用代码回滚

1. 确认目标版本与当前数据库 schema 兼容。
2. 切换到上一已验证版本并重新构建镜像。
3. `$COMPOSE up -d` 后检查迁移、健康状态和业务功能。
4. 保留失败版本日志用于定位，不要先删除证据。

### 数据库回滚

数据库不能靠切换镜像回滚。若新迁移不兼容旧代码，应使用经过评审的前向修复迁移，或在明确维护窗口中按上文高风险流程恢复兼容备份。任何恢复都可能丢失备份之后写入的数据，必须单独审批。

## 11. 上线前仍需人工完成

- 提供正式主域名并完成 DNS、所需备案和安全组配置。
- 创建独立生产密钥，配置并验证地图/大模型功能。
- 明确 `APP_ORIGIN`、`PUBLIC_APP_URL` 和 SMTP 的真实需求；当前后端未实现，不能仅凭填写环境变量宣称功能可用。
- 在预发布执行完整构建、迁移、真实 API、HTTPS、备份恢复和回滚演练。
- 配置独立监控告警、异地加密备份、日志访问控制和应急响应。
- 完成隐私、安全、业务数据准确性及正式公网验收。
