---
pulse_change: ai-yuna-replacement
workflow: solution
solution_version: 1
status: draft
---

# 主应用 AI 面板统一到 yuna（操作台 + AI 侧边栏替换）技术方案

## 1. 背景与目的

### 背景

仓库并存两套 AI 对话体系：

- **旧版**：`src/renderer/src/components/ai/shared`（548 文件 / 87,051 行，98 个测试）+ 四个入口适配层；内核为 `aiRuntime/agents/{app,desktop,edge,terminal,wallpaper}`，传输为 Electron IPC（`edge-ai-stream:*`，`IpcChatTransport`）+ nodeServer 双通道。
- **新版 yuna**：`src/renderer/packages/ide/src/features/yuna`（862 文件 / 250,875 行，169 个测试）；内核为 `aiRuntime/ide/*` + nodeServer `ideAsync/chatRpc.ts`（`runIdeChatTurn` 等），支持 ACP 驱动 code CLI；editor 右侧对话框 = `components/panel/AgentChatPanel`（73 文件 / 15,154 行）。

旧体系的四个替换目标：

| 入口 | 位置 | 规模 | 定制内容 |
|---|---|---|---|
| Edge AI 侧栏 | `features/edge/components/AiSidebar` | 18 文件 / 2,523 行 | 元素选择脚本、高亮、摘要卡、截图、标签上下文、技能选择 |
| 终端 AI 抽屉 | `features/terminal/shared/components/TerminalAiDrawer` | 131 行（共享目录 5 文件 / 437 行） | 三模式选择器（resident/Claude/OpenCode）、终端快捷指令 |
| 壁纸 AI 抽屉 | `features/videoDesktop/components/WallpaperAiDrawer` | 162 行 | 快捷指令、壁纸状态 |
| 操作台 | `features/ai/pages/OperatingFloor` | 引用 ai/shared 10 处 | 重聊天操作面板 |

四个入口通过 `UnifiedAiChatPanel`（`components/ai/shared/UnifiedAiChatPanel/index.tsx`）的 `featureType + FeatureSlots` 体系注入定制；全仓引用面 31 文件 / 87 处，收口良好。

### 目标

1. 操作台改用 yuna agent 页面的「项目列表 + 对话框」设计与操作。
2. 三个侧边栏/抽屉直接沿用 editor 右侧对话框（`AgentChatPanel`）。
3. 内核统一 `chatRpc`，按 `featureType` 委托旧域 agent 保特殊行为。
4. 历史会话丢弃，所有入口共享 yuna thread，实现无缝操作。

### 本方案要支撑的决策

- 样式隔离、组件引入方式、插槽扩展、内核委托路由、域上下文明细、数据模型七个架构落点（详见 design.md 决策 1-7）。
- 为后续实施 change 提供可直接引用的方案与任务草案。

## 2. 范围与非范围

### 范围

