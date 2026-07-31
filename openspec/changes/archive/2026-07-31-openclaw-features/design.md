---
archived-with: openclaw-features
status: archived
---

## Context

yuan-platform 已完成 ClawX 0.5.1 的 Bug 修复同步（openclaw-bugfix change），现需同步 7 项新增功能。当前平台架构：

- **后端通信**：使用 NodeServer（Express API）+ `LogicStrategyPattern` 注册 handler，渲染进程通过 `useRequest` hook 调用
- **文件预览**：已有 `FilePreviewBody` 组件，支持图片/文本/PDF/HTML/视频等格式
- **会话管理**：`useChatStore` 管理会话列表，`Sidebar` 按工作区分组
- **ACP 消息渲染**：`AcpMessageSegment` 和 `AcpAssistantTurn` 组件渲染对话消息

## Goals / Non-Goals

**Goals:**

- 完整同步 7 项新功能，确保功能对齐 ClawX 0.5.1
- 所有代码进行版权脱敏（不出现 ClawX 相关命名和标识）
- 新增 4 个依赖包并正确集成
- 后端按 NodeServer 路由规范注册，前端按组件化规范组织

**Non-Goals:**

- 不涉及 Web Browser 与 yuan-platform 已有 `edge` 功能的合并（两者定位不同：独立浏览器 vs 聊天内嵌预览器）
- 不涉及上述 7 项之外的 ClawX 0.5.1 功能
- 不涉及 UI 主题/样式的大幅变更

## 决策

### 1. Web Browser 架构

**决策**：直接复用 ClawX 方案，使用 Electron `<webview>` 标签。

- **主进程**：`web-browser-policy.ts`（`WebBrowserGuestRegistry` + 安全策略加固），`web-browser-session.ts`（独立 session 分区 `persist:openclaw-web-browser`）
- **主进程 API**：通过 NodeServer 路由注册 `webBrowser.navigate`、`webBrowser.clearCookies`、`webBrowser.clearSiteData`、`webBrowser.openExternal`
- **渲染进程**：`WebBrowserHost` 组件使用 `<webview>` 标签 + 地址栏 + 工具栏
- **BrowserWindow 配置**：开启 `webviewTag: true`

### 2. Office 文档预览

**决策**：使用 `docx-preview` 和 `pptxviewjs` 库，在渲染进程直接渲染。

- `DocxViewer`：接收 `ArrayBuffer`，使用 `docx-preview.renderAsync` 渲染到 DOM
- `PptxViewer`：接收 `ArrayBuffer`，使用 `pptxviewjs` 渲染每页为 Canvas
- 文件读取：通过 NodeServer `files.readWorkspaceBinary` 接口获取文件二进制
- 集成到 `FilePreviewBody` 的文件类型分发逻辑

### 3. Open-With 外部应用打开

**决策**：后端通过 NodeServer 注册 `files.listAttachmentOpenHandlers`、`files.openAttachmentWith`、`files.listWorkspaceOpenHandlers`、`files.openWorkspaceWith`、`files.revealWorkspaceFile`、`files.revealAttachment` 接口。

- 主进程使用 `shell.openPath` 和 `shell.openExternal` 配合系统默认 handler
- 渲染进程 `AcpFileCard` 组件添加「打开方式」按钮，弹出 handler 选择菜单
- 可执行文件安全检查：限制扩展名白名单

### 4. Session Status 状态增强

**决策**：在 `useChatStore` 中扩展 `session.status` 字段，新增 `active`、`archived`、`attention` 三种状态。

- `session-status.ts`：定义状态类型和状态转换逻辑
- 状态持久化：通过 `sessions.updateSettings` 持久化到 settings
- 侧栏渲染：根据状态显示不同颜色标记

### 5. Session Attention 专注度管理

**决策**：新增 `session-attention.ts` store，跟踪侧栏会话的专注度状态。

- 自动标记：最近 5 分钟有交互的 session 自动标记为 `attention`
- 手动标记：用户可手动固定/取消固定关注
- 侧栏集成：在 `Sidebar` 会话列表显示关注度指示器

### 6. Turn Timing ACP 轮次计时

**决策**：从 session 历史消息中计算轮次耗时。

