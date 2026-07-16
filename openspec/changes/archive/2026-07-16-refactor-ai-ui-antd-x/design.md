---
pulse_change: refactor-ai-ui-antd-x
role: technical-design
canonical_spec: openspec
archived-with: archive/2026-07-16-refactor-ai-ui-antd-x
status: archived
---

# Design: AI 对话 UI @ant-design/x 重构

## 架构决策

### 1. 组件映射策略

基于 Cherry Studio 前端 UI 逻辑分析，采用以下映射方案：

| 现有组件 | 替代方案 | 说明 |
|---------|---------|------|
| `Messages.tsx` | **移植 Cherry Studio `MessageVirtualList`**（非 Bubble.List） | 消息列表容器，提供虚拟化+智能滚动，renderItem 渲染 Bubble |
| `BubbleContent.tsx` | `Bubble` | 单条消息，`placement` 区分用户/助手 |
| `Inputbar.tsx` | `Sender` + `Attachments` + TipTap | 输入框 + 附件预览 + 富文本编辑 |
| `ThinkBlock/index.tsx` | `Think` | 可折叠推理展示 |
| `messageThoughtChain.tsx` | `ThoughtChain` | 多步工具/Agent 调用链 |
| `ToolExecIndicator` | `ThoughtChain` item | 工具执行状态 |
| `SubagentBlock.tsx` | `ThoughtChain` item | 子代理调用 |
| `Markdown/CodeBlock.tsx` | `CodeHighlighter` | 代码高亮 |
| `Markdown/MermaidBlock.tsx` | `Mermaid` | Mermaid 图表 |
| 消息底部按钮 | `Actions` | 复制/重新生成/翻译等 |
| 空状态 | `Welcome` + `Prompts` | 欢迎页 + 快捷提示 |
| ConfigProvider | `XProvider` | 全局主题 |

### 2. 分层架构

```
XProvider (全局主题)
  └─ UnifiedAiChatPanel (容器，保留定制功能)
       ├─ ConversationToolbar (保留：模型选择器)
       ├─ Welcome + Prompts (空状态)
       ├─ MessageVirtualList (移植自 Cherry Studio，虚拟化+智能滚动)
       │    └─ chatVirtualizerRuntime (滚动编排器：锚定/跟随/位置记忆)
       │    └─ renderItem: MessageGroup (多模型并排/网格布局)
       │         └─ Bubble (单条消息，@ant-design/x)
       │              ├─ header: 模型名 + 时间 + tokens
       │              ├─ content: Markdown / Think / ThoughtChain
       │              └─ footer: Actions (操作按钮 + 外部自定义项)
       ├─ SiblingNavigator (消息分支导航)
       └─ Sender + Attachments + TipTap (输入区)
```

### 3. Cherry Studio 关键逻辑借鉴

#### 3.1 消息渲染 — Parts 驱动 + 双投影

Cherry Studio 使用 AI SDK `UIMessage.parts` 扁平化 Part 数组驱动渲染，并区分流式/终态投影：
- **流式中（LiveProcessRun）**：推理+工具组合为透明折叠器，实时展示思考过程
- **完成后（CompletedProcessHistory）**：历史过程折叠，只展示最终答案

yuan-platform 实现：
- 保持现有 parts 类型系统（`types/parts.ts`）
- `Bubble` 的 `content` 使用 `contentRender` 自定义渲染，按 part 类型路由
- 流式状态通过 `Bubble.streaming` 控制
- 使用 `Think`（单块折叠）+ `ThoughtChain`（多步链）组合实现双投影

#### 3.2 思维链 — 推理参数 + 标签解析

Cherry Studio 在主进程通过 `extractReasoningMiddleware` 按模型类型选择标签名（`<think>`、`<thought>`、`<reasoning>`），不在渲染层做正则解析。

yuan-platform 实现：
- transport 层增加推理标签提取中间件
- 渲染层直接消费结构化 reasoning part

#### 3.3 工具调用 — 状态系统 + 动态标题

Cherry Studio 工具状态：pending → streaming → invoking → done/error/cancelled
- 映射到 `ThoughtChain` item 的 `status` 字段
- 动态标题稳定化（最小停留 700ms 防闪烁）

#### 3.4 输入框 — TipTap 富文本 + Token 化

