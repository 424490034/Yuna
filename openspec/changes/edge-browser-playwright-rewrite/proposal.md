# Proposal: edge-browser-playwright-rewrite

// info: 废弃自研 Edge 浏览器模型操作实现（AutoPilot/PageController/PageOperator），按 VS Code 集成浏览器方案（Playwright + CDP + AI 快照 + 10 标准工具）重写模型浏览器操作内核。

## 一、问题背景

yuna 内置 Edge 浏览器与「AI 模型操作浏览器」能力当前为自研实现（演进脉络 F37 → F41）：

### 1.1 渲染层现状（src/renderer/src/features/edge/）

- `EdgeWebView/index.tsx`：`document.createElement('webview')` 创建 `<webview>`；`EdgeWebViewRef` 暴露 `executePageAction`（executeJavaScript 注入）、`captureScreenshot`（滚动分段+Canvas 拼接）、`getWebContentsId`、元素选择/整页捕获等。
- `AiSidebar/utils/pageOperator.ts` + `pageOperatorScripts/*`（5 个子模块）：自研页面操作 IIFE 脚本体系（click/type/scroll/select/hover/press/get_element_detail），走主进程 IPC → 渲染进程 → webview.executeJavaScript 往返。
- `elementSelectionScript.ts` / `pageCaptureScript.ts` / `highlightScript.ts`：元素选择、整页 DOM 提取、高亮标签脚本。
- 窗口：`src/main/utils/routerWin/edge/win.ts` L47 `webviewTag: true`。

### 1.2 主进程现状（src/main/utils/aiRuntime/）

- `edgeAI/edgePageAgent.ts`：observe→think→act 自循环（50 步上限，同 conversation 互斥锁），OBSERVE 用 AutoPilot `#hashID` 快照，THINK 用 streamText + agentStepTool 宏工具（zod 12 动作 union），ACT 经 `mapActionToTool` → TOOL_DISPATCH。
- `agents/edge/autoPilotBridge.ts`：主进程直注 `autopilot-v2-web-rpc.js` IIFE（源码 autopilot-src/，约 30 文件），提供快照引擎 + DOM 操作 RPC；`PageControllerBridge.ts` 为 F37 旧桥保留未删。
- `agents/edge/edgeIpc/`：conversationId(=tabId)→webContentsId 二级映射（渲染层 dom-ready 上报 `edge:update-webview-contents`）、IPC 动作/截图通道（pendingRequests Map + 分级超时）。
- `agents/edge/pageActionTools/`：autopilotDomTools（#hashID 体系）、pageScreenshotTool、pageGotoTool、pageTabTools、pageExecuteJavaScriptTool、agentStepTool；危险动作 `forceApproval: true` 走 F36 审批。

### 1.3 核心痛点

1. 双份注入脚本体系（渲染层 pageOperator + 主进程 AutoPilot）维护成本高，快照引擎/操作引擎均为自研、能力落后于 Playwright。
2. 能力缺口：无对话框/文件选择器接管（模态框导致动作挂起）、无 deferred result、无元素级 CSS 上下文、console 事件收集不完整、无网络策略过滤（prompt injection 风险）。
3. `playwright-core@1.59.1` 已在依赖中但 src/ 下零直接使用（仅 openclaw 打包脚本引用）。

## 二、目标（完成态）

1. 模型通过 `playwright.chromium.connectOverCDP`（自定义 transport = `webContents.debugger`）驱动**同一个真实可见**的 Edge webview 页面，用户界面实时看到操作效果。
2. 感知：`page.ariaSnapshot({ mode: 'ai' })` 替代 #hashID；`page_read` 返回标题/URL/快照/最近事件（console error/warning、pageerror、requestfailed、download）。
3. 操作：10 个标准浏览器工具（open/read/screenshot/navigate/click/type/hover/drag/handleDialog/runPlaywrightCode），aria-ref 或 selector 定位。
4. CSS：CDP 匹配规则 + 计算值 + 变量，压缩为模型友好文本（cssHelpers 逻辑重写移植 + jest 单测）。
5. 控制台：摘要带 error/warning/pageerror（按页隔离）；全量日志可取。
6. 安全：共享确认、网络策略双重过滤、F36 审批保留、对话框/文件选择器接管、会话隔离/释放、DevTools 冲突处理。
7. 删除旧实现（AutoPilot/PageController/PageOperator 及旧 IPC 动作通道），UI 与功能无回归。

## 三、范围与替换原则

**核心原则：整体替换，不做缝缝补补。** 以 VS Code 架构（platform/browserView 的服务分层 + 10 工具面）为蓝本，在 `agents/edge/edgePlaywright/` 新建一套完整、自洽的内核，作为模型操作浏览器的**唯一实现**：

- **重写而非改造**：`edgePageAgent` 的 observe→think→act 自循环、`agents/edge/` 的动作工具、AutoPilot 快照引擎、edgeIpc 动作/感知 IPC 通道，均不参与迁移——由新内核的等价模块整体替代，切换后直接删除。
- **不留兼容层**：不保留旧工具名适配桥、不做新旧双轨过渡、不为旧接口保留 shim；`mapActionToTool` 旧映射一并废弃，改由新工具注册表直接驱动。
- **唯一保留面**：`<webview>` 内核、Edge 浏览器外壳 UI、edgeIpcBridge 中与 UI 强耦合的 tab 管理注册映射（conversationId→webContentsId 作为新内核的输入复用）、F36 审批链（AnyAgentTool + forceApproval 是工具注册协议，非旧实现）。

具体范围：
- 主进程新增 `edgePlaywright/` 内核（连接/会话/感知/动作/工具/安全六层，对应 VS Code electron-main + node + workbench tools 三层职责）。
- 新自循环 agent（VS Code 工具面风格：模型直接调用 10 工具，替代旧宏工具自循环的内部分发）。
- 渲染层仅保留 UI 必需的元素选择/高亮；pageOperator 全链路废弃。

## 四、非目标

- 不嵌入 VS Code 工作台；不复制依赖 vscode 平台的代码（cssHelpers 等纯函数逻辑除外，注释全部重写脱敏）。
- 不切换 `<webview>` 为 `WebContentsView`（需另行确认的可选项）。
- 不改动 Edge 浏览器 UI 交互与样式；不引入新的大型依赖。
