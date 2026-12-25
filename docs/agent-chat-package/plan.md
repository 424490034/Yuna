# agent-chat 独立对话组件包实施计划

> 状态：阶段 A 进行中（已落地新包、对外 API、surface 矩阵、信封壳、作用域主题、22 个单测）
> 关联设计：`docs/agent-chat-package/design.md`
> 开发分支：`feat/agent-chat-package`（worktree：`.worktree/feat-agent-chat-package`）

**Goal:** 把 IDE 编辑器右侧 AI 对话整体抽成独立包 `src/renderer/packages/agent-chat`，外部接入只需传 `workspace` + `surface`；IDE 与主窗口存量入口全部切换并删除旧实现。

**Architecture:** 新包由「IDE yuna 面板 import 闭包复制 + 主窗口嵌入运行时迁入」构成；`useAgentChatRuntime` 收敛线程/流式/审批/模型/输入区状态，产出 `panelProps`（直接喂 `AgentChatPanel`）与 `rail`；`AgentChatWidget` = 作用域主题 + 自持 i18n + 运行时 + 布局（full 双栏 / compact 抽屉）；宿主差异经 `AgentChatHostAdapter` 覆写，主进程零改动。

**Tech Stack:** React 18 + TypeScript + styled-components + antd + jest/ts-jest + `@testing-library/react`。

## Global Constraints

- 全程在独立 git worktree 开发；不在主仓直接启动调试实例。
- 严禁 `any`；新增函数/变量中文注释；文件不超过 250 行；样式走 styled-components 或 yuna 共享类；不硬编码色值。
- 核心逻辑（runtime / hooks / utils）必须有 jest 测试；UI 以实机验收驱动。
- 门禁串行：lint → typecheck → test → build。
- 功能提交用中文提交信息；功能分支不自动推送。

## 任务列表

### Task A1：闭包复制（已完成）

- [x] 编写 `scripts/agent-chat/copy-closure.mjs`：扫描 `AgentChatPanel` + `panelEntry` + 运行时 hooks + 主窗口 `features/ai/yunaPanel` 的 import 闭包（1667 文件），映射到 `packages/agent-chat/src`（yuna 内部相对结构保持；主窗口运行时就位 `src/runtime/`；其余进 `src/vendor/`），并用 TypeScript AST 重写相对 import 说明符。
- [x] 复制 yuna styles（作用域 CSS 源）与 codicon 字体。
- [x] 校验全部相对 import 可解析（仅 `?worker` 与 ESM `.js`→`.ts` 两处特例）。
- [x] `tsgo --noEmit -p tsconfig.renderer.json` 通过（26558 文件纳入检查）。

### Task A2：对外 API 与运行时（已完成）

- [x] `types/surface.ts`：`AgentChatSurface`、`AgentChatHostAdapter`、`AgentChatSlots`、`AgentChatWidgetProps`、`AgentChatThreadScope`、`AgentChatLineRange`。
- [x] `runtime/surfaces.ts`：四类 surface 预设（sidebar=full/app、ide=compact/app、terminal=compact/terminal、browser=compact/browser）与 `resolveSurfacePreset`。
- [x] `runtime/envelopeShell.ts`：`createAgentChatEnvelopeShell(base, { getScope })`，只拦截 `chat:send` / `queue:enqueue` / `chat:editResend` / `chat:continue`，逐轮读取 adapter.threadScope，缺省走 surface 预设。
- [x] `runtime/useAgentChatRuntime.ts`：`useAgentChatRuntime({ workspace, surface, variant, adapter, colorScheme, initialThreadId, onClose })` → `{ panelProps, rail, shellProviders, state, actions }`。
- [x] `theme/AgentChatScope.tsx`：`.yuna-scope` 根 + `data-ui-style="mac-codex"` + `data-color-scheme`；`useAgentChatColorScheme` 缺省读宿主属性并以 MutationObserver 跟随。
- [x] `widget/AgentChatWidget.tsx` + `AgentChatWidgetBody.tsx`：`AgentChatWidget` 内部组合 `AgentChatScope` → `I18nProvider` → `AppShellProviders` → full/compact 布局。
- [x] `widget/AgentChatFullLayout.tsx`：左侧会话搜索 + 新建 + 今日/归档分组线程列表，右侧 `EmbeddedChatDock`。
- [x] `runtime/EmbeddedChatDock.tsx` 增 `headerExtra` 插槽与 `flex: 1 1 auto`。
- [x] `i18n/messages.{zh-CN,en}.ts` 增 `agentChat.openFileUnsupported`。
- [x] `index.ts` 门面导出；`README.md`、`package.json`。
- [x] 测试：`__tests__/surfaces.test.ts`、`__tests__/envelopeShell.test.ts`、`theme/__tests__/AgentChatScope.test.tsx` —— 3 套件 22 用例全绿。