Cherry Studio 使用 TipTap 编辑器，文件/知识库/技能以 Token（chip）嵌入文本流。

yuan-platform 实现（已有 TipTap 依赖）：
- 使用 `Sender` 替换外壳
- TipTap 编辑器嵌入 Sender 内部
- `Attachments` 管理文件预览
- 保持 `Sender.loading` 控制发送/暂停切换
- 保留 MCP 连接徽章、OCR 预处理集成

#### 3.5 多模型并排对比布局

Cherry Studio 支持 4 种多模型布局：fold（折叠）/ vertical（纵向）/ horizontal（横向）/ grid（网格）

yuan-platform 实现：
- 使用 CSS Grid 实现多模型并排
- 每个模型回复渲染为独立 `Bubble`
- 支持布局切换控件

#### 3.6 消息分支树导航

Cherry Studio 使用 `SiblingNavigator`（`< 1/N >`）切换分支。

yuan-platform 实现：
- 在消息 footer 区域添加分支导航器
- 支持兄弟消息切换和新建分支

#### 3.7 transport/hooks 优化

参考 Cherry Studio 的 overlay→DB 交接机制：
- 流式数据通过 overlay 实时累加
- 终端状态时确定性交接（refresh + resetOverlay）
- 评估重写 `SSEChatTransport` / `IpcChatTransport` 以获得更优体验
- 评估重写 `useV2RenderingPipeline` 等核心 hooks

#### 3.8 工具调用/MCP/Skills 展示（核心增强）

**现状分析**：当前已有基础实现（`messageThoughtChain.tsx` + `ToolExecIndicator` + `formatToolContent.ts`），使用 emoji 状态图标和简单 JSON 代码块展示。相比 Cherry Studio 差距显著。

**Cherry Studio 工具展示体系**（借鉴目标）：

| 特性 | Cherry Studio | yuan-platform 现状 | 重构目标 |
|------|--------------|-------------------|---------|
| 工具图标映射 | 30+ 种工具类型各有专属图标 | emoji（⏳🔄✅❌） | antd 图标按工具名映射 |
| 工具状态颜色 | primary/success/error/warning 色系 | emoji 颜色 | ThoughtChain status 色系 |
| MCP 工具卡片 | 参数表格 + Response 预览 + 自动展开/折叠 | JSON 代码块 | ThoughtChain item 内嵌参数表 + 结果卡片 |
| 工具活动描述 | "Searching xxx"、"Installing xxx" 等人类可读 | 工具名原始文本 | 参数→可读描述转换函数 |
| 流式参数解析 | partial-json 实时解析 | 完成后才展示 | 流式增量解析 |
| 工具标题稳定化 | 700ms 最小停留防闪烁 | 无 | 标题稳定化 hook |
| Bash 命令预览 | ANSI 高亮 + 智能截断 | 无 | 命令预览组件 |
| 文件路径可点击 | ClickableFilePath | 纯文本 | 可点击路径组件 |
| 终端输出渲染 | ansi-to-react ANSI 颜色 | 纯文本代码块 | ANSI 高亮渲染 |
| Diff 视图 | AgentFileDiffView | 无 | 文件编辑 diff 展示 |
| 子代理工具 | AgentToolCallCard + Flow 视图 | SubagentBlock | ThoughtChain item + 可展开详情 |
| 知识库搜索 | MessageKnowledgeSearch 专用卡片 | 无 | 知识库引用展示 |
| 网页搜索 | MessageWebSearch 专用卡片 | 无 | 搜索结果列表 |
| 引用/Citation | CitationsList + CitationTooltip | 无 | Sources 组件展示 |

**重构方案**：

**A. 工具状态系统升级**
```
状态映射：pending → 'pending' | streaming → 'pending' | invoking → 'pending' 
         done(成功) → 'success' | done(错误)/error → 'error' | cancelled → 'error'
ThoughtChain item status: 'pending' | 'success' | 'error'
```

