## Why

同步 ClawX 0.5.1 中新增的 7 项核心功能，使 yuan-platform 具备内嵌浏览器、Office 文档预览、外部应用打开、会话状态增强、侧栏关注度指示器、ACP 轮次计时和会话目录管理等能力，补齐平台功能矩阵。

## What Changes

### 新增功能

1. **Web Browser 内嵌浏览器** — Electron 主进程注册 web-browser 服务（安全策略、独立 session、Cookie 管理），渲染进程创建 WebBrowser 组件（地址栏、工具栏、导航控制）
2. **Office Document Preview** — 新增 DOCX 预览组件（基于 docx-preview）和 PPTX 预览组件（基于 pptxviewjs），集成到文件预览体系
3. **Open-With 外部应用打开** — 附件和工作区文件支持通过外部应用打开，注册系统默认 handler 和自定义 handler
4. **Session Status 状态增强** — 会话状态类型扩展（active/archived/attention），侧栏状态指示器
5. **Session Attention 专注度管理** — 侧栏会话关注度指示器，自动标记近期活跃会话
6. **Turn Timing ACP 轮次计时** — 对话轮次耗时显示，从 session 历史计算轮次耗时
7. **Session Catalog 会话目录** — 会话目录管理，按时间和状态分组的目录索引

### 新增依赖

- `chart.js` — 图表库
- `docx-preview` — DOCX 文件预览
- `jszip` — ZIP 处理（Office 文件依赖）
- `pptxviewjs` — PPTX 文件预览

## Capabilities

### New Capabilities

- `web-browser`: Electron 内嵌浏览器，支持安全策略、独立 session、地址栏导航、Cookie 管理
- `office-preview`: Office 文档（DOCX/PPTX）文件预览
- `open-with`: 附件和工作区文件外部应用打开
- `session-status`: 会话状态类型和指示器
- `session-attention`: 侧栏会话关注度指示器
- `turn-timing`: ACP 对话轮次耗时显示
- `session-catalog`: 会话目录索引管理

### Modified Capabilities

_无。本次为新增功能，不涉及现有 spec 的行为变更。_

## Impact

### 后端 (src/main)

- `src/main/utils/nodeServer/server/` — 新增 `web-browser` 路由（导航、Cookie 清理）
- `src/main/utils/nodeServer/server/` — 新增 `files` 路由的 open-with 方法
- `src/main/utils/nodeServer/server/` — 新增 `sessions` 路由的 turnTimings 方法
- `src/main/utils/nodeServer/server/` — 新增 `settings` 路由的 workspaceLabels 持久化
- 需要新增 `web-browser-policy.ts` 和 `web-browser-session.ts` 模块

### 前端 (src/renderer)

- `src/renderer/src/components/` — 新增 `web-browser/` 组件目录
- `src/renderer/src/components/file-preview/` — 新增 `DocxViewer.tsx`、`PptxViewer.tsx`
- `src/renderer/src/features/openclaw/stores/` — 新增 `session-status.ts`、`session-attention.ts`、`session-catalog.ts`
- `src/renderer/src/features/openclaw/pages/Chat/` — 新增 `AcpTurnTiming.tsx` 等组件
- `src/renderer/src/features/openclaw/components/layout/Sidebar.tsx` — 集成 session attention 指示器
- `src/renderer/src/features/openclaw/pages/Chat/AcpFileCard.tsx` — 新增 open-with 按钮
- `src/renderer/src/hooks/host-api.ts` — 扩展 host-api 接口

### 依赖

- `package.json` 新增 `docx-preview`、`pptxviewjs`、`jszip`、`chart.js`
- `pnpm-lock.yaml` 自动更新
