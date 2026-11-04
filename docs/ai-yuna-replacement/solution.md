---
pulse_change: ai-yuna-replacement
workflow: solution
solution_version: 2
status: draft
baseline_ref: 7156e598
updated_at: 2026-10-26
---

# 主应用 AI 面板统一到 yuna（操作台 + AI 侧边栏替换）技术方案

> **路径说明（2026-11-04）**：Edge 相关源码已由 eatures/edge/** 整体并入 eatures/edgeElectron/**；文中旧路径仅用于标识当时的迁移对象，现行实现请按新目录核对。

## 1. 背景与目的

### 背景

仓库并存两套 AI 对话体系：

- **旧版**：`src/renderer/src/components/ai/shared`（548 文件 / 91,708 行，98 个测试）+ 四个入口适配层；内核为 `aiRuntime/agents/{app,desktop,edge,terminal,wallpaper}`，传输为 Electron IPC（`edge-ai-stream:*`，`IpcChatTransport`）+ nodeServer 双通道。
- **新版 yuna**：`src/renderer/packages/ide/src/features/yuna`（907 文件 / 198,147 行 TS+TSX + 46,644 行 CSS，185 个测试）；内核为 `aiRuntime/ide/*` + nodeServer `ideAsync/chatRpc.ts`（`runIdeChatTurn` 等），支持 ACP 驱动 code CLI；editor 右侧对话框 = `components/panel/AgentChatPanel`。

旧体系的四个替换目标：

| 入口 | 位置 | 规模 | 定制内容 |
|---|---|---|---|
| Edge AI 侧栏 | `features/edge/components/AiSidebar` | 18 文件 / 2,523 行 | 元素选择脚本、高亮、摘要卡、截图、标签上下文、技能选择 |
| 终端 AI 抽屉 | `features/terminal/shared/components/TerminalAiDrawer` | 131 行（共享目录 5 文件 / 437 行） | 三模式选择器（resident/Claude/OpenCode）、终端快捷指令 |
| 壁纸 AI 抽屉 | `features/videoDesktop/components/WallpaperAiDrawer` | 162 行 | 快捷指令、壁纸状态 |
| 操作台 | `features/ai/pages/OperatingFloor` | 引用 ai/shared 10 处 | 重聊天操作面板 |

四个入口通过 `UnifiedAiChatPanel`（`components/ai/shared/UnifiedAiChatPanel/index.tsx`）的 `featureType + FeatureSlots` 体系注入定制；全仓 35 个文件引用 `components/ai/shared`，收口良好。

### 目标

1. 操作台改用 yuna agent 页面的「项目列表 + 对话框」设计与操作。
2. 三个侧边栏/抽屉直接沿用 editor 右侧对话框（`AgentChatPanel`）。
3. 内核统一 `chatRpc`，按 `featureType` 分流；terminal / wallpaper 域行为在 `aiRuntime/ide` 侧重写。
4. 历史会话丢弃，所有入口共享 yuna thread，实现无缝操作。

### 本方案要支撑的决策

- 样式隔离、组件引入方式、插槽扩展、内核分流路由、域上下文明细、数据模型七个架构落点（详见 design.md 决策 1-7）。
- 为后续实施 change 提供可直接引用的方案与任务草案。

## 2. 范围与非范围

### 范围

- 四入口 UI 替换（Edge 侧栏、终端抽屉、壁纸抽屉、操作台）。
- yuna 主题 CSS 复制 + `.yuna-scope` 作用域化脚本。
- `AgentChatPanel` 4 个通用插槽扩展。
- `chatRpc` 的 `featureType` 路由 + 域上下文字段 + terminal / wallpaper 域行为在 ide 侧重写。
- 浏览器入口改接 yuna 内置浏览器通道（截图 + 标签上下文）。
- 会话统一 yuna thread（旧会话丢弃）。
- 旧 `components/ai/shared` 与四入口旧实现清退。
- 主进程逻辑 Jest 测试（TDD）。

### 非范围

- `features/ai` 其余 13 个管理页（AgentManager / KnowledgeBase / Translate / Gateway / Channels / McpManager / PromptManager / SkillManager / LocalModel / CodeCli / FeatureSettings / FileProcessor / TraceSettings）。
- 历史会话迁移。
- Edge 点选元素交互（二期；本期截图替代）。
- 旧 `sync/` 云同步、AIMedia 多媒体生成、citations、翻译浮层能力迁移。
- `packages/ide` 内部重构。
- 主应用 openclaw 模型/Agent 配置体系改造。

## 3. 现状与约束（已验证）

### 事实表

| 事实 | 位置 / 数据 |
|---|---|
| 旧 shared 规模与测试 | `src/renderer/src/components/ai/shared`：548 文件 / 91,708 行 / 98 测试 |
| 旧引用面 | 35 个文件引用 `components/ai/shared`（features/{ai,edge,terminal,terminalIntegration,videoDesktop,openclaw} 等） |
| 旧插槽体系 | `UnifiedAiChatPanel/index.tsx:35-94`：`featureType`、`FeatureSlots{headerExtra,aboveSender,aboveMessages,senderPrefix}`、`senderExtraFooter`、`promptGroups`、`customSendMessage` |
| 旧传输 | `shared/transport/IpcChatTransport.ts`：`edge-ai-stream:chunk/done/error`；`useAiChat.ts` 走 `ipcRendererInvoke` + `NodeIPCServerUrl` |
| 旧域内核 | `src/main/utils/aiRuntime/agents/{app,desktop,edge,terminal,wallpaper,subagents}`（aiRuntime 共 1,851 文件） |
| yuna 规模 | `packages/ide/src/features/yuna`：907 文件 / 198,147 行 / 185 测试 |
| yuna 样式入口加载 | `packages/ide/ideEntry.tsx:48-60`：4 个 `@fontsource/inter` + 8 个 CSS（`index.css` 695KB / 29,106 行、`tokens.css`、`theme-dark/light`、`motion`、`mac-codex`、`terminal-window`、`appended`，合计 37,168 行） |
| 样式污染源 1 | `styles/index.css:180-197` 含 `* {}`、`html, body {}`、`html[data-theme-switching]` 根级重置 |
| 样式污染源 2 | styles 下 70+ 处 `.ant-` 引用（index 53 行 / terminal-window 10 行等） |
| 样式污染源 3 | 类名无前缀且通用（`.active` / `.bubble` / `.content-box` / `.app-layout`…） |
| CSS 变量绑定 | `styles/tokens.css`：`:root[data-ui-style='mac-codex']`（非裸 `:root`） |
| 面板样式双轨 | `.styles.ts` 走 styled-components（import `packages/ide/src/styles/{Color,FontSize,FontWeight,Radius,Spacing}`）+ 类名 CSS |
| 面板 import 无副作用 | panel/shell/sidebar/hooks/utils：自 import CSS **0 处**、模块级 `document/window` 顶层操作 **0 处** |
| 自拖样式的壳 | `AppMainWorkspace.tsx:322`、`EditorMainPanel.tsx:2`、`AppWorkspaceWelcome.tsx:2`、`EditorLeftSidebar.tsx:30` 自 import `editor-layout.css`（77KB / 3,031 行）/ explorer CSS——**均非嵌入目标** |
| 面板 props 驱动 | `AgentChatPanel.tsx:116` `AgentChatPanelProps`（约 80 props，全为 yuna 特性，无通用插槽） |
| agent 页面零耦合 | `components/shell/AgentAgentCenterColumn.tsx`、`components/sidebar/AgentLeftSidebar.tsx`、`components/shell/AgentSidebarThreadItem.tsx`：import 全收口 yuna 内部，无 AppContext |
| yuna 内核入口 | `nodeServer/server/ideAsync/chatRpc.ts`（7,051 行；已解析 `knowledgeBaseIds/knowledgeItemIds` 等白名单字段，实测锚点 1079 / 2321 / 2700 / 3892） |
| 终端快照原生支持 | `aiRuntime/ide/chat/__tests__/terminalSnapshotInjection.test.ts` |
| yuna 上下文管线 | `aiRuntime/ide/chat/{chatContextCore,turnContextCore,workspaceContextCore,gitContextBlock}` |
| ACP 传输 | `shared/types/codeCliAcp` + `yuna/utils/acpStreamAdapter.ts`；`useStreamingChat.ts`（69KB）走 axios + `NodeIPCServerUrl` + queueIpc |
| yuna 内置浏览器 | `components/AgentBrowserWindowSurface.tsx`（282KB，含 `screenshotPage`/`capturePage`）；主进程 `aiRuntime/ide/browser/` 11 模块（playwrightTool、playwrightBridge、captureAnalysis、humanCursor、humanizedActions、browserMitmProxy、browserConfigCore、browserControl 等） |
| Edge 点选脚本 | `edge/components/AiSidebar/utils/{elementSelectionScript,highlightScript}.ts` + `components/ElementSummaryCard.tsx`（yuna 无等价物） |
| 构建同源 | `vite.config.ts:521-527` 多入口（index/ide 同 config 同依赖树）；`tsconfig.json` `paths: {"*": ["./*"]}`；`packages/ide` 无独立 package.json |
| ideEntry 独立声明 | `ideEntry.tsx` 头注释："完全独立…与 src/renderer/src 无任何依赖" |

### 硬约束

1. 样式必须走 `.yuna-scope` 作用域副本，**禁止原样引入** 8 个 CSS。
2. CSS 变量选择器改写到面板根节点承载 data 属性，**不修改主应用 `html`**。
3. 嵌入组合**禁用**四个自 import CSS 的壳组件（`AppMainWorkspace / EditorMainPanel / AppWorkspaceWelcome / EditorLeftSidebar`）。
4. 域行为**在 yuna 内核侧重建**（不委托旧 `aiRuntime/agents/*`）；重建范围经核证仅 terminal 提示词/工具 + wallpaper 提示词/5 工具，**与 plan 模式零耦合**。
5. 插槽为**可选 props**，不改 yuna 既有渲染路径（IDE 侧行为不回退）。
6. yuna 组件内部请求沿用其自身 axios 封装（`packages/ide/src/config/setupAxios`），不强制迁移 `useRequest`（跨包引用例外，记入规范豁免说明）。
7. 主进程逻辑 TDD + Jest；渲染层新文件 ≤250 行、中文行前注释、styled-components、禁 any。
8. 历史会话不迁移（直接丢弃）。
9. **严禁 mock / 占位实现**（项目规则）。
10. 旧体系清退遵守**保留清单**（design.md 决策 8.2）：`codeCli/**`、`gateway/**`、`observability/**`、`channels/**`、`edge/edgeIpc/**`、`runtimes/dsh/**` 不得随旧内核删除。
11. 删除浏览器自动化栈前，先在 yuna `playwrightTool.ts` 补齐 `drag` 与 `dialog` 两个 action（能力缺口，design.md 决策 8.4）。

## 4. 需求澄清结论

| 问题 | 结论 |
|---|---|
| UI 层样式处理 | 接受复制 CSS 重新一套：复制主题 CSS 到 `src` + `.yuna-scope` 作用域化 |
| 替换 UI 来源 | 沿用 editor 右侧对话框（`AgentChatPanel`）替换现有 AI 侧边栏 |
| 操作台设计 | 直接使用 agent 页面的「项目 + 对话框」设计与操作（`AgentLeftSidebar + AgentAgentCenterColumn`） |
| 组件引入方式 | **直接 import packages/ide**（单份维护） |
| 内核路线 | **全量 yuna 内核**（不委托旧域 agent），旧 AI 体系（claude 内核 + FeatureAgents + 旧流式核心 + 旧 subagent + edgePlaywright）**整体退役** |
| 管理页范围 | **只动操作台 + 各 AI 侧边栏**，13 个管理页不下线但需切数据源 |
| 必须保留能力 | 终端三模式 + 快照；壁纸/桌面快捷指令；知识库/技能/联网开关 |
| Edge 操作 | **改为 yuna 内置浏览器操作**（截图 + 标签上下文）；旧 edgePlaywright 栈退役前需补 `drag` / `dialog` action |
| 点选元素交互 | **本期截图替代，点选二期** |
| 历史会话 | **不考虑，直接丢弃** |
| 旧 plan 模式 | 渲染层随 `ai/shared` 清退；主进程 plan 契约随 FeatureAgents 退场；**terminal/wallpaper 与 plan 零耦合**，无需为域重建 plan 逻辑 |

## 5. 架构设计

### 5.1 总体分层

```
┌─ 渲染层（主应用 src/renderer/src）─────────────────────────────┐
│  TerminalAiDrawer / AiSidebar / WallpaperAiDrawer / 操作台      │
│  └─ 薄适配器（模式选择器、快捷指令、标题 → 4 插槽注入）          │
│      └─ AgentChatPanel / AgentLeftSidebar+AgentAgentCenterColumn│
│           （直接 import packages/ide，包 I18nContext + Provider）│
├─ 样式层 ──────────────────────────────────────────────────────┤
│  src/renderer/src/styles/yuna/*.css（.yuna-scope 作用域副本）   │
│  styled-components 轨道（.styles.ts）天然隔离，无需处理          │
├─ 传输层 ──────────────────────────────────────────────────────┤
│  axiosInstance + NodeIPCServerUrl → nodeServer ideAsync         │
│  payload: { ...chat:send, featureType, featureContext }         │
├─ 内核层（主进程 src/main）─────────────────────────────────────┤
│  chatRpc.ts ── featureType 路由（全部走 ide 轮次）                 │
│    featureContext 经 turnContext 组装进轮次：快照/标签/截图/快捷指令  │
│    terminal 的 claude/opencode 模式 → yuna ACP（codeCliAcp）        │
│    域行为（terminal 提示词+工具 / wallpaper 提示词+5 工具）在 ide 侧重建│
├─ 旧体系退场（design.md 决策 8）────────────────────────────────┤
│  删除：runtimes/claudeCode(39) / FeatureAgents(≈20) / edgePlaywright(35)│
│        core/stream 旧流式核心 / 旧 subagent(15) / 旧 nodeServer 路由(15)│
│  保留：codeCli / gateway / observability / channels / edgeIpc / dsh │
└──────────────────────────────────────────────────────────────┘
     持久化统一：ideAsync thread（旧会话丢弃）
```

### 5.2 样式层实施

1. 由 postcss 插件读取 `ideEntry.tsx:52-60` 加载的 8 个 CSS（`index.css`、`tokens.css`、`theme-dark.css`、`theme-light.css`、`motion.css`、`mac-codex.css`、`terminal-window.css`、`appended.css`），构建期生成作用域副本，**产物不入库**。
2. 改写规则：
   - 全部类选择器加 `.yuna-scope` 前缀；
   - 删除 `*` / `html` / `body` 级规则与 `html[...]` 全局选择器（变量选择器转 `.yuna-scope[data-ui-style=...]`）；
   - 输出改写前后选择器统计报告。
3. 以 Vite 虚拟模块注入主应用 `index` 入口（dev/build 同源）；面板挂载根固定 `data-ui-style="mac-codex"`，`data-color-scheme` 跟随主应用 `Theme.White/Dark`。
4. 冲突检测脚本：与 `src/renderer/index.css` 做选择器交集比对，残留冲突逐条处理。
5. 字体：主应用已有 `@fontsource/inter` 引入则复用，否则补引（P0 核对 `index.tsx`）。

### 5.3 组件层实施

**终端抽屉**（原 131 行适配器改写）：

```tsx
<ResizableAiDrawer storageKey="terminal-ai-drawer-width" visible={visible}>
  <YunaScope>                                   {/* yuna-scope 类 + data-ui-style */}
    <YunaI18nProvider>
      <AgentChatPanel
        {...useAgentChatPanelProps(...)}        // yuna 既有组装 hook
        senderPrefix={<ModeSelect ... />}       // resident/claude/opencode
        aboveMessages={<QuickActions ... />}     // 终端快捷指令
        headerExtra={...}
      />
    </YunaI18nProvider>
  </YunaScope>