- 四入口 UI 替换（Edge 侧栏、终端抽屉、壁纸抽屉、操作台）。
- yuna 主题 CSS 复制 + `.yuna-scope` 作用域化脚本。
- `AgentChatPanel` 4 个通用插槽扩展。
- `chatRpc` 的 `featureType` 路由 + 域上下文字段 + 委托旧域 agent。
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
| 旧 shared 规模与测试 | `src/renderer/src/components/ai/shared`：548 文件 / 87,051 行 / 98 测试 |
| 旧引用面 | 31 文件 / 87 处（features/{ai,edge,terminal,terminalIntegration,videoDesktop,openclaw}） |
| 旧插槽体系 | `UnifiedAiChatPanel/index.tsx:35-94`：`featureType`、`FeatureSlots{headerExtra,aboveSender,aboveMessages,senderPrefix}`、`senderExtraFooter`、`promptGroups`、`customSendMessage` |
| 旧传输 | `shared/transport/IpcChatTransport.ts`：`edge-ai-stream:chunk/done/error`；`useAiChat.ts` 走 `ipcRendererInvoke` + `NodeIPCServerUrl` |
| 旧域内核 | `src/main/utils/aiRuntime/agents/{app,desktop,edge,terminal,wallpaper,subagents}`（aiRuntime 共 1,414 文件） |
| yuna 规模 | `packages/ide/src/features/yuna`：862 文件 / 250,875 行 / 169 测试 |
| yuna 样式入口加载 | `packages/ide/ideEntry.tsx:48-58`：`@fontsource/inter` + 8 个 CSS（`index.css` 691KB、`tokens.css`、`theme-dark/light`、`motion`、`mac-codex`、`terminal-window`、`appended`） |
| 样式污染源 1 | `styles/index.css` 含 `* {}`、`html, body {}`、`html[data-theme-switching]` 根级重置 |
| 样式污染源 2 | styles 下 30 处 `.ant-*` 覆盖 |
| 样式污染源 3 | 类名无前缀且通用（`.active` / `.bubble` / `.content-box` / `.app-layout`…） |
| CSS 变量绑定 | `styles/tokens.css`：`:root[data-ui-style='mac-codex']`（非裸 `:root`） |
| 面板样式双轨 | `.styles.ts` 走 styled-components（import `packages/ide/src/styles/{Color,FontSize,FontWeight,Radius,Spacing}`）+ 类名 CSS |
| 面板 import 无副作用 | panel/shell/sidebar/hooks/utils：自 import CSS **0 处**、模块级 `document/window` 顶层操作 **0 处** |
| 自拖样式的壳 | `AppMainWorkspace.tsx:322`、`EditorMainPanel.tsx:2`、`AppWorkspaceWelcome.tsx:2`、`EditorLeftSidebar.tsx:30` 自 import `editor-layout.css`（79KB）/ explorer CSS——**均非嵌入目标** |
| 面板 props 驱动 | `AgentChatPanel.tsx:114` `AgentChatPanelProps`（约 80 props，全为 yuna 特性，无通用插槽） |
| agent 页面零耦合 | `components/shell/AgentAgentCenterColumn.tsx`、`components/sidebar/AgentLeftSidebar.tsx`、`components/shell/AgentSidebarThreadItem.tsx`：import 全收口 yuna 内部，无 AppContext |
| yuna 内核入口 | `nodeServer/server/ideAsync/chatRpc.ts`（已解析 `knowledgeBaseIds/knowledgeItemIds` 等白名单字段，行号见 810/2219/3233/4833） |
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
4. 域行为通过**委托旧 `aiRuntime/agents/*`** 保留，禁止本期重写域 prompt。
5. 插槽为**可选 props**，不改 yuna 既有渲染路径（IDE 侧行为不回退）。
6. yuna 组件内部请求沿用其自身 axios 封装（`packages/ide/src/config/setupAxios`），不强制迁移 `useRequest`（跨包引用例外，记入规范豁免说明）。
7. 主进程逻辑 TDD + Jest；渲染层新文件 ≤250 行、中文行前注释、styled-components、禁 any。
8. 历史会话不迁移（直接丢弃）。
9. **严禁 mock / 占位实现**（项目规则）。

## 4. 需求澄清结论

| 问题 | 结论 |
|---|---|
| UI 层样式处理 | 接受复制 CSS 重新一套：复制主题 CSS 到 `src` + `.yuna-scope` 作用域化 |
| 替换 UI 来源 | 沿用 editor 右侧对话框（`AgentChatPanel`）替换现有 AI 侧边栏 |
| 操作台设计 | 直接使用 agent 页面的「项目 + 对话框」设计与操作（`AgentLeftSidebar + AgentAgentCenterColumn`） |
| 组件引入方式 | **直接 import packages/ide**（单份维护） |
| 内核路线 | **统一走 yuna 内核 + 按 featureType 委托域 agent** |
| 管理页范围 | **只动操作台 + 各 AI 侧边栏**，13 个管理页不动 |
| 必须保留能力 | 终端三模式 + 快照；壁纸/桌面快捷指令；知识库/技能/联网开关 |
| Edge 操作 | **改为 yuna 内置浏览器操作**（截图 + 标签上下文） |
| 点选元素交互 | **本期截图替代，点选二期** |
| 历史会话 | **不考虑，直接丢弃** |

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
│  chatRpc.ts ── featureType 路由                                  │
│    ├─ terminal / wallpaper → 委托 aiRuntime/agents/<domain>     │
│    └─ browser / app        → aiRuntime/ide/chat 常规轮次         │
│         （turnContext 组装 featureContext：快照/标签/截图）       │
└──────────────────────────────────────────────────────────────┘
     持久化统一：ideAsync thread（旧会话丢弃）
```

### 5.2 样式层实施

1. 复制 `ideEntry.tsx:52-58` 加载的 8 个 CSS 到 `src/renderer/src/styles/yuna/`（`index.css`、`tokens.css`、`theme-dark.css`、`theme-light.css`、`motion.css`、`mac-codex.css`、`terminal-window.css`、`appended.css`）。
2. 新增 postcss 改写脚本（`scripts/` 下，构建期或一次性执行+产物入库均可，P0 定）：
   - 全部类选择器加 `.yuna-scope` 前缀；
   - 删除 `*` / `html` / `body` 级规则与 `html[...]` 全局选择器（变量选择器转 `.yuna-scope[data-ui-style=...]`）；
   - 输出改写前后选择器统计报告。
3. 主应用入口引入作用域副本；面板挂载根渲染 `className="yuna-scope"` 并按主题设置 `data-ui-style`。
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

### 5.4 内核层接口草案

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
// featureType ∈ {terminal, wallpaper} → delegateAgentTurn(domain, turnPayload)
//   复用 aiRuntime/agents/<domain> 的系统提示与工具行为，
//   会话持久化/流式事件仍走 ide chat 的 pushIdeChatEvent 通道
// featureType ∈ {browser, app} → runIdeChatTurn（featureContext 进 turnContext）
```