**B. 工具渲染器注册表**（参考 Cherry Studio `toolRendererRegistry`）
```typescript
// 每种工具类型注册专属渲染器
const toolRenderers = {
  'bash': BashToolRenderer,      // 终端输出 + ANSI 高亮
  'read': ReadToolRenderer,      // 文件内容 + 代码高亮 + 行数统计
  'write': WriteToolRenderer,    // 写入内容 + 代码高亮
  'edit': EditToolRenderer,      // Diff 视图
  'grep': GrepToolRenderer,      // 搜索结果
  'web_search': WebSearchRenderer, // 搜索结果列表 + favicon
  'mcp_*': McpToolRenderer,     // MCP 通用卡片（参数表格 + Response）
  // ... 可扩展
}
```

**C. MCP 工具卡片设计**
- 标题行：`服务器名 : 工具名` + 状态指示器 + 自动批准标识
- 参数区：键值表格（key 列 primary 色，value 列 foreground 色）
- 结果区：text 尝试 JSON 美化、image 以 base64 展示、resource 显示 URI
- 自动展开（streaming）/ 折叠（done/error）
- 流式参数用 `partial-json` 增量解析

**D. Skills 调用展示**
- 使用 ThoughtChain item 展示 skill 调用
- 标题：Skill 图标 + skill 名称
- 内容：参数 + 执行结果
- 状态：pending（加载中）/ success（完成）/ error（失败）

**E. 工具活动描述生成**
```typescript
// 将工具调用参数转换为人类可读描述
function getToolActivity(toolName, input): string {
  if (toolName === 'bash') return `执行命令: ${input.command?.slice(0, 50)}`
  if (toolName === 'read') return `读取文件: ${input.path}`
  if (toolName === 'web_search') return `搜索: ${input.query}`
  if (toolName?.startsWith('mcp_')) return `MCP 工具: ${toolName.slice(4)}`
  return `调用工具: ${toolName}`
}
```

#### 3.9 错误处理系统（P0 关键）

**现状分析**：yuan-platform 当前错误信息混入 text part 或通过顶层 catch 弹出，没有专门的可视化错误展示，用户难以区分错误类型。

**Cherry Studio 错误体系**（借鉴目标）：
- 专用 `error` part 类型，渲染为友好错误卡片
- React ErrorBoundary 包裹消息组件，防止单条消息异常导致整列表崩溃
- 错误分类：网络错误 / 超时 / 模型不可用 / 配额超限 / 内容审核拦截 / 流式中断
- 错误卡片提供「重试」「查看详情」操作

**yuan-platform 实现**：
- `YuanMessagePart` 新增 `error` 类型（已在类型系统中定义但未实现渲染）
- 创建 `ErrorBlock` 渲染器：错误图标 + 分类标签 + 错误消息 + 操作按钮
- ErrorBoundary 包裹每个 `Bubble`，降级渲染为错误卡片
- 错误分类映射函数 `classifyError(error): ErrorCategory`

#### 3.10 滚动所有权与锚定（P0 关键基础设施）

**纠正重要假设**：原 design.md 第 6 节假设"Bubble.List 内置自动滚底可替换手动实现"。深度排查发现此假设**过度乐观**——@ant-design/x 的 Bubble.List `autoScroll` 仅做简单滚底，无法处理以下复杂场景：
- 用户上滚查看历史时，新 chunk 到达不应强制拉回底部
- 多模型并排时，单个模型更新不应触发整组滚动跳动
- 分支切换时应平滑滚动到目标消息
- "滚动到底部"按钮的显示/隐藏状态管理

**Cherry Studio 滚动基础设施**（直接移植，见 3.15 组件来源策略）：
- **chatVirtualizerRuntime**（1177 行编排器）：组合 6 个子 hooks，采用单写入者模型协调 scrollTop
- **useScrollAnchor**：顶钉锚定（用户消息固定顶部）+ 智能滚动决策
- **useAtBottomTracker + atBottomStateMachine**：at-bottom 状态机检测
- **useAutoStickToBottom**：流式输出时自动跟随底部
- **useScrollPositionMemory**：跨 topic 切换的滚动位置记忆
- **useSmoothScrollAnimation**：RAF 驱动的可取消平滑滚动
- **virtua** 库：提供动态高度虚拟化、shift（prepend 无跳动）、keepMounted、scrollToIndex