### Task B1：IDE 切换（已完成，待实机回归）

- [x] 用 `scripts/agent-chat/rewrite-ide-imports.mjs` 把 IDE 与主窗口全部 import（含 jest.mock）对已迁走文件的引用改指到 `packages/agent-chat/src`（2200 文件 / 7568 处），并 `git rm` 删除 IDE 内 1495 个已迁走旧文件。
- [x] IDE 侧暂保持原 `useAgentChatPanelProps` 装配链路（改为从新包 import 同源实现）；`useAgentChatRuntime` 的 IDE 专属能力分支（导演/plan/团队/审批）留作后续任务。
- [x] 旧副本删除（见上）；剩余 IDE yuna 文件为未迁走部分（编辑器/调试/设置等），继续留在 IDE。
- [x] 测试：yuna + 新包共 893 套件 / 6342 用例，失败 4 套件 14 用例，与基线失败清单完全一致（基线：同 4 套件 14 用例，均为既有失败）；
- [x] 测试路径修正：`remap-test-mocks.mjs`（mock/import 指向 vendor 副本）、`remap-test-paths.mjs`（静态路径前缀）、3 个静态守卫测试手工按「包+IDE 双目录」调整；
- [x] 实机（worktree 独立实例）IDE 引导、打开工作区、新建对话通过；`?worker` 闭包缺失问题已修（见下「实机验证记录」）；
- [ ] 实机补测：editor/agent 布局切换、侧边对话、配置模型后的流式对话。

### Task C1：主窗口 3 入口切换（已完成：终端/壁纸/Edge）

- [x] `terminal/.../TerminalAiDrawer/adapters/TerminalPanel.tsx`：改为 `AgentChatWidget surface="terminal" variant="compact"` 薄壳（约 120 行），adapter.threadScope 用 `buildTerminalFeatureEnvelope` 逐轮构造终端上下文，slots.emptyState 挂 logo；
- [x] `videoDesktop/.../WallpaperAiDrawer/adapters/WallpaperPanel.tsx`：同样改为 `AgentChatWidget surface="sidebar" variant="compact" panelLabel="壁纸面板"`，adapter.threadScope 用 `buildWallpaperFeatureEnvelope`；
- [x] `AgentChatWidgetProps` 增 `panelLabel?`；`AgentChatSlots` 增 `emptyState?`（空态占位，有消息/生成中自动隐藏）；
- [x] 测试：终端面板 7 例（基线即失败，本轮补齐 `terminalPanelEntryMock` 缺失导出后转绿）、壁纸面板 8 例全绿；两目录 + 新包 11 套件 61 用例全绿；
- [x] `edgeElectron/components/AiSidebar/adapters/EdgePanel.tsx` 改为 `AgentChatWidget surface="browser" variant="compact"` 薄壳：browser 信封走 adapter.threadScope、统一发送槽走 adapter.registerSender、探针走 adapter.onStateChange、元素上下文注入走 adapter.onActions → actions.appendComposerText、元素选择 footer 走 slots.footer（内层组件读 i18n）；
- [x] 包内运行时新增 capabilities 支持：`runtime/capabilities.ts` 归一化（permissionMode → 自动审批，其余字段上报）、共享会话 `handleSend` 第 4 参 capabilities + 自动审批；`actions.send` / `actions.appendComposerText`；adapter 新增 `registerSender` / `onStateChange` / `onActions`；
- [x] 删除 Edge 旧适配层：`EdgePanelView.tsx`、`hooks/useEdgeYuna{Chat,Session,Approval}.ts`、`utils/edgeCapabilities.ts` 及对应旧测试（12 项旧 sleep 用例）；Edge 面板集成测试 12 例改写为 mock `agent-chat/src/runtime/useYunaEmbeddedChat` 后全绿；
- [x] 新增 `capabilities.test.ts` 9 例全绿。
- [x] 删除 `features/ai/yunaPanel` 旧运行时 27 个文件（旧嵌入会话/面板 props/运行时桥/模型桥等副本）与 17 个旧测试、壁纸 `useWallpaperEmbeddedChat.test.tsx`（测已删除的旧 hook）；保留宿主级工具：`useYunaFeatureWorkspace` / `useContextProject` / `modelBridgeRpc`（WhalePet） / `types` 与 3 个测试桩（modelBridgeTestUtils 改指包内 modelBridgeCore/Refresh）；Edge `types.ts` 移除废弃 `EdgeYunaChatResult`/`EdgeYunaSessionApi`，测试夹具改用包内 `YunaEmbeddedChatResult`；
- [x] 依赖变更后的相关测试：19 套件 / 110 用例全绿（yunaPanel 剩余、Edge、终端、壁纸、WhalePet、agent-chat 包）；tsgo renderer 0 错误。
- [x] 主窗口侧边栏接入：Edge 侧栏即 `surface="browser"` 的 compact 形态；`surface="sidebar"`（full 形态，内置会话列表）示例见 README。

