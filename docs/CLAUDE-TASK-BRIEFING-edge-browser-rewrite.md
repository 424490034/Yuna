# 任务发布说明：废弃自研 Edge 浏览器模型操作，按 VS Code 方案重写

> 用途：将本说明整段粘贴给 Claude（Claude Code / Claude Agent 任务发布）作为首个输入。
> 要求：Claude 先通读全文 → 复述任务理解 + 输出实施计划 → 经确认后再动手，且严格按「阶段 0 PoC 先行」执行。

---

## 一、任务标题

**在 yuan-platform 中用 VS Code 方案（Playwright + CDP + AI 快照 + 标准工具面）重写 Edge 浏览器内核与模型浏览器操作，并给出可验证的验收结果。**

## 二、项目背景

我在维护一个 Electron 应用（应用名 `yuna`，仓库 `D:\code\me\yuan-platform`，Electron 41，React 渲染层）。它内置了一个类似 Edge 的浏览器（下称 Edge 浏览器）和一个让 AI 模型操作该浏览器的能力。当前这两块是自研实现，维护成本高、能力有缺口。我希望参考 VS Code 官方的「集成浏览器 + 模型浏览器工具」实现（在仓库 `D:\code\vscode-main` 的 `src/vs/platform/browserView` 与 `src/vs/workbench/contrib/browserView`），用它的**方案与架构**重写这两块。

注意：**不是**把 VS Code 工作台嵌入进来，也不是直接复制 VS Code 的代码（那不可行，见"约束"）。你要做的是：按相同的技术路线（Electron `WebContentsView`/`<webview>` + `webContents.debugger` + Playwright `connectOverCDP` + AI 快照 + CDP CSS + 10 个标准浏览器工具 + 安全模型）在 yuan-platform 内重写。

## 三、任务目标（完成态定义）

1. 模型通过 Playwright（`connectOverCDP`）驱动**真实可见的** Edge 浏览器页面（用户能在界面上实时看到模型的操作效果）。
2. 模型获得以下能力（至少与验收清单一一对应）：
   - 打开/复用页面、导航（URL/历史/刷新）
   - **读取页面**（AI 快照 + URL/标题 + 最近事件：console 错误/警告、页面 JS 错误、网络失败、下载）
   - **获取 CSS**（元素级匹配样式 + 计算值 + CSS 变量，压缩成模型友好的文本）
   - **获取控制台输出**（error/warning 进 read_page 摘要；另有全量 console 日志）
   - **页面输入与点击**（点击/双击/左右中键、输入/按键/回车提交、悬停、拖拽）
   - 截图（视口或元素）
   - 处理模态对话框（alert/confirm/prompt）与文件选择器
   - 运行任意 Playwright 代码（含超时后续等待，deferred result）
3. 用户侧体验：保持现有 Edge 浏览器外壳（地址栏/书签/历史/标签栏/AiSidebar UI 与交互不变）；页面共享需用户确认；网络策略过滤、危险动作审批（现有 F36 机制）保留。
4. 删除/淘汰旧的自研实现（AutoPilot IIFE、PageController IIFE、PageOperator/IPC 动作通道等），并保证删除后功能不回归。

## 四、现状说明（供你先探索，关键文件）

> 建议先读这些文件再动手，不要凭空猜测。

