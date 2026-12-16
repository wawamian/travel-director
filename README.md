# 旅行导演 · Trip Director

一个可交互、可演示的响应式网页原型：把一群人的模糊想法，变成一套能出发、能修改、能执行的旅行剧本。

## 立即预览

本次工作区的本地预览地址：

**[http://127.0.0.1:4173](http://127.0.0.1:4173)**

该地址只在这台电脑及预览服务运行时有效，不是公网地址。部署方法见 [部署指南](docs/DEPLOYMENT.md)。

## 已实现的原型流程

1. **需求输入**：自然语言、出发地、日期、人数和预算。
2. **三方案选择**：松弛版、均衡版、尽兴版，展示价格、步行、作息和取舍。
3. **导演工作台**：
   - 地图、时间轴、费用和节点详情联动
   - 未锁定节点拖拽排序
   - 修改开始时间、停留时长和费用
   - 锁定、删除、添加及替换节点
   - 按“起晚了 / 下雨了 / 想省钱”实际重排演示数据
   - 节奏与预算倾向调整
4. **多人协作展示**：成员偏好、必去项、预算和分享弹窗。
5. **手机执行模式**：下一站、外部地图导航、已到达、完整行程、动态预算及临时改戏。
6. **本地保存**：工作台修改保存在浏览器 `localStorage`，刷新后仍保留。

## 技术栈

- React 19
- TypeScript
- Vite 7
- Lucide 图标
- 原生 CSS 响应式布局
- Vitest 单元测试
- Playwright Core + 本机 Chrome 端到端验证

所有界面插画和示意地图均为本地 SVG/CSS，不依赖远程图片服务。

## 本地开发

### 环境要求

- Node.js 24（与 CI 和 Docker 镜像一致）
- pnpm 11

检查版本：

```bash
node --version
pnpm --version
```

如果没有 pnpm，可使用 npm 安装：

```bash
npm install -g pnpm
```

### 安装与启动

```bash
pnpm install
pnpm dev
```

打开终端显示的地址，默认是 `http://localhost:4173`。

```bash
# 单元测试
pnpm test

# 类型检查与生产构建
pnpm build

# 预览生产构建
pnpm preview
```

### 浏览器端到端验证

先保持预览服务在 `4173` 端口运行，再执行：

```bash
pnpm verify:ui
```

脚本默认使用 Windows 本机 Chrome。其他系统或自定义安装位置可设置 `CHROME_PATH`；预览地址可用 `PROTOTYPE_URL` 覆盖。验证截图保存在 `artifacts/`。

## 已验证

- TypeScript 类型检查通过
- Vite 生产构建通过
- 34 项前端单元测试通过（规划、API、AI 任务、真实数据映射、云端同步）
- 16 项真实浏览器检查通过
- 桌面与 390px 手机视口无横向溢出
- 浏览器运行错误：0

详细验证脚本：[verify-prototype.mjs](scripts/verify-prototype.mjs)。

## 截图

- [首页 · 桌面](artifacts/home-desktop.png)
- [方案选择 · 桌面](artifacts/plans-desktop.png)
- [导演工作台 · 桌面](artifacts/workspace-desktop.png)
- [执行模式 · 桌面](artifacts/live-desktop.png)
- [首页 · 手机](artifacts/home-mobile.png)
- [导演工作台 · 手机](artifacts/workspace-mobile.png)
- [执行模式 · 手机](artifacts/live-mobile.png)
- [账号与邀请码注册](artifacts/auth-desktop.png)
- [云端行程空状态](artifacts/trips-empty-desktop.png)

## 重要边界：默认是演示模式，正式 MVP 尚在验证

默认 `VITE_DEMO_ENABLED=true`，本地静态预览使用固定泉州数据，不调用真实 AI、账号或地图服务。演示价格、天气、营业信息与协作契合度不能作为出行依据。

仓库已增加 `server/`、PostgreSQL 迁移、邮箱验证、真实 POI/模型适配、云端保存和成员协作。设置 `VITE_DEMO_ENABLED=false` 后，前端使用真实 API，失败时不会自动回退到演示结果。该模式仍须完成：

- 真实 SMTP、高德 POI/walking 和模型服务现场验收
- 营业与预约人工核验、confirmed 行程确认流程的公测验证
- 数据删除、导出、注销和找回密码
- Linux Docker/Caddy、备份恢复、回滚与安全验收

当前没有支付、订单、酒店、机票或真实库存。正式公开上线前必须逐项通过[安全整改](docs/SECURITY_REVIEW.md)、[中国大陆发布门槛](docs/CHINA_LAUNCH.md)和[上线检查清单](docs/LAUNCH_CHECKLIST.md)。

## 项目结构

```text
travel-director/
├── src/
│   ├── components/
│   │   ├── HomePage.tsx       # 需求输入首页
│   │   ├── PlansPage.tsx      # 三方案选择
│   │   ├── Workspace.tsx      # 导演工作台与协作
│   │   ├── LiveMode.tsx       # 手机执行模式
│   │   └── Ui.tsx             # 品牌、插画、弹窗与通知
│   ├── lib/
│   │   ├── planner.ts         # 可测试的行程操作
│   │   └── planner.test.ts    # 单元测试
│   ├── App.tsx                # 页面状态与本地保存
│   ├── data.ts                # 泉州演示数据
│   ├── types.ts               # 领域类型
│   └── styles.css             # 完整视觉与响应式样式
├── docs/                      # 产品、开发、部署与上线文档
├── scripts/                   # 浏览器验证
├── artifacts/                 # 验证截图
├── dist/                      # 生产构建产物
└── package.json
```

## 常用修改入口

| 需求 | 修改位置 |
|---|---|
| 修改品牌文案与首页 | `src/components/HomePage.tsx` |
| 修改三个方案 | `src/data.ts` 的 `plans` |
| 修改演示城市和活动 | `src/data.ts` 的 `initialDays` |
| 修改省钱、下雨、起晚规则 | `src/lib/planner.ts` |
| 修改颜色和视觉 | `src/styles.css` 顶部的 CSS 变量 |
| 增加新页面 | 在 `src/types.ts` 扩展 `Screen`，并在 `App.tsx` 接入 |

重置本地演示数据：在浏览器开发者工具 Console 执行：

```js
localStorage.removeItem('trip-director-demo-v1')
location.reload()
```

## 下一步文档

1. [产品需求与验收标准](docs/PRODUCT.md)
2. [正式 MVP 架构决策](docs/ARCHITECTURE.md)
3. [从原型到正式产品的开发指南](docs/DEVELOPMENT.md)
4. [上线负责人准备清单](docs/FOUNDER_TASKS.md)
5. [中国大陆正式发布门槛](docs/CHINA_LAUNCH.md)
6. [GitHub、Vercel 与正式环境部署指南](docs/DEPLOYMENT.md)
7. [公测及正式上线检查清单](docs/LAUNCH_CHECKLIST.md)
8. [安全审查与整改](docs/SECURITY_REVIEW.md)
9. [验证报告](docs/TEST_REPORT.md)

法律页面定制草案（不可未经复核直接发布）：[隐私政策](docs/legal/privacy-draft.md)、[用户协议](docs/legal/terms-draft.md)。