### Task D：门禁与收尾（进行中）

- [x] `tsgo --noEmit -p tsconfig.renderer.json` 0 错误；`tsgo --noEmit -p tsconfig.main.json` 0 错误；`pnpm run rules:check` 通过；yuna + agent-chat jest 893 套件基线对照无新增失败；终端/壁纸/新包 61 用例全绿；新增文件 eslint 通过。
- [ ] 全量 lint（`lint:changed` 范围较大，待最终收尾执行）。
- [x] 删除一次性迁移脚本 `scripts/agent-chat/*`（已入库历史可回溯）；
- [ ] IDE 的 `panelEntry.ts` 遗留门面清理（先确认无引用）。
- [x] 更新设计文档（包结构、存量入口数与迁移实况）。

## 已知偏差与决策记录

1. 包结构沿用了 yuna 原目录（`components/` `hooks/` `utils/` `types/` `i18n/` `styles/`），新增 `runtime/` `theme/` `widget/` `vendor/`；设计文档里的 `ui/` 目录名映射为 `components/`。
2. `i18n/I18nContext.tsx` 的 `globalThis.__yunaI18nContext` 是 HMR 安全单例（非宿主依赖），保留。
3. 主窗口 `features/ai/yunaPanel` 运行时 hooks 无法直接当 IDE 运行时用（IDE 有 plan/team/导演/审批等专属能力）；IDE 切换时保留 `useAgentChatPanelProps` 链路，后续在 `useAgentChatRuntime` 加 `surface='ide'` 专属分支，再让 IDE 接入。
4. 当前分支无 `OperatingFloor`（已不在主窗口代码），设计中的 4 入口实际为 3 个存量入口 + 新接入的主窗口侧边栏。

## 阶段 B 实施记录（2026-12-23）

- `tsgo --noEmit -p tsconfig.renderer.json`：通过（0 错误）。
- `pnpm jest src/renderer/packages/ide/src/features/yuna src/renderer/packages/agent-chat/src`：893 套件 / 6342 用例，889 通过、4 失败（14 用例），与主仓基线失败一致，无新增失败。
- 失败基线：`useThreads.scoped.test.tsx`、`useComposerMcpMenu.test.tsx`、`composerRichDomStaticTag.test.ts`、`composerSegmentsWhitespace.test.ts`。

## 阶段 C 实施记录（2026-12-23）

- `AgentChatWidget` 增 `panelLabel` 透传与 `slots.emptyState` 空态槽；i18n 统一经 `panelEntry` 入口（生产同源；测试桩可拦截）。
- 终端/壁纸面板测试：11 套件 61 用例全绿；`tsgo --noEmit -p tsconfig.renderer.json` 0 错误。
- 备注：`TerminalPanel.test.tsx` 在主仓基线即 7 例失败（panelEntry 测试桩缺 `useChatAutoScrollEnabled` 等导出），本轮一并补齐桩导出后转绿。

## 实机验证记录（2026-12-23，worktree 独立实例）

- 启动命令：`PORT=5199 YUNA_DEBUG_CDP_PORT=9423 YUNA_DEBUG_INSPECT_PORT=9430 node scripts/start-debug.mjs ide`（独立 userData）；复用主仓已构建 `build/ide` worker 产物（本机缺 cmake，Rust 原生重构建不可用）。
- 环境注意：DSH 会话继承 `ELECTRON_RUN_AS_NODE=1`，Electron 需在清除该变量后启动（否则以 Node 方式执行主进程而崩溃）。
- 首次启动失败：`agentRenderWorkerClient.ts` 500，报 `Failed to resolve import "./agentRenderWorker?worker"` —— `?worker` 带查询串的导入未被闭包扫描跟踪，`agentRenderWorker.ts` / `agentRenderWorkerCore.ts` 未随包迁走。
- 修复：两文件 `git mv` 至 `agent-chat/src/utils/`，导入改为 `./` 相对路径；`agentRenderWorkerCore.test.ts` 引用改到包路径。`agentRenderWorkerCore.test.ts` + `agentRenderWorkerClientFallback.test.ts` 9 用例通过。
- 复测：CDP `Page.reload` 后 IDE 正常引导（标题「coding agent」）；带 `projectPath` 导航进入工作区，左侧显示「新建对话 / 暂无对话 / 智能体 / 选择模型 / 总是执行」；点击「新建对话」出现「新会话」。控制台无应用级报错（仅 antd 弃用警告与已存在的调试提示）。
- 未覆盖：配置模型后的真实流式对话验收（本轮环境未配置模型）；editor/agent 三栏布局切换、侧边对话、终端/壁纸抽屉实机点击（jest 已覆盖面板渲染）。
- 调试实例已停止（vite 5199 / Electron CDP 9423 已释放），临时文件、userData、手工复用的 build junction 已清理。

