# 21 Yuna 前端落点映射

> 覆盖 solution.md：10.6 surface 范式、10.7 改动清单
> 用途：把 Harness 界面落到 Yuna 现有前端体系的精确位置

## 1. 总览：三层结构

```
yuna:src/renderer/packages/ide/
  ├── harness.html                 ← 入口页（新增）
  ├── harnessEntry.tsx             ← 引导脚本（新增）
  └── src/features/harness/        ← 界面实现（新增目录）
        ├── index.tsx              ← 根组件（只做组装）
        ├── pages/                 ← 六个页面
        ├── components/            ← 页面内组件
        ├── hooks/                 ← 数据与交互
        ├── apis/                  ← 接口调用
        ├── types/                 ← 类型
        ├── utils/                 ← 工具
        └── styles/                ← 只写布局，不写颜色
```

**遵循项目规则**：根页面只做组装（读状态 + Provider + Content），业务逻辑全部在 Content 组件。

## 2. 入口层

### 2.1 harness.html

对齐 `file-browser.html` 的极简结构：

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="Content-Security-Policy" content="..." />
    <title>Yuna Harness</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./harnessEntry.tsx"></script>
  </body>
</html>
```

### 2.2 harnessEntry.tsx

必须执行的序列（见 18-panel-visual.md）：

```
1. 平台标识（data-platform）
2. hydrateLocalStore()
3. 读取主题快照
4. 写入 data-ui-style / data-color-scheme
5. applyAppearanceSettingsToDom()
6. 加载样式（index.css / tokens.css / theme-*.css / motion.css）
7. createRoot + 渲染 AppErrorBoundary + HarnessApp
```

**不加载**：monaco、xterm、antd-x 重依赖。

**建议**：先抽 `features/yuna/utils/themeBootstrap.ts`，`ideEntry.tsx` 与 `harnessEntry.tsx` 共用，防止初始化序列漂移。

## 3. 页面层

### 3.1 六个页面与文件

| 页面 | 文件 | 对应设计文档 |
|---|---|---|
| Overview | `pages/OverviewPage.tsx` | 17-panel-architecture.md |
| Source | `pages/SourcePage.tsx` | 17-panel-architecture.md |
| Trigger | `pages/TriggerPage.tsx` | 17-panel-architecture.md |
| Eval | `pages/EvalPage.tsx` | 17-panel-architecture.md |
| Execution | `pages/ExecutionPage.tsx` | 17-panel-architecture.md |
| Settings | `pages/SettingsPage.tsx` | 17-panel-architecture.md |

### 3.2 路由

```ts
// pages/route.ts
export const TABS = ['overview', 'source', 'trigger', 'eval', 'execution', 'settings'] as const
export type Tab = typeof TABS[number]

export type Route =
  | { page: 'overview' }
  | { page: 'source' }
  | { page: 'trigger'; id?: string; filter?: ThreadFilter }
  | { page: 'eval'; filter?: DecisionFilter }
  | { page: 'execution'; id?: string; filter?: TicketFilter }
  | { page: 'settings'; group: SettingsGroup; source?: string }
```

参考原型 `proto:src/client/route.ts#L11-L17`。路由记忆存 sessionStorage（原型同）。

### 3.3 页面内组件划分

**OverviewPage**：

```
OverviewPage
  ├── ProblemList          ← 系统问题（每项可行动）
  ├── AttentionTickets     ← 需要人行动的工单
  ├── ActivityStats        ← 24h 计数（数字 = 链接列表长度）
  └── ExecutorLoad         ← 执行器负载
```

**ExecutionPage**（核心页）：

```
ExecutionPage
  ├── StatusHead           ← Executor 状态 + 暂停开关
  ├── TicketFilters        ← 阶段筛选 Pills
  ├── TicketList
  │     └── TicketLine     ← 阶段标记 + 标题 + 动作按钮
  └── TicketDetail         ← 选中后的详情
        ├── ImmediateActions
        ├── OriginTrigger
        ├── DecisionSummary
        ├── MandateInfo       ← 授权（折叠）
        ├── WaitingInputs     ← 等待的 Input
        ├── SubscriptionList  ← 订阅的 Thread
        └── AssignmentHistory ← 派工历史（折叠）
```