设计要点（P0 定稿）：
- 委托轮次的**流式事件形状**必须与 ide chat 一致（渲染层只认 yuna 事件流）；
- `featureContext` 白名单解析参照 `chatRpc` 现有 `parseKnowledgeBaseIds` 模式；
- 终端三模式中 claude/opencode 走 yuna ACP 原生（不委托），resident 模式按 featureType=terminal 委托。

### 5.5 数据层

- 四入口旧会话 hooks（`useTerminalConversationSessions` / `useEdgeConversationSessions` / `useWallpaperConversationSessions` / OperatingFloor 会话）**删除**；
- 新会话统一 `useThreads` / `useThreadActions`（yuna）→ `ideAsync` thread 持久化；
- 旧 IPC 流通道 `edge-ai-stream:*` 及 `IpcChatTransport` 随清退移除（`SSEChatTransport` 等若仅被四入口使用一并删除；被管理页引用的保留）。

## 6. 分阶段实施计划

| 阶段 | 内容 | 工期 | 门禁 |
|---|---|---|---|
| **P0 Spike** | ① CSS 作用域化脚本跑通 5 项验证清单；② `AgentChatPanel` 挂进终端抽屉 PoC（含 I18n/Provider 包装）；③ `featureType` 委托接口设计定稿 | 1~2 周 | 四项污染检测全绿 + PoC 面板可用；**决策门禁，未过不进 P1** |
| **P1 组件落位** | 4 插槽实现；三侧边栏适配器改写；操作台重建（`AgentLeftSidebar + AgentAgentCenterColumn`）；快捷指令移植 | 2 周 | 四入口 UI 达标；IDE 侧回归无变化 |
| **P2 域管道** | `chatRpc` payload + 路由 + 委托实现（TDD）；终端快照/壁纸快捷指令/浏览器截图+标签上下文接入；模型选择对表（新面板读 yuna 设置） | 2~3 周 | 各域上下文端到端联调通过 |
| **P3 操作台打磨** | 「项目 + 对话」交互细节（新建/切换/重命名/删除线程，空态）、loading 态、错误态 | 1~2 周 | 与 IDE 操作一致性验收 |
| **P4 清退** | 删 `components/ai/shared` 与四入口旧实现；清理 31 个引用文件；失效测试迁移/删除；全量回归 | 1~2 周 | typecheck / lint / jest 全绿 |
| **合计** | | **7~11 周** | |

## 7. 风险与缓解

| # | 风险 | 等级 | 缓解 |
|---|---|---|---|
| R1 | CSS 作用域化后仍有类名/层叠残留冲突（与 Tailwind、openclaw globals.css） | 中 | P0 交集比对脚本前置；预留 3~5 天缓冲 |
| R2 | `AgentChatPanel` 实际 import 闭包触发未预见的 shell 依赖（appShellContexts 等） | 中 | P0 PoC 即验证；以 props 替代 context 的补丁点在适配层，不改 yuna |
| R3 | 委托轮次流式事件形状与 ide chat 不一致导致渲染层异常 | 中 | P0 接口设计先定事件契约；委托实现 TDD |
| R4 | 面板内 antd 实例继承主应用主题与 yuna 覆盖叠加出混合外观 | 低 | `.yuna-scope .ant-*` 前缀天然只作用面板内实例；P0 核对观感 |
| R5 | 双配置并存：13 管理页用 openclaw 配置体系，新面板读 yuna 设置 | 低 | P2 明确"新面板模型/知识库选择读 yuna 设置"，管理页不动（已确认范围） |
| R6 | 旧测试（98 个）随清退失去回归网 | 中 | P1/P2 按插槽、委托路由、域上下文补新 Jest 用例 |
| R7 | 被替换入口之外仍引用 ai/shared 的文件（31 个中含 terminalIntegration、edgeElectron 等） | 中 | P4 前先做引用分层：仅类型/工具引用的逐个切断，管理页引用的保留对应子集 |

## 8. 测试与验收

- **主进程（TDD）**：`featureType` 路由与委托、`featureContext` 白名单解析、流式事件契约——先测后码，Jest。
- **渲染层**：插槽注入行为（4 插槽各有渲染断言）；作用域样式脚本的产物快照测试（选择器前缀、重置剥离）；四入口适配器 smoke 测试。
- **回归**：IDE 侧（yuna 自有 169 测试）必须全绿——确保插槽改造不回退；主应用既有测试全绿。
- **人工验收**（对照 Success Criteria 1-7）：四入口视觉/操作、thread 互通、域能力（三模式/快照/快捷指令/截图+标签/知识库/技能/联网）、四项样式污染检测、清退完整性。
