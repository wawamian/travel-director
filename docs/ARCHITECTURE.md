# 正式 MVP 架构决策（ADR）

日期：2026-12-15
状态：已确定基础路线，等待云资源与第三方账号

## 1. 决策

采用：

```text
React + TypeScript + Vite
        │ 同源 HTTPS
        ▼
中国大陆腾讯云 CVM / Docker / Caddy
        ├─ /           → Vite dist / SPA fallback
        └─ /api/*      → Fastify API
                            ├─ PostgreSQL（同地域、同 VPC 托管实例）
                            ├─ 地图 / POI 服务端 API
                            ├─ 国内可调用的合规模型 API
                            └─ 邮件服务商
```

首版使用邮箱 + 邀请码、HttpOnly 会话 Cookie、数据库版本号 + 乐观锁 + 短轮询协作。暂不引入 WebSocket、Kubernetes、复杂微服务或公开注册。

## 2. 为什么不是直接 Serverless / CloudBase

CloudBase 能降低服务器运维成本，也支持静态托管、Docker 云托管和 PostgreSQL。但当前路线更看重：

- Fastify + PostgreSQL 的可迁移性
- 自有协作同步和后台任务控制
- 同域 Caddy、持久化任务、备份和部署流程的明确性
- 不依赖 CloudBase PostgreSQL 实时推送的 Private Alpha 能力

官方资料显示 CloudBase PostgreSQL 实时推送目前为 Private Alpha，且不建议用于生产链路。因此首版使用自有版本控制与短轮询。

参考：

- [CloudBase 平台概述](https://cloud.tencent.com/document/product/876/46894)
- [CloudBase PostgreSQL 实时推送公告](https://docs.cloudbase.net/changelog/updates/postgresql-realtime-private-alpha)
- [CloudBase 自定义域名](https://docs.cloudbase.net/service/custom-domain)

## 3. 为什么是 CVM 而不是单机轻量服务器

轻量服务器适合低成本的单机公测，但轻量服务器与普通 VPC 云数据库的内网互通需要额外网络配置。为了托管 PostgreSQL、备份和后续扩展，首版直接选择 CVM 更省心。

- [轻量与 CVM 对比](https://cloud.tencent.com/document/product/1207/44375)
- [轻量与 VPC 云数据库网络 FAQ](https://cloud.tencent.com/document/product/877/18743)
- [轻量 Docker CE 镜像](https://cloud.tencent.com/document/product/1207/60423)

CVM 可从适合邀请制的较小规格起步，实际容量必须压测后确定。单 CVM 是单点，不应被宣传为高可用；扩大规模后再引入应用副本、负载均衡和数据库高可用。

## 4. 数据库与网络

- PostgreSQL 使用托管实例，与 CVM 同地域、同 VPC。
- 安全组仅公开 80/443；SSH 仅允许管理 IP。
- PostgreSQL 5432 与 Fastify 3001 不对公网开放。
- 数据库使用独立低权限业务账号，不用管理员账号连接应用。
- 自动备份与按时间点恢复之外，定期 `pg_dump` 到私有 COS，并做恢复演练。

参考：

- [腾讯云 PostgreSQL 备份](https://cloud.tencent.com/document/product/409/33945)
- [腾讯云 PostgreSQL 安全组](https://cloud.tencent.com/document/product/409/54749)
- [腾讯云 PostgreSQL 克隆恢复](https://intl.cloud.tencent.com/zh/document/product/409/46147)

## 5. 应用边界

### 账号

- 邮箱 + 邀请码，邀请码只存哈希，设置有效期和次数。
- 密码只存加盐哈希；会话 token 只存哈希，可撤销。
- Cookie：HttpOnly、SameSite=Lax，生产 Secure。
- 注册、登录、生成接口限流；Cookie 变更请求仍需 Origin/CSRF 防护。

### 行程与协作

- `trips.revision` 防止并发覆盖。
- 每次修改写 `trip_events`，用于同步、审计和后续撤销。
- 权限：owner、editor、voter、viewer；所有检查在服务端完成。
- 首版不依赖第三方实时推送；客户端短轮询并处理冲突。

### AI 与地图

- 地图 WebService Key、模型 Key、SMTP 密码、数据库连接串只在服务端。
- AI 只能从真实候选 POI 中选择；输出通过 JSON Schema / Zod 校验。
- 时间、路线和费用由确定性代码与地图服务计算，不由模型猜测。
- 生成任务应持久化，支持超时、幂等、额度与成本上限。
- 服务未配置或失败时明确降级，不用演示数据冒充真实生成。
- 地图正式商用授权、配额与数据再展示条款在上线前确认。
- POI、walking 路线和静态地理 PNG 均通过服务端高德适配层访问；Key 不下发浏览器。
- 静态地图按 trip 成员鉴权，校验 PNG 签名/大小并私有短缓存；无坐标不返回示例图。

参考：[腾讯位置服务配额与授权](https://lbs.qq.com/quotaImprove)、[高德 Web 服务 POI](https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch)。

## 6. 中国大陆上线关键路径

1. 确定备案主体。
2. 注册并实名域名。
3. 购买满足备案要求的中国大陆云资源。
4. 提交 ICP 备案，同时完成开发、预发布和恢复演练。
5. 完成地图授权、模型服务与 AI 登记适用性确认、隐私与安全验收。
6. ICP 获批后配置 DNS/HTTPS、备案号和监控，开放邀请制公测。
7. 网站开通后按当时要求完成公安联网备案。

邀请制公测不属于 ICP 备案豁免。参考：

- [轻量服务器备案说明](https://cloud.tencent.com/document/product/1207/45756)
- [腾讯云备案流程](https://cloud.tencent.com/document/product/243/18909)
- [备案域名要求](https://cloud.tencent.com/document/product/243/18905)
- [备案号悬挂](https://cloud.tencent.com/document/product/243/61412)

## 7. AI 与数据合规

- 使用境内可调用的合规模型服务，确认应用是否需要属地登记及模型信息公示。
- 按适用规则添加 AI 生成内容的显式/隐式标识。
- 不默认把同行人、精确位置和完整私密行程发送给境外模型。
- 上线隐私政策、第三方服务清单、删除/导出/注销与投诉处置渠道。

参考：

- [生成式人工智能服务管理暂行办法](https://www.gov.cn/zhengce/202311/content_6917778.htm)
- [人工智能生成合成内容标识办法](https://www.cac.gov.cn/2025-03/14/c_1743654684782215.htm)
- [网络数据安全管理条例](https://www.gov.cn/zhengce/zhengceku/202409/content_6977767.htm)

## 8. 明确的首版限制

- 单 CVM，不承诺高可用。
- 邀请制，不开放无限 AI 调用。
- 1 个首发城市，逐步增加，不追求全球覆盖。
- 不做支付、公开社区、连续定位或陌生人社交。
- 真实服务未通过验收前，演示模式不能作为正式模式替代。
