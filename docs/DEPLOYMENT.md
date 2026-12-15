# 部署指南：从本地原型到公网与正式环境

## 1. 三种环境不要混淆

| 环境 | 用途 | 当前状态 |
|---|---|---|
| 本地预览 | 在这台电脑上演示和开发 | `http://127.0.0.1:4173` |
| 公网原型 | 发给朋友体验，不含真实账号与隐私数据 | 可用 Vercel 免费部署 |
| 正式产品 | 真实用户、数据库、AI、协作和隐私数据 | 需要后端、监控、合规与安全改造 |

**当前本地地址不是公网地址。** 下面先部署最容易的公网原型。

## 2. 推荐路径：GitHub + Vercel

### 准备账号和工具

- Git
- GitHub 账号
- Vercel 账号，可用 GitHub 授权登录

在项目目录打开终端，先确认：

```bash
node --version
pnpm --version
git --version
pnpm test
pnpm build
```

只有测试与构建成功后再部署。

### 第一步：上传 GitHub

```bash
git init
git add .
git commit -m "feat: add interactive travel director prototype"
git branch -M main
git remote add origin https://github.com/<你的 GitHub 用户名>/travel-director.git
git push -u origin main
```

在 GitHub 新建一个**空仓库**后再执行 `remote add`。不要重复初始化带 README 的仓库，否则可能需要先处理历史合并。

`.env`、密钥、`node_modules` 已在 `.gitignore` 中排除。提交前仍应执行 `git status` 检查，不要上传账号令牌或私人数据。

### 第二步：导入 Vercel

1. 登录 Vercel，选择 **Add New → Project**。
2. 授权并选择 `travel-director` 仓库。
3. 如果仓库根目录就是本项目，Root Directory 留空；如果项目放在子目录，选择 `travel-director`。
4. 确认以下配置：

| 配置项 | 值 |
|---|---|
| Framework Preset | Vite |
| Install Command | `pnpm install` |
| Build Command | `pnpm build` |
| Output Directory | `dist` |
| Node.js | 22.x 或平台支持的当前 LTS |

当前原型不需要环境变量。`.env.example` 只是后续接入服务的模板，不要在其中写真实密钥。

5. 点击 **Deploy**。
6. 等待构建完成，打开 Vercel 分配的 `https://<项目名>.vercel.app` 地址。

仓库已包含 `vercel.json`，会自动声明 Vite 构建与基础安全响应头。

### 第三步：公网验收

至少检查：

- 首页、方案页、工作台和执行模式均可进入。
- 修改费用后，工作台与执行预算一致。
- 刷新后本地演示数据仍存在。
- 手机打开无横向溢出，执行模式直接显示下一站。
- 外部导航链接能打开，但地点仍需用户自行核实。
- 页面没有显示你的本地路径、密钥或私有 API 地址。

### 第四步：绑定自己的域名（可选）

1. 在 Vercel 项目的 **Settings → Domains** 添加域名。
2. 按页面提示，到域名 DNS 服务商添加对应记录。
3. 等待 DNS 生效和 HTTPS 证书签发。
4. 将主域名跳转策略设置清楚，例如 `www` 跳转根域名。
5. 再次完成桌面与手机验收。

具体 DNS 记录以 Vercel 当场显示为准，不要照抄其他项目的记录。

## 3. 后续更新与回滚

```bash
git add .
git commit -m "fix: improve mobile execution view"
git push
```

连接 GitHub 后，推送主分支通常会自动触发生产部署；Pull Request 可生成预览环境。以 Vercel 项目的 Git 设置为准。

仓库还包含 `.github/workflows/ci.yml`：推送和 Pull Request 会在 GitHub Actions 中自动安装依赖、运行单元测试并验证生产构建。CI 失败时应先修复，再合并或发布。

如果新版本有问题：

1. 在 Vercel 的 Deployments 找到上一个正常版本。
2. 使用平台的 Rollback / Promote 功能恢复。
3. 修复代码后重新部署，不要在故障版本上连续盲目改动。

## 4. 中国大陆访问与部署注意事项

海外 Serverless 与静态托管在中国大陆的访问速度和稳定性可能不一致。面向大陆正式用户前，应使用真实目标网络进行测试，不能只凭本机能否打开判断。

如果正式选择中国大陆云厂商的对象存储、CDN、云服务器或数据库：

- 按云厂商和现行要求完成域名实名认证、ICP 备案等手续。
- 地图、定位、天气等服务需确认相应平台资质、坐标体系和配额。
- 处理个人信息时提供隐私政策，并遵守最小必要、目的限定和安全保护要求。
- 涉及在线交易、用户内容或其他受监管能力时，按实际业务评估额外要求；必要时咨询专业人士。

原型页也应明确“价格、天气、营业信息均为演示数据”，避免用户误当作真实旅行依据。

## 5. 正式产品部署拓扑

```text
用户
 → HTTPS / CDN / WAF
 → 静态前端或前端托管
 → Fastify API（至少两个实例后再考虑高可用）
 → PostgreSQL 托管数据库
 → 对象存储
 → 地图 / 天气 / 大模型第三方服务

独立外围：
错误监控、日志、指标、备份、成本告警、管理员工具
```

### 环境划分

- `development`：开发者本机，使用测试数据。
- `staging`：与生产结构一致，但使用独立数据库和第三方测试配置。
- `production`：真实用户，严格权限、备份与发布审批。

三个环境必须使用不同数据库和密钥，禁止用生产数据做日常测试。

### 服务端环境变量示例

```text
DATABASE_URL=
AUTH_SECRET=
MAP_SERVER_KEY=
MAP_WEB_KEY=
WEATHER_API_KEY=
LLM_API_KEY=
LLM_MODEL=
ALLOWED_ORIGINS=
PUBLIC_APP_URL=
```

这些值只放在部署平台的加密环境变量或 Secret Manager 中。前端只允许获得明确设计为公开的 Web SDK key，并配置域名白名单与额度限制。

### 数据库发布

1. 在 staging 执行迁移并验证回滚方案。
2. 备份生产数据库。
3. 优先执行向后兼容的新增字段，避免直接删除旧字段。
4. 发布兼容新旧结构的应用。
5. 确认稳定后，再在后续版本清理旧字段。

## 6. 上线前必须具备的运行保障

- 错误监控：前端异常、API 异常、AI 生成失败。
- 日志：请求 ID、用户 ID 使用不可逆标识，不记录私密行程全文或令牌。
- 指标：生成耗时、失败率、数据库慢查询、第三方配额和成本。
- 备份：自动备份、保留周期和实际恢复演练。
- 限流：登录、生成、分享、上传接口分别设置。
- 安全：HTTPS、CORS 白名单、鉴权、权限校验、依赖更新。
- 降级：AI 或地图不可用时，已保存行程和执行页仍可访问。
- 客服：反馈入口、问题分类、紧急联系人或运营响应机制。

## 7. 可选：不使用 Vercel 时

Vite 构建后的 `dist/` 是普通静态文件，也可部署到 Netlify、Cloudflare Pages、Nginx、对象存储静态网站或 CDN。

通用要求：

1. 构建命令为 `pnpm build`，发布目录为 `dist`。
2. 全站启用 HTTPS。
3. 如果后续引入 Browser Router，配置 SPA 回退到 `index.html`，但静态资源仍应正常返回。
4. 带哈希的 JS/CSS 可设置长缓存；`index.html` 不应永久缓存。
5. 部署后验证真实公网 URL，而不是只验证本机构建成功。
