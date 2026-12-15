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

- Node.js 22.12+，推荐使用当前 LTS 版本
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
- 7 项规划逻辑单元测试通过
- 12 项真实浏览器检查通过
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

## 重要边界：这是高保真前端原型，不是完整交易平台

目前所有交互均在浏览器内运行，使用泉州示例数据。以下能力尚未接入真实服务：

- AI 不会根据任意输入调用大模型；生成流程始终进入同一套演示方案。
- 地图是路线示意图，不提供真实坐标、实时路况或路线规划。
- 日期、天气、价格、营业信息和预约状态均为演示内容，不构成真实报价或预订依据。
- 分享链接展示协作界面，但没有真实账号、权限、在线同步或多人数据库。
- “导航前往”会打开外部地图搜索，地点仍需用户自行核实。
- 没有支付、订单、酒店、机票或真实库存。

正式上线前必须完成 [开发指南](docs/DEVELOPMENT.md) 中的后端、数据与安全改造，并逐项通过 [上线检查清单](docs/LAUNCH_CHECKLIST.md)。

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
2. [从原型到正式产品的开发指南](docs/DEVELOPMENT.md)
3. [GitHub、Vercel 与正式环境部署指南](docs/DEPLOYMENT.md)
4. [公测及正式上线检查清单](docs/LAUNCH_CHECKLIST.md)