</ResizableAiDrawer>
```

**Edge / 壁纸抽屉**：同构，差异仅在插槽内容与 `featureType`。

**操作台**：

```tsx
<div className="yuna-scope" data-ui-style={...}>
  <YunaI18nProvider>
    <AgentLeftSidebar ... />        {/* 项目/线程列表 */}
    <AgentAgentCenterColumn ... />  {/* 对话中心（内含 AgentChatPanel） */}
  </YunaI18nProvider>
</div>
```

**插槽改造**：`AgentChatPanelProps` 增加 4 个可选 ReactNode（design.md 决策 3），`SharedComposerProps` 对应透传到 `ChatComposer`。

**迁移的薄 UI**：旧 `promptGroups` 快捷指令、`ElementSummaryCard`（二期）、模式选择器——按旧适配器 1:1 移植，预计每入口 <200 行。

**Provider 依赖清单**（P1 落位时以 `useAgentChatPanelProps` + `AgentChatPanel` 实际 import 闭包为准，预置）：I18nContext、streamingStore（模块单例）、ComposerActionsContext、appShellContexts 中面板实际用到的 `useAppShellChromeCore/GitFiles/GitMeta`——若触发 shell 依赖，按"以 props 替代 context"方式在适配层补默认值。

### 5.4 内核层接口草案（全量 yuna 内核）

```ts
// chat:send payload 扩展
interface FeatureEnvelope {
  featureType: 'app' | 'terminal' | 'wallpaper' | 'browser';
  featureContext?: {
    mode?: 'resident' | 'claude' | 'opencode';   // 终端三模式
    terminalSnapshot?: string;                    // 终端快照（ide 已有注入先例）
    quickActions?: string[];                      // 快捷指令上下文
    browserTab?: { url: string; title: string };  // 当前标签
    screenshotId?: string;                        // capturePage 产物引用
  };
}

