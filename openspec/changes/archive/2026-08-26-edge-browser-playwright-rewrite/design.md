---
archived-with: 2026-08-26-edge-browser-playwright-rewrite
pulse_change: edge-browser-playwright-rewrite
role: technical-design
canonical_spec: openspec
---

# Design Doc: edge-browser-playwright-rewrite（技术设计）

// info: 以 VS Code 集成浏览器架构为蓝本整体重写模型浏览器操作内核的技术设计文档；新建完整自洷新内核，验收通过后一次性切换并删除全部旧实现。

## 0. 已确认决策记录（brainstorming 结论）

| 决策点        | 结论                                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 替换策略      | 整体替换，不做缝缝补补；无兼容桥、无双轨、无 #hashID 残留                                                                                                    |
| 架构保真度    | **严禁简化**：VS Code 组/audience、子 target 发现、frame inspector、会话五模块等模型操作链路上的机制全部等价实现                                             |
| 旧代码复用    | **模型操作页面的逻辑旧版代码全部弃用、禁止复用**（含 edgeIpcBridge 动作/感知/会话映射对模型的供给、pageOperator 全家、AutoPilot 全家、edgePageAgent 自循环） |
| 连接方案      | 方案 A 变体：组机制完整实现，每 conversationId 一个 BrowserViewGroup 等价物（CDP browser 端点），transport 直连 webview webContents.debugger                 |
| 工具调用范式  | 标准 tool-call 直调 10 工具（废弃 agentStepTool 宏工具 + mapActionToTool）                                                                                   |
| 步数上限      | 50 步（沿用）                                                                                                                                                |
| 截图          | 主进程 Playwright/CDP 截图（JPEG），废弃渲染层滚动分段拼接                                                                                                   |
| 网络过滤默认  | 两列表皆空 = 全拒绝（对齐 VS Code 安全优先）                                                                                                                 |
| 多 tab 感知   | 分层：当前 tab 全量 AI 快照，后台 tab 仅 url+title                                                                                                           |
| agent 位置    | 内聚 edgePlaywright/（agent + 工具 + 服务）                                                                                                                  |
| 页面共享默认  | 默认不共享，用户显式共享后才可读/操作（audience 机制驱动）                                                                                                   |
| run_code 权限 | vm 隔离 + 会话内首次确认后自动放行                                                                                                                           |

## 1. 替换原则（最高约束）

- 架构对齐 VS Code 四层完整机制：platform 契约层（类型/组契约/CSS/网络过滤）→ electron-main 层（debugger/CDP target/inspector/组服务）→ node 层（PlaywrightService/PlaywrightTab）→ workbench 工具面，在 yuan-platform 主进程内等价落位。
- **严禁简化**：模型操作链路上的 VS Code 机制（组=CDP browser 端点、audience 授予/动态进出、Target.setAutoAttach 子 target 发现、OOPIF frame inspector、命令拦截器链、deferred result、会话生命周期）全部实现；落位差异（如 yuan 工具与服务同进程、无 shared process）是进程边界事实，不是机制简化。
- **旧代码零复用**：模型操作页面的全部旧逻辑弃用——edgePageAgent 自循环、agentStepTool/mapActionToTool、AutoPilot 全家（bridge/src/rpc）、PageController、pageOperator 全家、edgeIpc 的动作/感知通道与 sessionMappings 对模型的供给。新内核自建：页面注册（tabId→webContents 的获取改由新内核页面注册表承担）、感知、操作、审批展示全链路。
- 保留白名单（仅 UI 外壳，非模型链路）：`<webview>` 内核与 Edge 外壳 UI（地址栏/书签/历史/标签栏）；F36 审批链与 AnyAgentTool+zod 协议（工具注册协议，非旧实现）。

## 2. VS Code 完整架构蓝本（映射基准）

### 2.1 VS Code 侧架构全景（三层 + 组机制 + 初始化链）