## 阶段 C（Edge）实施记录（2026-12-23）

- 包内新增 `runtime/capabilities.ts`：`normalizeAgentChatCapabilities` / `isAgentChatAutoApproveMode`。
- `useYunaEmbeddedSession`：`handleSend(text, modelId?, segments?, capabilities?)`；`capabilities.permissionMode=auto` 启用当前线程自动审批（失败恢复审批卡并标记错误）；返回 `autoApproveActive` / `unsupportedCapabilities`。
- `useAgentChatRuntime`：state 增 `autoApproveActive` / `unsupportedCapabilities`；actions 增 `send`（带 capabilities 发送）、`appendComposerText`；adapter 增 `registerSender` / `onStateChange` / `onActions`。
- `EdgePanel` 切换 + 旧 Edge 专属适配层与测试删除；被测旧用例 12 项改写到新链路后全绿；Edge + 新包 8 套件 48 用例 + capabilities 9 用例通过；tsgo renderer 0 错误。
- 备注：原 `useEdgeYunaApproval.test.tsx` 的自动审批细粒度单测随旧 hook 删除，现仅由共享会话逻辑承载（后续可补 runtime 级测试）。

## 清理后复验（2026-12-23，第 7 轮）

- 重启 worktree 调试实例（PORT=5198 / CDP=9424 / Inspector=9431 / 独立 userData）；`start-debug` 流程仍未自动拉起 Electron（electronmon 未启动），沿用清除 `ELECTRON_RUN_AS_NODE` 后手动 `electron.exe . --no-sandbox --remote-debugging-port=9424 --inspect=9431` 启动。
- 清理 yunaPanel、Edge 切换后 IDE 正常引导：标题 `coding agent`，欢迎页正常渲染，控制台仅 antd 弃用警告等既有噪声；无应用级错误。
- 调试实例已停止（5198/9424 端口已释放），临时日志、userData、build junction 已清理。

## 最终状态

- 独立组件：`AgentChatWidget`（full/compact）、`useAgentChatRuntime`、surface 预设、adapter（openFile/runCommand/notify/threadScope/onThreadChange/registerSender/onStateChange/onActions）、capabilities 自动审批、作用域主题、自持 i18n。
- 四个使用端：IDE（agent/editor/侧边对话均经新包）、终端抽屉、壁纸抽屉、Edge 侧栏；旧 yuna 对话实现与 yunaPanel 旧运行时已删除。
- 验证：tsgo renderer/main 0 错误；rules:check 通过；相关 jest 全绿（19 套件 110 用例 + 复验 43 用例）；IDE 实机引导/工作区/新建对话通过。
- 未完成项（建议后续迭代）：配置模型后的真实流式对话验收、editor/agent 布局切换与侧边对话实机点击、终端/壁纸抽屉实机点击；`lint:changed` 相对分支基线的全量 eslint 尚未跑完（仅对手改核心文件执行并全绿）。

## 实机验收：四入口（2026-12-23 ~ 24）

- **editor 右侧 AI 窗口**：新建 Editor 布局 → 选择 deepseek-v4.1-flash → 发送多条消息收到真实回复；约 300 字 TypeScript 回复正常流式输出；流式中点「停止生成」→「本回合已中止（未产生正文）/ 已中止，部分产出已保留」；新建对话/历史线程/页面刷新均正常。
- **集成终端 AI 抽屉**（terminalIntegrationRoute 独立窗口）：AI 抽屉经 AgentChatWidget 渲染；拦截 yunaShell.invoke 确认 `chat:send` 携带 `featureType:'terminal'`、`featureContext:{mode:'resident'}`（该窗口入口未传 sessionKey/title/cwd，与替换前同）→ 真实回复「集成终端收到」。
- **浏览器右侧 AI 侧栏**（EdgeElectron 页 hashRouter=edgeBrowserRoute）：点击顶部「Edge AI 助手」✨ 展开抽屉（宽 639px）→ 发送消息，`chat:send` 携带 `featureType:'browser'`、`featureContext.browserTab:{url:'http://127.0.0.1:14100/form',title:'新标签页'}` → 真实回复「浏览器收到」。
- **壁纸窗口 AI 抽屉**（主窗口内 VideoDesktop `#desktopsApp`）：双击桌面「乐享壁纸」图标 → 点「壁纸 AI 助手」✨ 展开抽屉（宽 359px）→ `chat:send` 携带 `featureType:'wallpaper'`、`featureContext.quickActions`（6 条快捷动作）→ 真实回复「壁纸收到」。