**yuan-platform 实现**（移植方案）：
- **直接移植** `list/` 目录 9 个文件（见 3.15 清单），引入 `virtua` 依赖
- React 19 `use()` → React 18 `useContext`（ScrollOwnershipContext）
- `useScrollPositionMemory` 的 CacheService → yuan 存储方案
- MessageVirtualList 中 `@cherrystudio/ui` 组件 → antd 等效物 + 脱敏改写
- 移植后获得生产级聊天滚动体验：动态高度虚拟化、流式跟随、阅读冻结、位置记忆

#### 3.11 流式打字平滑（P0 关键体验）

**现状分析**：yuan-platform 当前直接渲染每个流式 chunk，在低端设备或高速输出模型下会导致渲染抖动、CPU 尖峰。

**Cherry Studio useSmoothStream**（直接移植，零依赖）：
- 自适应抖动缓冲算法：根据 chunk 到达速率动态调整渲染节奏
- requestAnimationFrame 驱动的打字机效果
- 缓冲队列 + 速率限制：高速输出时节流渲染，低速时即时渲染
- 跟齐检测：当缓冲区堆积时加速追赶
- **零外部依赖**：仅 React + 浏览器原生 Intl.Segmenter + performance.now()，可直接复制

**yuan-platform 实现**（移植方案）：
- **直接复制** `useSmoothStream.ts`（359 行），无需任何修改
- Bubble 的 streaming content 通过该 hook 驱动
- API：`addChunk(chunk)` / `update(accumulated, isComplete)` / `reset()`

#### 3.12 占位与加载状态（P0）

**现状分析**：yuan-platform 等待模型响应期间无统一占位组件，体验空白。

**Cherry Studio PlaceholderBlock**（借鉴目标）：
- 四种状态：`thinking`（思考中）/ `connecting`（连接中）/ `waiting`（等待用户）/ `searching`（搜索中）
- 计时器：显示已耗时秒数
- shimmer 骨架屏动画
- 状态自动转换（connecting → thinking → streaming）

**yuan-platform 实现**：
- 创建 `XPlaceholderBlock` 组件，四种状态 + 计时器 + shimmer 动画
- 在首 token 到达前显示占位块
- 流式开始后过渡为实际内容

#### 3.13 辅助交互增强（P1）

| 特性 | Cherry Studio | yuan-platform 现状 | 重构目标 |
|------|--------------|-------------------|---------|
| 内联翻译 | translate part + 语言切换 + 译文/原文切换 | 无 | translate part 渲染器 + 切换控件 |
| Token 完整指标 | TTFT / tokens/s / 缓存命中 / 价格估算 | 仅总 tokens | header 展示完整指标 |
| 选中右键菜单 | 浮动操作栏（复制/翻译/引用） | 无 | 文本选中浮动操作栏 |
| 图片预览缩放 | 全屏预览 + 缩放/旋转 | 无 | 图片点击预览组件 |
| 无障碍 a11y | ARIA 标签 + 键盘导航 | 基础 | ARIA + 键盘导航 + 屏幕阅读器 |
| 消息压缩块 | 长消息折叠 + 展开全部 | 无 | 超长消息自动折叠 |

#### 3.14 历史数据持久化与回显（P0 CRITICAL）

**深度排查发现严重数据格式风险**：当前消息系统存在四套并行抽象（AiChatMessage / UIMessage / YuanUIMessage / PersistentMessage），且持久化层与渲染层结构性脱节。

**CRITICAL 风险清单**：

| 风险 | 描述 | 影响 |
|------|------|------|
| **parts 持久化脱节** | 渲染层有 8 种 YuanMessagePart，持久化层 PersistentMessage.parts 仅支持 2 种（text/file） | reasoning/tool-call/tool-result/error/citation/subagent 无法落库 |
| **PersistenceListener 丢弃 parts** | onDone 只更新 content 字符串，流式中到达的 reasoning/tool 全部丢弃 | 重载后富内容永久丢失，只看到纯文本 |
| **getSession 返回简化结构** | server/ai/sessions.ts 只返回 {role, content}，parts/metadata/真实 id 全部丢失 | 会话切换后历史消息降级 |
| **分支树元数据未写入** | parentId/siblingsGroupId schema 已定义但 appendMessage 不写入 | 分支树/多模型历史回溯不可用 |
| **历史消息 id 模板生成** | useConversationSessions 用 `hist-${id}-${i}` 模板 | 前端无法定位数据库真实记录，阻碍编辑/删除/分支 |
| **无数据迁移机制** | 无 migrate 脚本，parts 结构演进无版本化 | 旧消息兼容性无保障 |