```
VS Code 集成浏览器架构
├─ platform 层（进程无关契约）
│  ├─ common/browserView.ts        # 核心类型：BrowserViewCommandId、IElementData、
│  │                               #   owner(user|agent(sessionId))、audience 授予/匹配、
│  │                               #   SharingState(Unavailable/NotShared/Shared)、file 信任根
│  ├─ common/browserViewGroup.ts   # IBrowserViewGroup：一组视图=一个独立 CDP "browser" 端点；
│  │                               #   组成员按 audience 匹配或显式 browserIds 白名单
│  ├─ common/browserSession.ts契约 # global/workspace/ephemeral 三种会话分区
│  ├─ common/cssHelpers.ts         # CSS 压缩纯函数
│  ├─ common/playwrightService.ts  # IPlaywrightService 接口 + IInvokeFunctionResult
│  ├─ common/networkFilter(独立)   # IAgentNetworkFilterService + 配置 schema
│  │                               #   （chat.agent.networkFilter 开关 + allowed/denied 域名数组）
│  └─ electron-browser/preload     # worldId 999 isolated world：元素选择器/区域截图/评论 UI/
│                                  #   键盘转发/元素弱引用跟踪/frame token 上报
├─ electron-main 层（主进程实现）
│  ├─ browserView.ts               # 视图实体：layout/loadURL/getConsoleLogs/audience 管理
│  ├─ browserViewDebugger.ts       # webContents.debugger 封装：attach + Target.setAutoAttach
│  │                               #   + setDiscoverTargets + 命令拦截器链 + 对话框清理
│  ├─ browserViewCDPTarget.ts      # 子 target 抽象（page/iframe/worker 均可）
│  ├─ browserViewInspector.ts      # 跨 frame 编排：preloadReady frameToken ↔ CDP session 绑定
│  ├─ browserViewFrameInspector.ts # 单 frame 元素检查：DOM/CSS/Overlay 域 + 节点数据提取
│  ├─ browserViewEmulator.ts       # 设备仿真：拦截 Emulation.setDeviceMetricsOverride 等 +
│  │                               #   Input.* 坐标缩放
│  ├─ browserViewGroup.ts          # 组=CDP browser 端点：viewTargets 注册、audience 动态进出、
│  │                               #   createTarget/closeTarget/createBrowserContext
│  ├─ browserViewGroupMainService.ts # 组生命周期服务（DisposableMap<groupId, group>）
│  ├─ browserViewMainService.ts    # 视图注册表 + 窗口配置同步 + 事件转发 + 右键菜单
│  └─ browserSession*.ts           # 会话分区/证书信任/历史/权限/tunnel 代理五大子模块
├─ node 层（shared process）
│  ├─ playwrightService.ts         # connectOverCDP(自定义 transport) + invokeFunction(vm)
│  │                               #   + deferred result + Page↔viewId 匹配 + 会话生命周期
│  ├─ playwrightTab.ts             # 单 Page 包装：事件缓冲 + safeRun + getSummary
│  └─ playwrightChannel.ts         # IPC channel：按窗口 ctx 惰性创建服务实例
└─ workbench 层（渲染进程 UI + 工具面）
   ├─ browserEditor/browserView.contribution.ts + 17 个 feature（导航/标签/收藏/历史/权限/
   │   仿真/查找/缩放/DevTools/错误页/chat 集成/远程/自动重载…）
   └─ electron-browser/tools/      # 10 工具 + share carousel + 会话结束销毁
```

**初始化链**：主进程服务注册 → ProxyChannel IPC → workbench 编辑器注册 → 窗口配置同步（theme/proxy/信任根）→ BrowserSession.configure（权限 handler + preload 注册 + file 信任拦截）→ 视图创建 fire onDidCreateBrowserView → preload frameToken ↔ CDP session 绑定 → agent 工具经 PlaywrightChannel → GroupMainService.createGroup（audience 过滤）→ connectOverCDP。