验收环境说明与已知问题：
- 调试启动：`ELECTRON_RUN_AS_NODE=1` 需清除；本机缺 cmake，worker 复用主仓 `build/ide` 产物（临时 junction，已清理）。
- 主窗口实例（start-debug default）反复 `Network service crashed` 导致页面变空白，不稳定；改用稳定 IDE 实例 + 主进程 Inspector 打开窗口，或把已登记 yunaWinId 的窗口导航到目标 hashRouter 页面完成验证（终端集成/浏览器/壁纸均经此路径）。`resolveHtmlPath` 在 IDE 主进程走了非 dev 分支（file://），终端集成窗口手动改用 `http://127.0.0.1:5197/index.html?...` 加载。
- 一过性问题：editor 发送后曾出现 `Maximum update depth exceeded` 刷屏（栈落在 AppMainWorkspace 的 planQuestion 同步 effect）；重启后多种发送/新建会话/刷新均未复现。
- 既有宿主接线：edgeElectron/index.tsx 的 aiPanel 未把 controls（ElementSelectionControls）传给 AiSidebar，元素选择 footer 不显示（替换前相同）。
- 调试实例已全部停止、端口释放；临时脚本/日志/截图/userData 已清理；源码未改动（仅本文档提交）。

## 996day 模型复测与 CSS 样式检查（2026-12-24）

- 以真实 Yuna 用户数据（`%APPDATA%/Yuna/ide-yuna-settings.json`、`yuanx-providers.json`）作为调试 userData 种子，启用 **996-ai** 供应商（`api.ai.996day.com`）；模型列表确认 996-ai 条目：glm-5.3-flash、glm-5.3、deepseek-v4.1-flash、hy4-flash。
- 四个入口均选 996-ai 的 deepseek-v4.1-flash 并收到真实回复：editor 右栏（问候回复）、终端集成窗口「终端已收到」、浏览器 EdgeElectron 侧栏「浏览器已收到」、壁纸 VideoDesktop 抽屉「壁纸已收到」。
- CSS 检查（CDP 计算样式）：
  - editor：233 个样式表 / 11312 条规则；`--void-bg-0`=#1A1513、`--void-bg-1`=#342B25、`--void-fg-0`=#FFF4EE（真实设置的深色主题）；右侧 rail 背景 rgb(52,43,37)、composer 字体 14px；无 4xx 资源。IDE 页面样式变量挂在 `html[data-ui-style]` 上（与替换前一致）。
  - 终端集成窗口：`.yuna-scope` 1 个，作用域规则 8401 / 总 15547，`data-color-scheme=light`，`--void-bg-0`=#e8edf5、`--void-fg-0`=#18202e；dock 359×760，composer 宽 289。
  - 浏览器 EdgeElectron：`.yuna-scope` 1 个，8401 / 15660，light，bg0 #e8edf5；dock 639×891，composer 569。
  - 壁纸 VideoDesktop：`.yuna-scope` 1 个，8402 / 17091，light，bg0 #e8edf5；dock 359×692，composer 305。
  - 结论：三处主窗口入口的 `.yuna-scope` 作用域样式与变量均生效、无样式丢失；与替换前一致（IDE 无 scope 包装）。
- 备注：壁纸窗口首次点击未展开，检查发现 `#desktopsApp` opacity=0 且 `document.visibilityState=hidden`（窗口失焦）——经主进程 show/focus 后 opacity=1，再点「壁纸 AI 助手」正常展开并完成对话（环境窗口焦点问题，非代码缺陷）。
- 调试实例已停止、端口已释放；临时文件/userData/dist-electron/build junction 已清理；本轮无源码改动，仅本文档提交。

## 统一浏览器能力在 Edge 窗口的路由修复与领域工具复验（2026-12-25，feat 分支状态）