参考原型 `proto:src/client/execution.tsx`、`ticket.tsx`。

## 4. 数据层

### 4.1 API 客户端

```ts
// apis/harnessApi.ts
export const harnessApi = {
  // 六个页面的数据
  getOverview: () => request('GET /ai/superagent/overview'),
  getSources: () => request('GET /ai/superagent/sources'),
  getThreads: (filter) => request('GET /ai/superagent/threads', { filter }),
  getDecisions: (filter) => request('GET /ai/superagent/decisions', { filter }),
  getTickets: (filter, limit) => request('GET /ai/superagent/tickets', { filter, limit }),
  getSettings: (group) => request('GET /ai/superagent/settings', { group }),

  // 动作
  stopTicket: (id, reason) => request('POST /ai/superagent/tickets/:id/stop', { reason }),
  retryTicket: (id) => request('POST /ai/superagent/tickets/:id/retry'),
  requeueTrigger: (id) => request('POST /ai/superagent/triggers/:id/requeue'),
  pauseExecutor: (paused) => request('POST /ai/superagent/executor/pause', { paused }),

  // 全局通道
  sendToMain: (text) => request('POST /ai/superagent/trigger', { source: 'ide', ... }),
}
```

**必须使用** `yuna:src/renderer/src/hooks/useRequest`（项目规则：渲染层 axios 强制用 useRequest，分页用 usePageRequest）。

### 4.2 实时更新

| 数据 | 方式 |
|---|---|
| 工单列表 | 轮询（`usePoll`，参考原型） |
| 工单详情 | 轮询 + 事件订阅 |
| 时间线实时 | `shell.subscribeIdeOpenParams` 类似机制，或复用 `ide-chat:event` |

**参考原型**：`proto:src/client/api.ts` 的 `usePoll`。轮询间隔建议 3-5 秒（面板不需要毫秒级实时）。

## 5. 状态与 Provider

```tsx
// index.tsx —— 根组件只做组装
export function HarnessApp() {
  const shell = useYunaShell()
  return (
    <HarnessDataProvider shell={shell}>
      <HarnessRouteProvider>
        <HarnessContent />
      </HarnessRouteProvider>
    </HarnessDataProvider>
  )
}

// HarnessContent.tsx —— 所有业务逻辑
function HarnessContent() {
  const { route, navigate } = useHarnessRoute()
  // 页面切换 + 全局动作
}
```

**遵循项目规则**：Feature 根页面仅组装，业务逻辑在 Content 组件。

## 6. 与现有组件的复用

| 需求 | 复用对象 |
|---|---|
| Select 下拉 | `features/yuna/components/common/VoidSelect.tsx` |
| 文件类型图标 | `features/yuna/components/common/fileTypeIcons.tsx` |
| 弹窗 | `features/yuna/components/common/*` 或 antd Modal（挂载到窗口容器） |
| 按钮 | 优先 `features/yuna/components/common/*` |
| 表格 | antd Table（通过 ConfigProvider 映射令牌） |

**项目规则**：`src/renderer` 下页面优先用 `src/renderer/src/components`，其次 antd。

## 7. 样式层

```
styles/harness.css  ← 只写布局（flex/grid/间距），零颜色
```

- 所有颜色走 `--void-*` 或 `tokens.css` 派生令牌
- 所有圆角走 `--radius-*`
- 所有字号走既有类或 `--void-*` 字体令牌
- 禁止内联样式（项目规则）
- 优先 styled-components 或既有 `ref-*` 类

**参考原型**：`proto:src/client/client.css` 只做布局，颜色全走 DSH 的 `dt-*` 令牌。