### 2.2 yuan-platform 映射表（VS Code 组件 → 新内核，一一定位；严禁简化，模型链路全部等价实现）

| VS Code 组件                                        | 职责                                                                                                    | yuan-platform 落位                                      | 说明                                                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| common/browserView.ts 类型                          | 核心类型契约（owner/audience/SharingState/IElementData）                                                | types.ts                                                | 等价重写                                                                                                                                |
| common/browserViewGroup.ts 契约                     | 组契约（audience/ids 过滤、动态事件）                                                                   | types.ts + edgeViewGroup.ts                             | 等价重写                                                                                                                                |
| electron-main/browserViewGroup.ts                   | 组=CDP browser 端点、viewTargets 注册、audience 动态进出、createTarget/closeTarget/createBrowserContext | edgeViewGroup.ts + edgeViewGroupService.ts              | **等价实现**：每 conversationId 一组，组内视图按 audience 授予动态进出                                                                  |
| electron-main/browserViewGroupMainService.ts        | 组生命周期服务                                                                                          | edgeViewGroupService.ts                                 | 等价实现                                                                                                                                |
| electron-main/browserViewDebugger.ts                | debugger 封装 + attach + setAutoAttach/setDiscoverTargets + 命令拦截器链 + 对话框清理                   | edgeViewDebugger.ts                                     | **等价实现**：含子 target 发现与拦截器链框架（拦截器首版注册 Emulation.setDeviceMetricsOverride 防崩 + 对话框后清理，框架支持后续扩展） |
| electron-main/browserViewCDPTarget.ts               | 子 target 抽象（page/iframe/worker）                                                                    | edgeViewCDPTarget.ts                                    | 等价实现                                                                                                                                |
| electron-main/browserViewInspector.ts               | 跨 frame 编排（frame ↔ CDP session 绑定）                                                               | edgeViewInspector.ts                                    | 等价实现（frame token 机制：新内核自有 preload 注入 token，经 Runtime.evaluate 探测绑定）                                               |
| electron-main/browserViewFrameInspector.ts          | 单 frame 元素检查（DOM/CSS/Overlay 域）                                                                 | edgeViewFrameInspector.ts                               | 等价实现（含 OOPIF：onTargetDiscovered 发现 iframe target 时 attach 专属 session）                                                      |
| electron-main/browserViewEmulator.ts                | 设备仿真（Emulation 拦截 + Input 坐标缩放）                                                             | edgeViewEmulator.ts                                     | **等价实现**（拦截器链已具备；仿真 UI 入口后续可选，机制先落地）                                                                        |
| browserViewMainService.ts（模型相关部分）           | 视图注册表 + audience 事件转发                                                                          | edgeViewRegistry.ts                                     | 等价实现：新内核自有页面注册表（tabId→webContents，监听渲染层通用 webview 创建/销毁事件，不复用 edgeIpcBridge sessionMappings）         |
| browserSession*.ts                                  | 会话分区/证书信任/历史/权限/代理                                                                        | edgeSession*.ts（新内核内）                             | 等价实现（按 yuan 场景裁剪输入源：证书信任/权限 handler 落地；历史沿用 Edge UI 存储；tunnel 代理留接口）                                |
| preload-browserView.ts                              | 元素选择/高亮/token 上报（模型链路部分）                                                                | 新内核自有 preload 脚本（edgePreload.ts 生成注入）      | **等价实现**（token 上报 + 元素拾取协议；不复用渲染层 elementSelectionScript）                                                          |
| node/playwrightService.ts                           | connectOverCDP + invokeFunction(vm) + deferred + Page 匹配                                              | edgePlaywrightService.ts + deferredResults.ts           | 等价重写；Page↔viewId 匹配经 targetInfo 自有字段（对齐 vscodeBrowserViewId 方案：新内核 createTarget 时注入 viewId）                    |
| node/playwrightTab.ts                               | 事件缓冲 + safeRun + getSummary                                                                         | playwrightTab.ts                                        | 等价重写                                                                                                                                |
| node/playwrightChannel.ts                           | 渲染↔shared process IPC                                                                                 | 无需独立文件（yuan 工具与服务同在主进程，直接函数调用） | 进程边界事实，非机制简化；服务接口签名对齐 IPlaywrightService                                                                           |
| workbench/tools/ 10 工具 + share carousel           | 工具面                                                                                                  | tools/ 10 文件 + 共享确认弹窗（复用 F36 审批 UI 通道）  | 等价重写；carousel 对齐：open 未共享页时经审批通道询问用户共享                                                                          |
| networkFilterService + 配置 schema                  | 域名过滤                                                                                                | networkFilter.ts + 应用设置项                           | 等价实现（开关 + allowed/denied 数组，空=全拒绝，LRU 缓存）                                                                             |
| browserViewMainService 窗口配置/右键菜单/17 feature | UI 集成                                                                                                 | 现有 Edge 外壳承担（非模型链路）                        | UI 已有等价物，不重复建设                                                                                                               |