**重构方案**：

**A. 统一持久化层 parts 类型**
- 扩展 `PersistentMessage.parts` 至 `YuanMessagePart[]`（完整 8 种）
- `SqliteBackend` 序列化/反序列化适配新类型
- `PersistenceListener.onDone` 写入完整 parts（从流式累积器获取）

**B. getSession 返回完整结构**
- `server/ai/sessions.ts` 返回完整 YuanUIMessage（含 parts + metadata + 真实 id + createdAt）
- 废弃 `{role, content}` 简化映射
- `useConversationSessions` 适配新结构，历史消息保留真实 id

**C. 分支树/多模型元数据落地**
- `SessionManager.appendMessage` 实际写入 parentId/siblingsGroupId
- 废弃内存级 treeShapeIndex，改用 backend 持久化

**D. 数据迁移机制**
- 引入 `schemaVersion` 字段到 MessageRow
- 编写迁移脚本：旧消息（仅 content）→ 生成单一 TextPart
- parts 结构演进时版本化升级

**E. 统一消息抽象**
- 消除 AiChatMessage / UIMessage 双轨并存
- 以 YuanUIMessage 为唯一权威源
- 移除 `as unknown as UIMessage` 断言链
- compat.ts 仅保留向后兼容降级（旧消息 → YuanUIMessage）

#### 3.15 组件来源策略：混合移植方案

**评估结论**：@ant-design/x 的 Bubble.List **不适合**作为消息列表容器（无虚拟化、无智能滚动、无流式平滑）。Cherry Studio 的消息列表组件（MessageList）**深度耦合**不可整体移植，但其 `list/` 目录的**滚动虚拟化引擎高度自包含**，可移植。

**推荐混合方案**：
```
Cherry Studio MessageVirtualList + chatVirtualizerRuntime  (滚动/虚拟化引擎)
    └── renderItem: 渲染 @ant-design/x 的 Bubble 组件  (消息内容渲染)
    └── useSmoothStream  (流式平滑，零依赖直接移植)
```

**可移植模块清单**（9 个文件，自包含滚动虚拟化引擎）：

| 文件 | 可移植性 | 改造点 |
|------|---------|--------|
| `scrollGeometry.ts` | 高 | 无需改造（纯函数） |
| `atBottomStateMachine.ts` | 高 | 无需改造（纯状态机） |
| `useSmoothScrollAnimation.ts` | 高 | 无需改造（仅 React） |
| `useAtBottomTracker.ts` | 高 | 无需改造 |
| `useAutoStickToBottom.ts` | 高 | 无需改造 |
| `useScrollAnchor.ts` (list) | 高 | 无需改造 |
| `useScrollPositionMemory.ts` | 中 | 替换 CacheService 为 yuan 存储 |
| `chatVirtualizerRuntime.tsx` | 中 | 引入 virtua 依赖 |
| `useSmoothStream.ts` | 高 | 无需改造（零依赖） |

**需要解决的兼容性问题**：
- 引入 `virtua` 依赖（Cherry Studio 用的虚拟列表库，非 @tanstack/react-virtual）
- React 19 `use()` API → React 18 `useContext`（ScrollOwnershipContext）
- MessageVirtualList 中的 `@cherrystudio/ui` 组件 → antd 等效物（Scrollbar/Button/Tooltip）
- 脱敏改写：移除 Cherry Studio 内部标识，改为通用可公开表达

**与 @ant-design/x 的关系**：
- **不使用** Bubble.List（用移植的 MessageVirtualList 替代）
- **继续使用** Bubble（单条消息渲染）、Sender、Welcome、Prompts、Think、ThoughtChain、CodeHighlighter、Mermaid、XProvider
- Bubble 作为 MessageVirtualList 的 renderItem 回调渲染

### 4. 样式策略

- **共存方案**：`XProvider` 包裹现有 antd 组件，styled-components 继续用于自定义样式
- **颜色系统**：沿用 `src/renderer/src/styles/Color.ts`，通过 `XProvider.theme.token` 注入
- **Bubble 变体**：用户消息 `variant="filled"`，助手消息 `variant="borderless"`