- 后端：`sessions.turnTimings` 接口，遍历 session 消息计算用户消息到助手回复的耗时
- 前端：`AcpTurnTiming` 组件，在消息旁显示耗时（如 "2.3s"）
- 数据流：`useChatStore` → `turnTimings` 计算 → `AcpAssistantTurn` 渲染

### 7. Session Catalog 会话目录

**决策**：新增 `session-catalog.ts` store，按时间（今天/昨天/本周/更早）和状态分组索引。

- 目录分组：`useMemo` 从 `useChatStore.sessions` 派生
- 侧栏集成：替换 `Sidebar` 现有的简单列表，改为分组目录
- 支持搜索过滤

## 数据流

```
Web Browser:
  Renderer: WebBrowserHost → hostApi.webBrowser.navigate
    → IPC: browserHost.invoke('webBrowser:navigate')
    → Main: webBrowserApi.navigate() → BrowserView.loadURL()
    → callback: BrowserView url-updated → IPC → Renderer: address bar update

Office Preview:
  Renderer: FilePreviewBody → DocxViewer/PptxViewer
    → hostApi.files.readWorkspaceBinary
    → IPC → Main: filesApi.readWorkspaceBinary → fs.readFile
    → Buffer → IPC → Renderer: ArrayBuffer → renderAsync/render

Open-With:
  Renderer: AcpFileCard → "打开方式" → hostApi.files.listAttachmentOpenHandlers
    → IPC → Main: attachmentOpenWith.listHandlers → shell.openPath
    → Handler list → Renderer: 弹出菜单 → select handler
    → hostApi.files.openAttachmentWith → IPC → Main: shell.openPath

Session Status / Attention / Catalog:
  Renderer: useChatStore → session-status / session-attention / session-catalog stores
    → state updates → Sidebar re-render
    → persist: hostApi.sessions.updateSettings

Turn Timing:
  Renderer: Chat page → useChatStore.loadTurnTimings(sessionKey)
    → hostApi.sessions.turnTimings({sessionKey, limit: 10})
    → IPC → Main: sessionsApi.turnTimings → 遍历消息计算
    → Result → Renderer: AcpTurnTiming 渲染
```

## 依赖架构

```mermaid
graph TD
    A[Web Browser] --> B[主进程 BrowserView]
    A --> C[web-browser-policy.ts]
    A --> D[web-browser-session.ts]
    A --> E[NodeServer: webBrowser 路由]

    F[Office Preview] --> G[docx-preview]
    F --> H[pptxviewjs]
    F --> I[NodeServer: files.readWorkspaceBinary]

    J[Open-With] --> K[NodeServer: files 开放 handler]
    J --> L[shell.openPath]

    M[Session Status] --> N[useChatStore 扩展]
    M --> O[NodeServer: sessions.updateSettings]

    P[Session Attention] --> Q[新 store]
    P --> O

    R[Turn Timing] --> S[NodeServer: sessions.turnTimings]
    R --> T[AcpTurnTiming 组件]

    U[Session Catalog] --> V[新 store + useMemo 派生]
    U --> N
```

## Risks / Trade-offs

| 风险                                   | 缓解措施                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| Web Browser 安全策略不足，允许恶意 URL | 严格的协议白名单（仅 http/https），导航拦截，`will-navigate`/`will-redirect` 事件过滤 |
| Office 文档预览性能问题（大文件）      | 限制最大文件大小（50MB），分页渲染                                                    |
| Open-With 安全隐患（任意可执行文件）   | 扩展名白名单，禁止 .exe/.bat/.sh 等可执行文件通过预览打开                             |
| Session 状态变更频繁导致 re-render     | 使用 `React.memo` 包裹 Sidebar 子组件，`useMemo` 优化派生数据                         |
| docx-preview 和 pptxviewjs 可用性      | 提前验证库的 npm 下载量、维护状态、浏览器兼容性                                       |

## 版权脱敏

所有从 ClawX 同步的代码必须替换：

- `clawx` → `openclaw`（路径/文件名/变量名）
- `ClawX` → `OpenClaw`（注释/品牌名）
- `CLAWX_` → `OPENCLAW_`（环境变量前缀）
- 删除所有 `@copyright` 和 `@license` 注释
- 清理 `resources/scripts/` 中 PowerShell 脚本的版权头部