### 2.3 映射结论

- **模型操作链路 100% 等价实现**：组/audience 机制、debugger 子 target 发现、CDP target 抽象、跨 frame inspector、OOPIF 支持、命令拦截器链、设备仿真机制、会话五模块、preload token、PlaywrightService、PlaywrightTab、10 工具、networkFilter、deferred result——全部落位新文件。
- **进程边界差异**（非简化）：无 shared process → playwrightChannel 退化为同进程直调，服务接口不变；无 workbench → 工具注册走 yuan AnyAgentTool 协议。
- **UI 外壳复用**（非模型链路）：Edge 地址栏/书签/历史/标签栏、右键菜单、F36 审批 UI。
- **旧模型链路零复用**：edgeIpcBridge 动作/感知通道与 sessionMappings、AutoPilot、PageController、pageOperator、edgePageAgent 自循环——全部弃用，新内核自建页面注册表与全链路。

**依赖说明**：无需新增安装。`playwright-core@1.59.1` 已在 package.json 依赖中（此前未被 src/ 使用，本变更首次启用）；走 `connectOverCDP` 连接既有 webview，**不需要** `playwright install` 下载浏览器二进制；其余依赖（electron/zod/Node vm）均为已有依赖，符合「不引入新的大型依赖」约束。

## 3. 文件布局（全部新文件）

```
src/main/utils/aiRuntime/agents/edge/edgePlaywright/
├── types.ts                    # 全模块类型契约（owner/audience/SharingState/IElementData/组契约/工具参数/错误码）
│
│ —— electron-main 等价层 ——
├── edgeViewDebugger.ts         # §4 debugger 封装：attach + setAutoAttach/setDiscoverTargets + 命令拦截器链
├── edgeViewCDPTarget.ts        # §4 子 target 抽象（page/iframe/worker）
├── edgeViewGroup.ts            # §5 组=CDP browser 端点：viewTargets 注册、audience 动态进出、createTarget/closeTarget/createBrowserContext
├── edgeViewGroupService.ts     # §5 组生命周期服务（DisposableMap 等价）
├── edgeViewRegistry.ts         # §5 页面注册表：tabId→webContents（自有，监听通用 webview 生命周期事件；禁用 edgeIpcBridge sessionMappings）
├── edgeViewInspector.ts        # §6 跨 frame 编排：preload frameToken ↔ CDP session 绑定
├── edgeViewFrameInspector.ts   # §9 单 frame 元素检查（DOM/CSS/Overlay 域，含 OOPIF）
├── edgeViewEmulator.ts         # 设备仿真机制（Emulation 拦截 + Input 坐标缩放；UI 入口后续可选）
├── edgePreload.ts              # §6 新内核自有 preload 脚本生成（frame token 上报 + 元素拾取协议）
├── edgeSession.ts              # 会话分区/证书信任/权限 handler（新内核内等价实现）
│
│ —— node 等价层 ——
├── edgePlaywrightService.ts    # §5 连接 + invokeFunction(vm) + deferred + Page 匹配（targetInfo 注入 viewId）
├── playwrightTab.ts            # §6 感知层：事件缓冲 + safeRun + getSummary
├── deferredResults.ts          # §8 deferred result
│
│ —— 共享纯函数 ——
├── elementContext.ts           # §9 元素上下文（调度 FrameInspector）
├── cssCompressor.ts            # §9 CSS 压缩纯函数
├── cssCompressor.test.ts       # jest 单测
├── networkFilter.ts            # §7 网络过滤
│
│ —— 工具面与循环 ——
├── agentLoop.ts                # §10 新自循环
├── promptTemplates.ts          # aria-ref 引用说明片段
└── tools/                      # §11 工具面（10 文件 + index.ts）
```