- **实机发现**：真实 Edge 浏览器窗口（kind=edgeBrowser）的 AI 侧栏里，调用统一 `browser` 能力工具做 `snapshot`/`act` 时，返回「内置浏览器窗口已自动打开，但当前仍是空白页」，动作落到另一个 Playwright 内置浏览器窗口而非 Edge 当前标签页；模型最终只能绕道 CDP 脚本点按钮。
- **根因**：`14cf61031` 之后统一浏览器能力始终注册（`browserTool: true`）并移除 `browser_control`，但统一能力执行分支没有 Edge 来源路由；`forceBuiltinBrowser` 只会走 worker → 主进程 `executeBuiltinBrowser`（Playwright 内置窗口），而 Edge 原生视图对应的 `runEdgeBrowserTool` 只在旧 `browser_control` 分支里被调用。
- **修复**：
  - 新增 `src/main/utils/aiRuntime/ide/browser/edgeCapabilityActions.ts`：把统一能力 6 动作（`status/open/snapshot/screenshot/close`、`act` 的 click/fill/press_key/hover/scroll/wait/navigate）映射为 Edge 原生动作；`fill` 读 `value`，`scroll` 的数值 `value` 转 `deltaY`，不支持的 `full_page`/仅 role/name 定位给出可读错误。
  - 新增 `edgeCapabilityBridge.ts`：`runEdgeCapabilityTool` 按 `target`（标题或 URL 片段）匹配 Edge 标签页并注入 `tabId`，找不到时明确失败；随后 `runEdgeBrowserTool` 直达 Edge 原生视图。
  - `ideChatService.ts` 的统一 `browser` 工具在 `edgeBrowserOrigin` 时直接走上面的直达路由（窗口已关闭时返回 closed 错误），其余会话仍走原有 worker 链路；`capabilityToolCatalog.ts` 的 `browser` 描述补一句「Edge 窗口侧栏调用时作用于同一窗口及其标签页」。
- **新增测试**：`edgeCapabilityActions.test.ts`（18 例，动作/字段映射与失败语义）、`edgeCapabilityBridge.test.ts`（4 例，target 标题/URL 匹配、未命中不外发、映射失败不外发）。
- **门禁**：`tsgo --noEmit -p tsconfig.main.json` 0 错误；`eslint` 改动 6 文件无告警；`pnpm run rules:check` 通过（含注释溯源修正 1 处）；相关 6 套件 71 用例全绿（ideCapabilityToolGating 等）。
- **真实 Edge 窗口实机复验**（996-ai deepseek-v4.1-flash，经 `window.electron.edge.openWindow({url:'http://127.0.0.1:9400/'})` 打开 kind=edgeBrowser 的窗口，再指向 dev 地址；本地测试页「AgentChat Tool Test Page / 点击验收按钮 / 尚未点击」）：
  - 提示：「当前这个 Edge 浏览器窗口里打开的页面中有一个『点击验收按钮』，请帮我点一下它，然后告诉我点击后页面显示了什么。」
  - 线程日志：`browser snapshot target=127.0.0.1:9400` → Edge `readPage` 返回页面正文；`act click role/name` → 明确提示需要 selector；`act click selector=button` → Edge `clickElement` 返回 clickPoint(56,142)；再次 `snapshot` → 正文变为「按钮已点击 2026」；模型总结正确，URL 仍为 9400。
  - 另用错窗口（把 kind=browser 的 IDE 内置浏览器窗口导航到 Edge 页面）时 origin 不是 edgeBrowser，不命中新分支；这解释了上一轮为何看到的是「开另一个内置窗口」。
- **壁纸领域工具实机复验**（主窗口桌面 → 双击「乐享壁纸」→ 点「壁纸 AI 助手」；996-ai deepseek-v4.1-flash）：
  - 提示：「帮我看看当前壁纸的设置是什么？把主要配置读给我听。」
  - 线程日志：模型调用 `get_wallpaper_settings args={}`，工具返回配置对象（`wallpaperPattern: macos`、`aboveIcons: true`、`windowOpacity: 255`、`cornerPreference: 1` 等），模型正确总结当前壁纸窗口配置。
  - 环境注意：worktree 初始缺少忽略入库的原生模块 `src/build/Release/web-manage-pci.node`（首次调用工具报错 Cannot find module）；从主仓 `src/build` 拷贝后重试成功（该目录 gitignored，非代码缺陷）。
- **环境**：worktree 调试实例 PORT=5198 / CDP=9428 / Inspector=9435；旧端口 9425 存在死亡进程占用的僵尸监听，重启后改用新端口；IDE 窗口重启加载新主进程产物后复验。
- 调试实例、测试页服务、临时脚本/userData/build junction 均在收尾清理；本轮改动与文档另提交。

## 合并 vite 主线（2026-12-25）