// chatRpc 路由（新增，TDD）
// 全部 featureType → runIdeChatTurn（featureContext 经 turnContext 组装进轮次）
// terminal 的 claude/opencode 模式 → yuna ACP（codeCliAcp）接管
```

**域行为重建范围（经核证，域与 plan 模式零耦合）**：

| 域 | 待迁移内容 | 目标落点 | 工作量 |
|---|---|---|---|
| terminal | 三模式系统提示词（`agents/terminal/prompts/{resident,claude,opencode}_prompt.md`）+ cwd/terminalTitle 上下文拼接 + `terminalTools`（10.5KB）+ `terminalIpcBridge`（7KB，取快照） | ide 侧 systemPrompt 片段 + ide 工具集（参照 `buildIdeToolSet()` 注入方式）；快照复用既有 `terminalSnapshot` 管线 | 2~3 天 |
| wallpaper | 系统提示词（`agents/wallpaper/prompts/system_prompt.md`）+ 5 个壁纸工具（`ai/tools/wallpaper/*`，**实现不随旧体系退场**，只需在 ide 工具集注册） | ide 侧 systemPrompt 片段 + ide 工具集注册 | 1~2 天 |
| browser | 旧 `edgePlaywright` 10 工具 → yuna `playwrightTool` action 体系；**先补 `drag` / `dialog` 两个缺口 action** | `aiRuntime/ide/browser/playwrightTool.ts` | 2~3 天 |

设计要点（P0 定稿）：
- `featureContext` 白名单解析参照 `chatRpc` 现有 `parseKnowledgeBaseIds` 模式；
- 旧 `executionMode`（app/terminal: `default｜plan`；edge: `auto｜explore｜ask`）与 `planModelId` / `smallModelId` 随 FeatureAgents 退场，**不为 terminal/wallpaper 重建**；**基线核对**：FeatureSettings 页本无执行模式配置（执行模式入口在 composer `executionModeTool`，持久化 `claude_permission_mode`），故该页只需回归测试锁定，执行模式 UI 随 `ai/shared` 在 P4-4 退场；
- 旧 plan 渲染层（`ExitPlanModeToolRenderer` / `executionModeTool` / `permissionModeTool`）随 `ai/shared` 删除。

### 5.5 数据层

- 四入口旧会话 hooks（`useTerminalConversationSessions` / `useEdgeConversationSessions` / `useWallpaperConversationSessions` / OperatingFloor 会话）**删除**；
- 新会话统一 `useThreads` / `useThreadActions`（yuna）→ `ideAsync` thread 持久化；
- 旧 IPC 流通道 `edge-ai-stream:*` 及 `IpcChatTransport` 随清退移除（`SSEChatTransport` 等若仅被四入口使用一并删除；被管理页引用的保留）。

### 5.6 旧体系退役（详见 design.md 决策 8；已按 P0 三项实证调研修正）

| 组 | 删除对象 | 规模 | 前置条件 |
|---|---|---|---|
| G1 | `runtimes/claudeCode/**` | 49 文件 ~935KB | `agentSession/**` 的 4 处 claudeCode 耦合先摘除（D3）；`registerDrivers` 移除该 driver |
| G2 | 旧域 agent **聊天装配层**（6 个 `*AiAgent.ts` + `createFeatureAgent` + `featureAgentModelResolution` + `agents/shared/{featureAgent,featureChatParams}`）+ `nodeServer/server/{edge,terminal,wallpaper,desktop,app}/ai/chat.ts` 聊天路由 + `nodeServer/server/ai/{sessions,unifiedStreamChat,featureAgent,agentSession*,subagent}` 路由 | ~30 文件 | terminal/wallpaper 域行为已在 ide 侧重建并验收；`core/agentLifecycle` / `promptAssembler` / `toolExecutor` / `EdgeChatContextProvider` / `edgeSteerContinuation` 同步改造（D6） |
| G3a | `agents/edge/edgePlaywright/tools/**`（10 个 page 工具）+ `promptTemplates.ts` + `elementContext.ts` | ~13 文件 | yuna `playwrightTool` 补齐 `drag` / `dialog`（P2-5）；`fill` vs 逐字 `type` 语义差异验证通过 |
| G3b | `core/stream/**` **执行链**（StreamManager / ChatContextProvider / AgentChatContextProvider / dispatch / edgeSteerContinuation / listeners / lifecycle / pipeStreamLoop / compactReplay / chunkConverter 等） | 34 文件 ~313KB | 保留 `core/stream/types.ts`（3 处纯类型引用）；`nodeServer/server/edge/ai/{streamChat,streamInspect}` 随 G2 一并退场 |
| G4 | `aiRuntime/mastra/**`（实测仅 `mastraInstance.ts`）+ `agents/subagents` 的 Mastra 专属部分（`mastraAgentFactory` / `mastraToolAdapter` / `mastraProviderRegistry` / `mastraModelResolver`，4 文件） | 5 文件 | `gateway/proxyStream.ts` 摘除 `SystemAiAgent` 依赖（D5） |

**降级冻结（本期不删）**：`aiRuntime/agentSession/**`（除随 G1 摘除的 claudeCode 依赖外）、`agents/subagents` 注册表本体（`SkillService` + AgentManager 依赖）、`agents/{wallpaper,desktop}/*Tools` 与对应非聊天 AI 路由（壁纸分类/推荐/风格匹配、桌面整理/建议）、`agents/edge/edgePlaywright` 浏览器底座（`main.ts:39` import + `edge/settings.ts`）、`agents/edge/edgeIpc/**`。

**必须保留**：`aiRuntime/codeCli/**` + `nodeServer/server/ai/codeCli/**`（yuna 共用，**实证不依赖 claudeCode**）、`aiRuntime/gateway/**`、`aiRuntime/observability/**`、`aiRuntime/mcp/**`、`aiRuntime/core/{session,sessionManager,tools,types,chatStreamAdapter,memory,skills}`、`nodeServer/server/channels/**`（OpenClaw 渠道，**实证不经过 claudeCode driver**）、`core/stream/types.ts`、`aiRuntime/runtimes/dsh/**`。

> **可删面较初版收窄**：初版按目录整删估算 ~130+ 文件 / ~1.5MB；精确扫描后实际可删约 **130 文件 / ~1.4MB**（浏览器底座、subagent 注册表、工具集、codeCli、agentSession 主体均需保留或降级；G1 49 文件 + G3b 34 文件已占大头）。

## 6. 分阶段实施计划

| 阶段 | 内容 | 工期 | 门禁 |
|---|---|---|---|
| **P0 Spike**（✅ 三项调研已完成，结论见 design.md 决策 8） | ① CSS 作用域化脚本跑通 5 项验证清单；② `AgentChatPanel` 挂进终端抽屉 PoC（含 I18n/Provider 包装）；③ `featureType` payload/事件契约定稿；④ **退役面确认清单**（已产出：G1-G4 + 降级冻结 + 保留清单）；⑤ yuna browser `drag`/`dialog` 缺口（**已确认：缺 2 个 + fill/type 语义差异 1 处**）；⑥ OpenClaw 渠道链路（**已确认：不经过 claudeCode driver，无需切换**） | 1~2 周 | 四项污染检测全绿 + PoC 面板可用；**决策门禁，未过不进 P1** |
| **P1 组件落位** | 4 插槽实现；三侧边栏适配器改写；操作台重建（`AgentLeftSidebar + AgentAgentCenterColumn`）；快捷指令移植 | 2 周 | 四入口 UI 达标；IDE 侧回归无变化 |
| **P2 域管道 + 域行为重建** | `chatRpc` payload + 路由 + 事件契约（TDD）；terminal 提示词/工具迁 ide（2~3 天）；wallpaper 提示词/5 工具接入（1~2 天）；**yuna `playwrightTool` 补 `drag` + `dialog`（1~2 天）**；**`fill` vs 逐字 `type` 语义差异验证**；终端快照/壁纸快捷指令/浏览器截图+标签上下文接入；模型选择对表 | 2~3 周 | 各域上下文端到端联调通过；域行为对表逐条验收 |
| **P3 操作台打磨 + 管理页切源** | 「项目 + 对话」交互细节；13 管理页切数据源（AgentManager / FeatureSettings / TraceSettings） | 1~2 周 | 与 IDE 操作一致性验收；管理页无失效入口 |
| **P4 清退** | 渲染层：删 `components/ai/shared` + 四入口旧实现 + 31 个引用文件清理；主进程：按 G1→G2→G3a→G3b→G4 顺序删除，**每组删除前跑 import 图校验 + 全量测试**；降级冻结项补「已冻结」标记与文档登记 | 3~4 周 | typecheck / lint / jest 全绿；保留清单零误删 |
| **合计** | | **11~16 周** | |

> 工期构成：域行为重建 **+3~5 天**（域与 plan 零耦合）；浏览器缺口补丁 **+1~2 天**（较初版少）；大头仍是 **P4 清退面**（~130 文件 / ~1.4MB，其中 G1 49 文件 + G3b 34 文件）与 P2 的域重建。**初版假设的「OpenClaw 渠道 claude→ACP 切换（2~3 天）」经实证取消**；**新增** agentSession 连带改造（D3）、gateway 摘 SystemAiAgent（D5）、core 共用模块改造（D6）三项工作（已含在 P2/P4 内）。

## 7. 风险与缓解

| # | 风险 | 等级 | 缓解 |
|---|---|---|---|
| R1 | CSS 作用域化后仍有类名/层叠残留冲突（与 Tailwind、openclaw globals.css） | 中 | P0 交集比对脚本前置；预留 3~5 天缓冲 |
| R2 | `AgentChatPanel` 实际 import 闭包触发未预见的 shell 依赖（appShellContexts 等） | 中 | P0 PoC 即验证；以 props 替代 context 的补丁点在适配层，不改 yuna |
| R3 | 全量 yuna 内核后 terminal/wallpaper 域行为与旧实现存在行为差异 | 中 | P0 产出域行为对表清单；P2 逐条验收（域与 plan 零耦合，重建面小） |
| R4 | 面板内 antd 实例继承主应用主题与 yuna 覆盖叠加出混合外观 | 低 | `.yuna-scope .ant-*` 前缀天然只作用面板内实例；P0 核对观感 |
| R5 | 双配置并存：13 管理页用 openclaw 配置体系，新面板读 yuna 设置 | 低 | P2 明确"新面板模型/知识库选择读 yuna 设置"；P3 逐页切数据源 |
| R6 | 旧测试（98 个 + 主进程旧体系测试）随清退失去回归网 | 中 | P1/P2 补新 Jest 用例；G1-G4 每组删除前跑全量 |
| R7 | 被替换入口之外仍引用 ai/shared 的文件（31 个中含 terminalIntegration、edgeElectron 等） | 中 | P4 前做引用分层：仅类型/工具引用的逐个切断，管理页引用的保留对应子集 |
| ~~R8~~ | ~~OpenClaw 渠道 claude 后端依赖 claudeCode driver~~ | — | **已作废（实证）**：`server/openclaw/**` 对 agentSession/claudeCode/runtimeDriver 零引用；渠道统一经 `ChannelTurnRunner` 走线程轮次，旧单轮链路已清理。**无需 ACP 切换** |
| R9 | 浏览器能力缺口：yuna 无 `drag` / `dialog`；`fill` 与旧逐字 `type` 语义不同 | 中 | **P0 已确认 2 缺 1 差异**；P2 补两个 action（1~2 天）+ 语义差异验证；**未补齐不得删 G3a** |
| R10 | 清退误删共用底座（codeCli / gateway / observability / channels / edgeIpc / dsh / core 公共模块 / **edgePlaywright 浏览器底座** / **壁纸桌面工具集**） | 高 | design.md 决策 8.2 保留清单 + 8.3 冻结清单写入删除前置校验（import 图自动核对） |
| R11 | `core/stream` 执行链的共用方（`ai/utils/interaction.ts`、`channels/ChannelAdapterListener.ts`、`edge/ai/streamInspect.ts`）需保留 `types.ts` | 中 | 删除执行链时保留 `core/stream/types.ts`（或把 ChatChunk 等类型上移 `core/types.ts`） |
| R12 | `gateway/proxyStream.ts` 依赖 `agents/SystemAiAgent` → 删域 agent 会打断 OpenClaw 网关 | 高 | D5：先给 gateway 换 yuna 等价链路或裁剪旧分支，再执行 G2 |
| R13 | 旧 subagent 体系被 `SkillService` / AgentManager / Mastra 三方耦合 → 整删会打断技能与子代管理 | 高 | D4：仅删 Mastra 专属部分；注册表本体降级冻结，等管理页迁移 |
| R14 | 壁纸/桌面**非聊天 AI 功能**（分类/推荐/风格匹配/整理/建议）依赖域工具集 | 中 | 8.2 保留 `agents/{wallpaper,desktop}/*Tools` 与对应路由，不随 G2 删 |


## 8. 测试与验收

- **主进程（TDD）**：`featureType` 路由、`featureContext` 白名单解析、流式事件契约、域提示词组装、ide 工具集注册（wallpaper 5 工具 / terminal 工具）——先测后码，Jest。
- **渲染层**：插槽注入行为（4 插槽各有渲染断言）；作用域样式脚本的产物快照测试（选择器前缀、重置剥离）；四入口适配器 smoke 测试。
- **yuna 侧**：`playwrightTool` 新增 `drag` / `dialog` action 的行为测试（对照旧 `pageDragTool` / `pageHandleDialogTool` 用例）。
- **OpenClaw 渠道**：ACP 切换后渠道消息收发端到端用例（`nodeServer/server/channels/__tests__/ChannelAdapterListener.test.ts` 扩展）。
- **回归**：IDE 侧（yuna 自有 169 测试）必须全绿；主应用既有测试全绿；G1-G4 每组删除后全量跑一次。
- **人工验收**（对照 Success Criteria 1-7）：四入口视觉/操作、thread 互通、域能力（三模式/快照/快捷指令/截图+标签/知识库/技能/联网/拖拽/弹窗）、四项样式污染检测、清退完整性（保留清单零误删）。