## 4. 连接层（edgeViewDebugger.ts + edgeViewCDPTarget.ts）

- `attachDebugger(webContents)`：`debugger.attach('1.3', 'yuna-edge-agent')`；已 attach（用户 DevTools）抛 `EDGE_CDP_ATTACH_CONFLICT`，提示关闭 DevTools，不自动 detach 用户会话。
- **子 target 发现（对齐 VS Code）**：attach 时并发 `Target.setAutoAttach({flatten:true})` + `Target.setDiscoverTargets`；处理 `Target.attachedToTarget/detachedFromTarget/targetDestroyed/targetInfoChanged`，OOPIF/worker 动态注册为 `EdgeViewCDPTarget`。
- **命令拦截器链（对齐 VS Code）**：`sendCommand` 先过拦截器链，拦截器可短路返回合成响应；首版注册：`Emulation.setDeviceMetricsOverride`（Electron 崩溃防护）+ `Page.handleJavaScriptDialog` 后触发对话框清理事件；框架支持后续扩展（emulator 挂载点）。
- Transport（组级 CDP browser 代理）：`send`（类型守卫校验结构化 CDPRequest，非法抛 `EDGE_CDP_MESSAGE_INVALID`，按 sessionId 路由到对应 target 的 debugger）、`close`、`onmessage/onclose`。
- DevTools 让渡自愈：外部 attach 请求到达时优先 detach 让渡，下步动作重连。

## 5. 会话层（edgeViewGroup.ts + edgeViewGroupService.ts + edgeViewRegistry.ts + edgePlaywrightService.ts）

### 5.1 页面注册表（edgeViewRegistry.ts，自有，零旧代码）

- tabId → webContents 映射：监听 `app` 级 `web-contents-created` 识别 Edge webview（按 edge 窗口 + webview 特征判定），配合渲染层既有的通用 webview 上报事件流注册；**不复用 edgeIpcBridge sessionMappings**。
- 视图生命周期：创建/销毁/标题/URL/favicon 事件转发（对齐 onDidCreateBrowserView）；audience 授予状态存储于此（owner=user，agent 授予=共享确认结果）。

### 5.2 组机制（edgeViewGroup.ts，对齐 BrowserViewGroup）

- 每个模型会话（conversationId）`createGroup({ audience: { type: 'agent', sessionId } })`；组 = 一个 CDP browser 端点（实现 `getVersion/createTarget/closeTarget/createBrowserContext/disposeBrowserContext`）。
- 组成员：按 audience 匹配动态进出（视图授予/撤销共享 → `_reconcileView` 增删 viewTargets）。
- viewTargets：每视图一个 `EdgeViewCDPTarget`（含 iframe/worker 子 target 注册与级联销毁）。
- `pendingViewAdditions` 防并发重复添加；knownContextIds/ownedContextIds 双集合管理。

### 5.3 PlaywrightService（edgePlaywrightService.ts）