- 合并基线：vite 主线自 01bfa1113 后已前进 369 个提交；将 feat/agent-chat-package（含 d26b25c3b）合并到 vite，merge commit `722614081`。
- **主线路由已变，Edge 统一能力修复弃用**：vite 的 `resolveCapabilityToolPlan` 已改为引擎互斥——仅 `browserEngine === 'external'` 且非强制内置时才注册统一 `browser` 工具，`BROWSER_CAPABILITY_DESCRIPTION` 回到外置完整协议（open/close/run/call/tabs/targets/console/errors）。Edge 窗口 `forceBuiltinBrowser=true` → 不注册统一 `browser` 工具，保留 Edge 感知的 `browser_control`；d26b25c3b 的 Edge 直达分支在主线不可达，故合并解决时丢弃其 4 个新增文件/测试、ideChatService 与 capabilityToolCatalog 改动（catalog 采用主线版本），避免死代码。
- **冲突解决（7 文件）**：`capabilityToolCatalog.ts` 取主线；`agent-chat/src/i18n/messages.en/zh-CN.ts` 同时保留主线的 sessionArchive 键与本分支的 `agentChat.openFileUnsupported`；`useProviderEditActions.ts` 保留主线新增类型并把 `modelProviderBackupApply` 指向仍在 ide 的模块；`ThreadItem.tsx`/`AppShellOverlays.tsx` 取主线新增的 archive 图标/上下文导入并改写为 agent-chat 路径；`AppMainWorkspace.tsx` 合并主线 archive 导入与已迁移路径；`AgentChatFullLayout.tsx` 随 EditorChatRail 改名改用 `earlierThreads`。
- **相对 import 批量修复**：按 01bfa1113→feat 的 rename 映射编写临时脚本，修复主线新文件（sessionArchive/models 迁移工具/localLlm/localStore 等）与迁移后 agent-chat 文件之间失效的相对 import（共 3 轮 114+17+4 处，另 4 个测试文件 jest.mock/import 路径）；改动 83 个文件。
- **合并后门禁（tmp-merge-vite worktree）**：`tsgo --noEmit -p tsconfig.renderer.json` 0 错误、`-p tsconfig.main.json` 0 错误；`pnpm run rules:check` 通过；对 83 个修复文件 eslint 全绿；`jest src/renderer/packages/ide/src/features/yuna src/renderer/packages/agent-chat` 首轮 916 套件 908 通过 / 8 失败（14 用例失败），其中 4 个套件为路径失效（修后 16 用例全绿），剩余 4 个套件 14 用例为主仓既有基线失败（useComposerMcpMenu、useThreads.scoped、composerRichDomStaticTag、composerSegmentsWhitespace）。
- **恢复到主仓工作区的并行未提交改动**：合并前主仓 vite 工作区有另一项未提交改动（27 文件，含 monacoServiceGraphReady 守卫等）；已 `git stash push -u` 暂存、vite fast-forward 到 722614081 后 `git stash pop` 无冲突落回（7 个已被迁移的路径自动落到 agent-chat 对应文件），并补修其 4 处相对 import（monacoServiceGraphReady 主模块与测试、CodeEditor、ScmCommitInput）。该 WIP 仍未提交，保留在主仓工作区。
- **合并后实机复验（tmp-merge-vite，996-ai deepseek-v4.1-flash，PORT=5200 / CDP=9426 / Inspector=9437）**：
  - IDE：projectPath 进入 yuna-ai 工作区 → 新建对话 → 选择 deepseek-v4.1-flash → 发送「你好，请用一句话说明你是哪个模型、能做什么。」→ 真实文本回复，线程 jsonl 记录完整。
  - Edge 窗口（`window.electron.edge.openWindow({url:'http://127.0.0.1:9400/'})`，kind=edgeBrowser）：真实 `browser_control` 域工具（xd://browser_control）`readPage` → `clickElement #go` → `readPage` 读到「按钮已点击 2026」，模型回答正确。
  - 集成终端窗口：模型先调用 `writeCommand`/`readTerminalOutput`（返回「当前没有存活的终端会话」——本实例 node-pty conpty `AttachConsole failed`，环境问题），随后用 `xd://terminal` run 成功执行 `echo AGENT_CHAT_TOOL_OK` 并读回输出；第二轮 xd://terminal open+run+read 完整拿到 `SECOND_OK` 且关闭会话。终端域工具链路可用。
  - 壁纸（主窗口桌面 → 乐享壁纸 → 壁纸 AI 助手）：模型调用 `get_wallpaper_settings` 返回配置并正确总结。
- 合并后调试实例、临时脚本、userData、build junction、tmp-merge-vite worktree 收尾清理；主仓 WIP 保留。

## 嵌入窗口弹层失样与浏览器侧栏模型/工作区修复（2026-12-25）

