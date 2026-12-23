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

### Task B1：IDE 切换（待做）

- [ ] `components/AppMainWorkspace.tsx`：`AgentChatPanel` / `EditorChatRail` / `AgentLeftSidebar` / `AgentCenterColumn` 等 import 从 `./...` 改为指向 `packages/agent-chat/src`（本地 yuna 文件改为门面）。
- [ ] 处理 AppMainWorkspace 内与对话相关的状态：先保持现状调用链（面板 props 仍由 `useAgentChatPanelProps` 组装），后续逐步把对话状态收编进 `useAgentChatRuntime`；`useAgentChatRuntime` 的 IDE 分支需支持 IDE 专属能力（导演/plan/团队/审批等），这些能力在嵌入运行时被置空，IDE 侧继续用自己的装配。
- [ ] 删除新版包内的旧副本：`features/yuna` 被迁走的文件（与 `git mv` 等价，避免双份维护）。
- [ ] IDE 既有测试（207 套件）迁移后全绿；实机回归 agent 三栏 + editor 布局 + 侧边对话。

### Task C1：主窗口 3 入口切换（待做）

- [ ] `edgeElectron/components/AiSidebar`、`terminal/.../TerminalAiDrawer`、`videoDesktop/.../WallpaperAiDrawer`：适配器改为 `AgentChatWidget` + `adapter/slots`（envelope → `adapter.threadScope`，模型桥/附件/输入模式由 runtime 内置）。
- [ ] 删除各入口的 envelope/embedded hooks 适配层与 `features/ai/yunaPanel` 旧实现（被新包 runtime 取代）。
- [ ] 主窗口侧边栏接入示例：`<AgentChatWidget workspace={ws} surface="sidebar" />`（full 形态）。

### Task D：门禁与收尾（待做）

- [ ] lint / typecheck / jest / rules:check 串行通过。
- [ ] 删除 `scripts/agent-chat/copy-closure.mjs` 与旧 yuna 被迁移代码；IDE 的 `panelEntry.ts` 收缩或删除。
- [ ] 更新设计文档（包结构以实际目录为准；OperatingFloor 不在当前分支，存量入口为 terminal / wallpaper / edge 三个）。

## 已知偏差与决策记录

1. 包结构沿用了 yuna 原目录（`components/` `hooks/` `utils/` `types/` `i18n/` `styles/`），新增 `runtime/` `theme/` `widget/` `vendor/`；设计文档里的 `ui/` 目录名映射为 `components/`。
2. `i18n/I18nContext.tsx` 的 `globalThis.__yunaI18nContext` 是 HMR 安全单例（非宿主依赖），保留。
3. 主窗口 `features/ai/yunaPanel` 运行时 hooks 无法直接当 IDE 运行时用（IDE 有 plan/team/导演/审批等专属能力）；IDE 切换时保留 `useAgentChatPanelProps` 链路，后续在 `useAgentChatRuntime` 加 `surface='ide'` 专属分支，再让 IDE 接入。
4. 当前分支无 `OperatingFloor`（已不在主窗口代码），设计中的 4 入口实际为 3 个存量入口 + 新接入的主窗口侧边栏。