- 每组一次 `playwright.chromium.connectOverCDP(组级 transport)`；惰性初始化 + 并发去重。
- Page↔viewId 匹配：新视图加入组时在 targetInfo 注入自有 viewId 字段（对齐 vscodeBrowserViewId 方案），`newCDPSession(page)` + `Target.getTargetInfo` 比对；50ms 轮询至 5s。
- invokeFunction（vm 编译 + page API 代理）、waitForDeferredResult、disposeSession；30 分钟不活动清理；会话结束销毁组。

## 6. 感知层（playwrightTab.ts）

### 6.1 事件环形缓冲（每类 10 条，按页隔离）

`consoleErrors/consoleWarnings/pageErrors/failedRequests/downloads`，订阅 `page.on('console'|'pageerror'|'requestfailed'|'download'|'dialog'|'filechooser'|'close')`；主 frame `framenavigated` 后清空缓冲开新纪元。

### 6.2 getSummary

```
[网络过滤拦截：被封页仅返回策略错误，不泄露标题/URL/快照]
Title / URL / [Active dialog|File chooser] / Recent events / Snapshot(ariaSnapshot({mode:'ai'}))
```

### 6.3 safeRunAgainstPage(fn)

①对话框已打开 → 拒绝并提示先 handle_dialog ②URL 网络校验 ③动作与 dialog 赛跑（dialog 先到抛 DialogInterruptedError → deferred）④动作期间临时挂 filechooser 接管 ⑤动作后稳定等待：有导航 `waitForLoadState('load')` 上限 10s，否则关键请求 finish 最多 5s。

## 7. 安全层（networkFilter.ts + 共享确认）

- 网络过滤：allowed/denied 域名列表，**两列表皆空时全拒绝**；deny 优先于 allow；file:// 与无 authority URI 放行；域名匹配带 LRU 缓存。三接入点：page_open/url 导航前置、每动作前、getSummary 输出拦截。
- 共享确认：页面默认不共享；未共享页所有工具返回「页面未共享」，不执行任何 CDP 动作；用户显式共享后放行。
- F36 审批链不变：click/type/run_code 等 forceApproval；审批 UI 展示 element 人类描述。
- run_code：`vm.compileFunction` 编译，仅暴露 page API（无 require/process/document/window）；会话内首次执行需用户确认代码预览，之后自动放行。

## 8. deferred result（deferredResults.ts）

`Map<deferredResultId, { promise, createdAt, resumeCount }>`；超时/DialogInterrupted 时生成 id 存入；5 分钟清理定时器；`waitForDeferredResult(id, timeoutMs)` 续等。

## 9. CSS 元素上下文（elementContext.ts + cssCompressor.ts）

提取（独立 CDPSession）：`DOM.getDocument` → `DOM.querySelector`/aria-ref 反解 → `describeNode`（backendNodeId→nodeId）→ `getBoxModel`（尺寸/位置）→ `getOuterHTML`（截断 2KB）→ `setChildNodes` 监听重建祖先链 → `CSS.getMatchedStylesForNode` → `CSS.getComputedStyleForNode`。

压缩纯函数（cssCompressor.ts，零依赖，注释全重写脱敏）：box 简写合并（margin/padding/border-radius 1-4 值）、border 统一合并、全默认值丢弃、background 折叠、transition/animation 逗号列表（括号嵌套安全分割）、可继承属性过滤、`var(--x)` 收集、UA 值 `/*UA*/` 标注。

输出格式：`<selector>{cssText}` / `element{inline}` / `/* Pseudo-elements */` / `/* Resolved values */` / `/* CSS variables */`。

## 10. 新自循环（agentLoop.ts）

```
每轮：getSummary 注入观察（首轮 + 导航/动作后）
  → AI SDK streamText，模型标准 tool-call 直调 10 工具
  → 工具执行（F36 审批链）
  → 循环直至完成/ask_user/50 步上限
```