### 5. 定制功能保留

以下 Cherry Studio 不具备的定制功能保持现有实现：
- **ConversationToolbar**：对话模型选择器、会话管理
- **外部自定义操作项**：通过 Actions 的 children 或额外 prop 注入
- **McpConnectionBadge**：MCP 连接状态展示
- **useOcrPreprocess**：OCR 图片预处理
- **SkillPicker**：技能选择器
- **AiFloatingButton / AiDisplayToggle**：浮动按钮和显示切换
- **AskUserQuestionCard**：AskUserQuestion 展示卡片

### 6. 性能与体验基础设施

> **组件来源决策**：消息列表容器使用移植的 Cherry Studio `MessageVirtualList` + `chatVirtualizerRuntime`（见 3.15），**不使用** Bubble.List。以下基础设施通过移植获得。

- **虚拟列表**（见 3.15）：移植 Cherry Studio 基于 `virtua` 的 MessageVirtualList，提供动态高度虚拟化、shift（prepend 无跳动）、keepMounted、scrollToIndex
- **滚动控制**（见 3.10）：移植 chatVirtualizerRuntime 编排器（单写入者模型），含 useScrollAnchor/useAtBottomTracker/useAutoStickToBottom/useScrollPositionMemory
- **流式平滑**（见 3.11）：直接复制 useSmoothStream（零依赖，自适应抖动缓冲）
- `components` prop 保持稳定引用（useMemo），避免重渲染
- 流式期间 `streaming={true}`，最终 chunk 设 `streaming={false}`
- 多模型并排时使用 `React.memo` 避免单模型更新触发全组重渲染

### 7. 旧代码清理策略

重构完成后，**直接移除**被替代的旧版代码，不保留兼容层（compat.ts 仅保留旧消息格式降级映射，用于历史数据回显）。

**需移除的旧组件/模块**：
- `Messages.tsx` → 被 XMessageList（移植 MessageVirtualList）替代
- `BubbleContent.tsx` → 被 XBubble（@ant-design/x Bubble）替代
- `Inputbar.tsx` 及其子组件 → 被 XSender（Sender + TipTap）替代
- `ThinkBlock/index.tsx` → 被 XThinkBlock（Think）替代
- `messageThoughtChain.tsx` → 被 XToolChain（ThoughtChain）替代
- `ToolExecIndicator/index.tsx` → 被 ThoughtChain item 渲染替代
- `SubagentBlock.tsx` → 被 ThoughtChain item 渲染替代
- `Markdown/CodeBlock.tsx` → 被 CodeHighlighter 替代
- `Markdown/MermaidBlock.tsx` → 被 Mermaid 替代
- 旧 `types.ts`（ChatMessage 定义）→ 被 YuanUIMessage 统一替代后移除
- 旧滚动相关手动实现代码 → 被 chatVirtualizerRuntime 替代后移除
- `as unknown as UIMessage` 断言链 → 统一消息抽象后移除

**移除时机**：每个 Task 完成且验证通过后，立即移除对应的旧代码，不留废弃标记。

**保留的模块**：
- `compat.ts` — 保留旧消息 → YuanUIMessage 降级映射（用于历史数据回显）
- 所有定制功能组件（ConversationToolbar/McpConnectionBadge/SkillPicker/AskUserQuestionCard 等）
- types/parts.ts（扩展而非替换）

## 数据流

```
重构后 transport 层 (SSEChatTransport / IpcChatTransport，可能重写)
  → 重构后 hooks (useAiChat / useV2RenderingPipeline，可能重写)
    → Bubble.List items 映射
      → MessageGroup (多模型分组)
        → Bubble contentRender 按 part 路由
          ├─ text → Markdown (x-markdown)
          ├─ reasoning → Think
          ├─ tool → ThoughtChain
          └─ file → FileCard
    → SiblingNavigator (分支导航)
  → Sender + TipTap + Attachments (输入区)
```

## 非目标

- 不改变现有 IPC/nodeServer 通信架构（仅优化 transport 层实现）
- 不引入 Cherry Studio 的 SQLite 持久化方案（保持现有存储）
- 不实现 Cherry Studio 的多选模式和截图导出功能