## 8. 双向互跳的渲染层落点

| 方向 | 触发组件 | 调用 |
|---|---|---|
| IDE → Harness | `features/yuna/components/agent/ConversationHeader` 加「查看所属工单」 | `shell.openWindow({ jump: { target: 'harness', threadId } })` |
| Harness → IDE | `features/harness/components/TicketDetail` 加「打开会话」 | `shell.openWindow({ jump: { target: 'ide', threadId } })` |
| 接收跳转 | `harnessEntry.tsx` 订阅 `subscribeIdeOpenParams` | 解析 `jump` → 定位到对应工单 |

**注意**：IDE 侧入口仅在「该会话确实属于某工单」时显示（solution.md 14 章第 4 条决策）。

## 9. 改动清单汇总

| 文件 | 类型 | 说明 |
|---|---|---|
| `packages/ide/harness.html` | 新增 | 入口页 |
| `packages/ide/harnessEntry.tsx` | 新增 | 引导脚本 |
| `packages/ide/src/features/harness/index.tsx` | 新增 | 根组件 |
| `packages/ide/src/features/harness/pages/*.tsx` | 新增 | 六页 |
| `packages/ide/src/features/harness/components/**` | 新增 | 组件 |
| `packages/ide/src/features/harness/hooks/**` | 新增 | hooks |
| `packages/ide/src/features/harness/apis/**` | 新增 | 接口 |
| `packages/ide/src/features/harness/types/**` | 新增 | 类型 |
| `packages/ide/src/features/harness/styles/harness.css` | 新增 | 布局样式 |
| `packages/ide/src/features/yuna/utils/themeBootstrap.ts` | 新增（抽取） | 主题初始化公共函数 |
| `packages/ide/ideEntry.tsx` | 改造 | 改用抽取的 themeBootstrap |
| `vite.config.ts` | 改造 | input 加 harness |
| `preload.ts` | 改造 | 加 harness.openWindow + jump 参数 |
| `dock.ts` | 改造 | 加 HarnessApp |
| `useSystemStart.ts` | 改造 | 加 openHarnessApp |
| `yunaAppWindow.ts` | 改造 | surface/kind 加 harness |
| `asyncWindow/manage.ts` | 改造 | parseLayoutSurface 白名单 |

## 10. 文件规模预估

| 层 | 文件数 |
|---|---|
| 入口（html + entry） | 2 |
| 根组件 + Content | 2 |
| 六个页面 | 6 |
| 页面内组件 | 约 15 |
| hooks | 约 6 |
| apis / types / utils | 约 5 |
| 样式 | 1 |
| **前端合计** | **约 37** |

## 11. 实施顺序（建议）

```
1. 抽 themeBootstrap，ideEntry 改用（重构，无行为变化）
2. harness.html + harnessEntry.tsx + 空壳 index.tsx
   → 验证：窗口能打开、主题正确、无白屏
3. 主进程 surface 扩展 + Dock 入口
   → 验证：Dock 点击能开窗、单例复用
4. 六个页面骨架（先用 mock 数据渲染布局）
   → 验证：切换标签、布局正确
5. 接真实 API（逐页接入）
6. 双向互跳
7. 明暗切换 + 像素级视觉核对
```

**第 4 步的 mock 需注意**：项目规则严禁 mock 功能。此处的 mock **仅用于布局验证的临时手段**，必须在第 5 步全部替换为真实接口，不得进入提交。

## 12. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 入口依赖 | 不加载 monaco/xterm | 复用 ideEntry 全部 | 减包体、加快首屏 |
| 主题初始化 | 抽公共函数 | 复制代码 | 防漂移 |
| 样式职责 | 布局与颜色分离 | 混合写 | 主题切换只改令牌 |
| 数据更新 | 轮询 3-5s | WebSocket 实时 | 面板无需毫秒级 |
| 根组件 | 只组装 | 含业务逻辑 | 遵循项目规则 |