- 复用 EdgeAiAgent 外壳（wrapEdgeChatWithSession：DB 会话历史/流式转发/自动命名）。
- 防卡死（新形式）：步数上限 50、同工具连续重复 3 次告警、快照 diff 无效动作检测（ariaSnapshot 输出对比）、LLM 120s 超时保护（沿用）。
- 后台 tab：url+title 列表注入；switch_tab/open_tab/close_tab 仍走 edgeIpcBridge tab 管理（UI 侧能力）。
- finally：释放 per-tab 占用；**不再每轮 disposeSession**——组级 CDP 连接跨审批轮次复用，由 §5.3 的 30 分钟不活动清理与会话结束统一回收（实现与 §5.3 对齐，审查门禁 f3 修复）。

> Implementation Divergence：原稿此处为「finally：disposeSession」，审查门禁（f3）指出每轮销毁会阻断组级连接复用、与 §5.3 的 30 分钟不活动清理机制相悖；修复后 agentLoop 不再调用 disposeSession，累计步数与 per-tab 占用照常释放，会话回收交由服务层统一处理。

## 11. 工具面（tools/）

| 工具名                   | 关键参数                                     | 审批           |
| ------------------------ | -------------------------------------------- | -------------- |
| page_open_page           | url?, force_new?                             | 确认后执行     |
| page_read_page           | —                                            | 否             |
| page_screenshot_page     | ref?/selector?/element?                      | 否             |
| page_navigate_page       | type(url/back/forward/reload), url?          | url 导航确认   |
| page_click_element       | ref?/selector?, element, dbl_click?, button? | forceApproval  |
| page_type_in_page        | text?/key?, submit?, ref?/selector?          | forceApproval  |
| page_hover_element       | ref?/selector?, element                      | 否             |
| page_drag_element        | from(ref/selector), to(ref/selector)         | forceApproval  |
| page_handle_dialog       | accept_modal?, prompt_text?, select_files?   | 否             |
| page_run_playwright_code | code?, deferred_result_id?, timeout_ms?      | 首次确认后放行 |

- aria-ref → `aria-ref=${ref}` 内部 selector；element 为人类可读描述（审批展示用）。
- 截图：locator.boundingBox → 元素截图；JPEG；视口截图直接 page.screenshot。

## 12. 切换点与删除清单

切换（一次性）：EdgeAiAgent 工具集与循环入口指向 edgePlaywright/。

删除（grep 验证无引用后）：主进程 edgePageAgent.ts 自循环、agentStepTool、pageActionSchemas/Errors、autoPilotBridge、autopilot-src/、PageControllerBridge、autopilotHelpers、autopilotDomTools、pageExecuteJavaScriptTool/pageGotoTool/pageScreenshotTool、autopilot-v2-web-rpc.js、edgeIpcBridge 中模型链路全部（动作/感知通道、sessionMappings 对模型供给；仅保留 UI 侧 tab 管理与渲染层元素选择/高亮 UI 事件）；渲染层 pageOperator、pageOperatorScripts/、useEdgePageActionIpc 动作部分。

## 13. 测试策略

- jest 单测：cssCompressor（简写矩阵/UA/变量/嵌套列表）、networkFilter（deny 优先/空全拒/file 放行）、cdpTransport（消息校验/冲突分支）、deferredResults（续等/清理）。
- 集成：阶段 0 PoC 脚本验证连接层；验收清单 A1-G4 逐条手动验证记录。

## 14. 风险

- R1（最高）debugger 单 attach 冲突 → PoC 先行，失败即停。
- R2 ariaSnapshot 实验 API → PoC 实测中文页面。
- R3 多 tab page 生命周期 → destroyed 监听 + tabs Map + 占用表。
- R4 提示词/审批展示连锁 → §9/§10 同步适配。
- R5 网络「空全拒」默认对现有用户的影响 → 切换说明中显式提示配置 allowed 列表。