**浏览器内核（渲染层）** `D:\code\me\yuan-platform\src\renderer\src\features\edge\`
- `components/EdgeWebView/index.tsx`：用 `document.createElement('webview')` 创建 Electron `<webview>`；`EdgeWebViewRef` 暴露 `executePageAction`（`webview.executeJavaScript` 注入脚本）、`captureScreenshot`（`webview.capturePage`）、`getWebContentsId` 等。
- `hooks/*`：`useTabManager`、`useWebViewControl`（新标签请求）、`useEdgePageActionIpc`（IPC 注册/动作/截图）。
- `components/AiSidebar/`：AI 面板，含 `pageOperator.ts`、`pageOperatorScripts/*`、`elementSelectionScript.ts`、`pageCaptureScript.ts`、`highlightScript.ts` 等自研页面脚本。
- 浏览器窗口：`D:\code\me\yuan-platform\src\main\utils\routerWin\edge\win.ts`（`webviewTag: true`）。

**模型操作浏览器（主进程）** `D:\code\me\yuan-platform\src\main\utils\aiRuntime\`
- `agents/EdgeAiAgent.ts`：Edge 场景 FeatureAgent，`chat()` 走 `edgeAI/edgePageAgent.ts`。
- `edgeAI/edgePageAgent.ts`：observe→think→act 自循环（最多 50 步，多 tab 并行感知）。
- `agents/edge/`：
  - `edgePageTools.ts`：工具注册；`pageActionTools/autopilotDomTools.ts`：AutoPilot DOM 工具（selector/#hashID：click/input/scroll/select_option/hover/press/get_element_detail/read_content/wait）；`pageScreenshotTool.ts`、`pageGotoTool.ts`、`pageTabTools.ts`、`pageExecuteJavaScriptTool.ts`、`agentStepTool.ts`。
  - `autoPilotBridge.ts`：注入 `autopilot-v2-web-rpc.js` IIFE，提供 DOM 操作 + 快照引擎。
  - `PageControllerBridge.ts`：page-agent IIFE（已被 AutoPilot 取代，保留未删）。
  - `edgeIpcBridge.ts` + `edgeIpc/`：`conversationId(=tabId) → webContentsId` 映射、IPC 动作/截图/标签管理。
- 相关：`package.json` 已有 `playwright-core@1.59.1`（需确认当前使用位置）。

**参照实现（只读参考，勿改）** `D:\code\vscode-main\`
- `src/vs/platform/browserView/`：`common/playwrightService.ts`（接口）、`node/playwrightService.ts`/`playwrightTab.ts`/`playwrightChannel.ts`（Playwright 服务：`connectOverCDP` 自定义 transport、`getSummary`、`invokeFunction`、deferred result、对话框）、`electron-main/browserView.ts`（控制台捕获 `getConsoleLogs`）、`electron-main/browserViewDebugger.ts`（CDP 会话）、`electron-main/browserViewFrameInspector.ts`（元素 CSS/DOM 提取）、`common/cssHelpers.ts`（CSS 压缩，纯函数可直接移植）。
- `src/vs/workbench/contrib/browserView/electron-browser/tools/`：10 个浏览器工具的 schema/描述/实现（`openBrowserTool`/`readBrowserTool`/`screenshotBrowserTool`/`navigateBrowserTool`/`clickBrowserTool`/`typeBrowserTool`/`hoverElementTool`/`dragElementTool`/`handleDialogBrowserTool`/`runPlaywrightCodeTool`）。
- 工具名枚举：`src/vs/platform/browserView/common/browserChatToolReferenceNames.ts`。

## 五、目标架构要点（重写后的形态）

```
yuan-platform
├─ 渲染层（保留 <webview> 内核，UI 不变）
│   ├─ Edge 浏览器外壳（地址栏/书签/历史/标签栏/AiSidebar）
│   └─ 页面操作统一改由主进程 Playwright/CDP 驱动（不再注入自研脚本、不再 IPC 往返）
├─ 主进程
│   ├─ PlaywrightService 等价物（每会话一个连接）：
│   │   playwright.chromium.connectOverCDP(自定义 transport)
│   │   transport = webContents.debugger（Edge 浏览器 webview 的 webContents）
│   │   getSummary / invokeFunction / replyToDialog / replyToFileChooser / waitForDeferredResult / disposeSession
│   ├─ 感知：page.ariaSnapshot({ mode: 'ai' })  → 替代 AutoPilot #hashID 快照
│   ├─ CSS：CDP CSS.getMatchedStylesForNode / getComputedStyleForNode + 移植 cssHelpers.ts
│   ├─ 控制台：webContents.on('console-message') + Playwright console/pageerror/requestfailed 事件
│   └─ 工具面：10 个标准浏览器工具（映射到现有 AnyAgentTool + zod + forceApproval）
└─ 安全（保留 + 对齐）
    ├─ 共享确认（首次共享弹窗）
    ├─ 网络策略过滤（对齐 VS Code IAgentNetworkFilterService）
    ├─ 危险动作审批（现有 F36，保留）
    └─ 对话框/文件选择器接管、会话隔离与释放
```

## 六、实施阶段（必须按顺序，阶段 0 通过后才进入阶段 1）

- **阶段 0（PoC，先行）**：在任意一个 Edge webview 的 webContents 上完成 `webContents.debugger.attach` + 自定义 CDP transport + `playwright.chromium.connectOverCDP`，验证：能拿到 `Page`、`ariaSnapshot({mode:'ai'})` 输出快照、`locator.click/fill` 生效、`console` 事件可收、CDP `CSS.getMatchedStylesForNode` 可返回。**把验证结果（代码 + 输出样例 + 是否通过的结论）作为交付物给我。**
- **阶段 1（模型操作层迁移）**：实现 PlaywrightService 等价物（getSummary/invokeFunction/对话框/deferred）+ 10 工具移植 + `edgePageAgent` 感知循环改用 AI 快照 + 提示词/agentStepSchema 改造。保留 `<webview>` 内核与全部 UI。
- **阶段 2（能力对齐）**：CSS 元素上下文（cssHelpers 移植）、console 日志、共享确认与网络策略、对话框接管、deferred result。
- **阶段 3（可选，需我确认后再做）**：把 `<webview>` 内核切换为 `WebContentsView`（改动面大，默认不做）。
- **阶段 4（清理）**：删除 AutoPilot/PageController/PageOperator 旧实现与旧 IPC 动作通道，回归测试。

## 七、验收清单（“完成”的定义，逐条勾选）

> 每完成一条，在交付报告里给出对应实现路径与验证方式（代码位置 / 测试 / 运行样例）。

### A. 内核与自动化
- [ ] A1 模型操作驱动的是**同一个真实可见**的 Edge 浏览器页面（用户界面能实时看到点击/输入/导航效果）。
- [ ] A2 Playwright 通过 `connectOverCDP` 连接成功，会话按 conversationId 隔离、会话结束释放。
- [ ] A3 页面导航后能力可自愈（重新取快照/引用，不残留失效状态）。
- [ ] A4 页面内模态对话框不再导致动作挂起；`handle_dialog` 可接受/拒绝/输入 prompt、可处理文件选择器。

### B. 感知与读取
- [ ] B1 `read_page`（或等价工具）返回：标题、URL、AI 快照、最近事件（console error/warning、pageerror、requestfailed、下载）。
- [ ] B2 快照元素引用（aria-ref）可直接用于后续 click/type 等动作。
- [ ] B3 动作完成后返回的是稳定状态（等导航/资源加载完成，最多 5s）。

### C. CSS 与元素上下文
- [ ] C1 可获取元素匹配 CSS 规则（author 来源为主）+ 计算值 + CSS 变量引用，输出为压缩文本。
- [ ] C2 元素上下文含：HTML Path（祖先链）、Outer HTML、CSS、尺寸/位置。
- [ ] C3 `cssHelpers` 移植逻辑有单元测试（margin/padding 简写合并、UA 标注、变量收集）。

### D. 控制台输出
- [ ] D1 `read_page` 摘要能带出 console 错误/警告与页面 JS 错误（按页隔离，导航后清空或增量）。
- [ ] D2 有全量 console 日志获取能力（对应 VS Code `getConsoleLogs`）。

### E. 页面操作
- [ ] E1 点击（含双击、左/右/中键）、输入（文本/按键/回车提交）、悬停、拖拽可用，均可用 ref 或 selector 定位。
- [ ] E2 导航：URL / back / forward / reload 可用，新标签/标签切换沿用现有 tab 管理。
- [ ] E3 截图：视口截图与元素截图返回可用图片（JPEG），无 IPC 往返。
- [ ] E4 `run_playwright_code`：任意 `async(page)=>…` 可执行；超时返回 `deferredResultId`，可用其续等；执行前有确认。

### F. 安全与信任
- [ ] F1 页面共享需用户确认；未共享页面模型不可读/操作。
- [ ] F2 网络策略：被禁止域名不向模型泄露标题/URL/日志/快照。
- [ ] F3 危险动作审批（现有 F36 forceApproval）在迁移后仍然生效。
- [ ] F4 模型动作与用户 F12 DevTools 冲突有明确处理（互斥/降级）。

### G. 兼容与回归
- [ ] G1 现有 Edge 浏览器 UI（地址栏/书签/历史/标签栏/AiSidebar）功能无回归。
- [ ] G2 多 tab 打开/切换/关闭、后台 tab 感知行为与迁移前一致或更好。
- [ ] G3 旧实现（AutoPilot/PageController/PageOperator 及旧 IPC 动作通道）已删除，无残留引用。
- [ ] G4 `playwright-core` 版本固定（当前 1.59.1）并记录升级注意事项（AI 快照为实验 API）。

## 八、约束与红线（不可违反）

1. **不要**尝试把 VS Code 工作台嵌入 yuan-platform；**不要**直接把 `src/vs/**` 的代码整目录复制（它依赖 vscode 平台，拷贝不可行）。
2. 渲染层浏览器 UI 默认**不改**；`<webview>` 内核默认**保留**（阶段 3 换 `WebContentsView` 需我明确同意）。
3. 工具注册沿用现有 `AnyAgentTool` + zod schema + `forceApproval` 审批体系；工具名可保持 `page_` 前缀（对齐现有 `mapActionToTool`）。
4. 不引入新的大型依赖（`playwright-core` 已有；如需其它库先说明理由）。
5. 保持代码风格与现有注释规范（文件头 `// info` 说明、中文注释）一致。
6. 所有涉及删除旧实现的操作，先确认无引用（grep 验证）再删。

## 九、风险提示（遇到先报告，不擅自绕路）

- **R1 CDP 传输可行性**（最高）：`webContents.debugger` 单 attach；若用户已开 DevTools 会冲突。若阶段 0 不通过，停下来报告，不要换方案硬做。
- **R2 AI 快照稳定性**：`ariaSnapshot({ mode: 'ai' })` 与 `_track` 是未公开选项，需在 1.59.1 实测（含中文页面）。
- **R3 多 tab 并行感知**：切到 Playwright 会话模型后需重新设计感知循环与 page 生命周期。
- **R4 感知格式变化**：`#hashID` → aria-ref 会连锁影响 agentStepSchema、提示词、元素上下文、审批展示。

## 十、交付物（最终报告需包含）

1. 阶段 0 PoC 结果（代码 + 输出样例 + 通过/失败结论）。
2. 每个阶段的实现摘要：改了哪些文件（路径）、新增哪些模块、删了哪些文件。
3. 按第七节验收清单逐条勾选并附验证方式。
4. 新增/修改的单元测试与运行结果。
5. 遗留问题与后续建议（含 playwright-core 升级注意事项）。

## 十一、工作方式约定

- 先读「四、现状说明」列出的文件，再读「五、目标架构」，最后读「六、实施阶段」。
- **动手前**先输出：任务理解（用你自己的话复述目标）、风险点、阶段 0 的实施计划，等我确认后再写代码。
- 每个阶段完成一个交付点；阶段 0 无论成败都要先汇报，再决定是否继续。
- 遇到不明确处（范围、取舍、依赖）先提问，不要自行扩大或缩小任务。