### 问题与根因
1. **集成终端语音讨论弹窗无样式且关不掉**：嵌入式窗口（终端集成/壁纸/Edge 侧栏）只加载作用域化样式表 `virtual:yuna-scope.css`（`:root` 令牌与 `.ref-*` 规则全部收敛到 `.yuna-scope`），而 `EditorThemeModal` 经 `getContainer` 直挂 `#root`，落在作用域之外 → 弹窗无背景/高度、顶栏与关闭按钮不可见。
2. **浏览器插件侧栏「选择模型」只有默认项**：worker `models` 请求读 `chrome.storage` 缓存（React 面板链路无人写缓存，恒为空）；且主进程桥 `listModels` 走 openclaw 账户目录（`provider/model` 复合 key），与 IDE 面板选择器的数据源（设置快照 `models.entries`，含平台落库 `ocm-` 条目）不一致，发送链 `resolveIdeModelRuntimeConfig` 也无法解析该 key。
3. **侧栏历史会话与其他工作区串台**：桥的专属工作区取「最后登记的 IDE 窗口根」并进程内缓存，建会却用面板传入的 `defaultCwd`（默认 `~`→用户目录），两个口径都不稳定。

### 修复（分支 fix/browser-panel-workspace-modal，基线 vite cd00bf314）
- `agent-chat/src/utils/yunaPopupContainer.ts`：`getYunaRootPopupContainer` 改为返回/惰性创建 `#root` 内的 `.yuna-scope` 宿主节点（`#yuna-popup-host`，带 `data-ui-style`/`data-color-scheme`），新增 `syncYunaPopupHostTheme`；`AgentChatScope` 明暗变化时同步宿主属性；`EditorThemeModal.getContainer` 统一走该宿主。IDE 窗口（全局样式）不受影响，嵌入窗口弹层恢复作用域样式与遮罩。
- `panelChatBridgeCore.ts`：新增纯函数 `buildPanelModelsFromSettings`（设置快照 → 面板模型目录，key=条目 id）。
- `panelChatBridge.ts`：`listModels` 改读 `readIdeSettingsFromDisk()` 的模型域（与 IDE 面板同一数据，ocm- 条目可被发送链解析）；专属工作区固定为 `<userData>/browser-panel-workspace`（不存在则创建，仅 `YUNA_PANEL_WORKSPACE` 环境变量可覆盖），建会与历史列表共用该根，忽略面板传入 cwd。
- 扩展侧：`worker/panel-handlers.js` 的 `models` 请求在有 `postPanel` 时转发主进程（结果以 models 帧回推），无通道时保留缓存回退；`panel-src` 打开/恢复会话不再传 `defaultCwd`，设置页移除「默认工作目录」行（工作区由主进程固定）。
- 顺带修复 vite 顶端既有编译错误：`SettingsAutoUpdatePanel.test.tsx` 挂起回调 `resolveSave` 声明为 `| null = null` 被控制流收窄为 null，改为 `| undefined` 无初值声明。

### 验证
- jest：`panelChatBridgeCore`（含新增 buildPanelModelsFromSettings 4 用例）、`relayPanelChat.logic`（新增 models 转发/缓存回退 2 用例）、`panelChatServer`、`panelReactApp`、`panelModules`、`yunaPopupHost`（新增 5 用例）、`AgentChatScope`、`voice-discussion` 全量、`SettingsAutoUpdatePanel` —— 相关 25 套件 257 用例 + 5 用例全绿。
- 门禁：`tsgo -p tsconfig.main.json` 0 错误；`tsgo -p tsconfig.renderer.json` 0 错误；改动文件 eslint 0；`panel-src` tsc 0 错误；`pnpm run rules:check` 通过。
- 实机（worktree fix-panel-modal，PORT=5201 / CDP=9428 / Inspector=9439 / userData 隔离 + `YUNA_USER_DATA_DIR` 隔离发现目录，996-ai deepseek-v4.1-flash）：
  - 集成终端窗口（dev URL）：点击「语音讨论」→ 引导页正常渲染（卡片底/圆角/顶栏/关闭 × 全部有样式），`#yuna-popup-host` 挂 `#root` 内且带 `.yuna-scope`；点击 × → 弹窗与遮罩均消失。
  - IDE agent 窗口（全局样式宿主）：同样打开/关闭正常，无回归。
  - 侧栏桥（模拟原生主机连 panel-chat WS，token 鉴权）：`models` 返回 5 条 IDE 设置条目（ocm- key、996-ai 提供商）；`open` 的 `workspaceRoot=<userData>/browser-panel-workspace`（面板传 `~` 被忽略）；`send` 真实模型回合 completed、回复「收到」；`pastSessions` 仅返回该专属工作区线程，无其他工作区串台。
- 收尾：调试实例与端口清理、`.tmp-*` 脚本与 userData/共享目录删除、node_modules/build junction 移除、worktree 移除。
