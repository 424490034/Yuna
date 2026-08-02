## Context

当前 Composer 采用扁平架构，`Inputbar` 组件承担了编辑器 UI、业务逻辑、状态管理的全部职责。同步自 cherry-studio 的 composer 分层架构文件已就位但未接入，形成 59 个死文件。

**现状架构：**
```
V2ChatContent → InputArea → ConversationComposerSlot → Inputbar (扁平)
```

**目标架构：**
```
V2ChatContent → InputArea → ConversationComposerSlot → ComposerCore
  → ChatComposer/AgentComposer → ComposerSurface (编辑器)
```

### 当前状态
- `ConversationComposerSlot` + `ComposerCore` + `ComposerContext` 已激活（覆盖层系统）
- `Inputbar` 是打通的全功能组件（1000 行，props 驱动）
- L1 `variants/shared/` 13 个文件已适配（9 个可用 + 3 个已修复 + 1 个依赖 L2）
- L2-L4 约 56 个文件已同步但未接入
- L5 `paste/` 有 3 个重复文件

## Goals / Non-Goals

**Goals:**
- 激活 L2 `toolRuntime/` + `tools/` 工具运行时系统，从 props 驱动改为 Provider 驱动
- 激活 L3 `ChatComposer`/`AgentComposer` 变体，替换 `Inputbar` 的场景 props
- 激活 L4 `ComposerSurface` 编辑器组件 + `tokenView/` 体系
- 适配 `V2ChatContent` 集成 `ComposerSurface` + `ChatComposer`/`AgentComposer`
- 清理 L5 重复文件

**Non-Goals:**
- 不修改消息渲染层（MessageList、Bubble 等）
- 不涉及后端 API 变更
- 不修改 Agent 工具渲染器（AskUserQuestionCard 等已独立）
- 不涉及 ConversationComposerStage 布局引擎（yuan-platform 使用静态 flex 布局）

## Decisions

### D1: 替换策略 — 渐进式而非一次性替换

**方案**：分阶段替换，每阶段保持 `Inputbar` 可用作为回退。

**阶段 1（工具运行时）**：在 `Inputbar` 内部集成 `ComposerToolRuntimeProvider`，将现有 props 式工具管理（文件、知识库、网络搜索）逐步迁移到 Provider 驱动。此阶段 `Inputbar` 对外接口不变。

**阶段 2（编辑器替换）**：将 `Inputbar` 内部的 TipTap 编辑器替换为 `ComposerSurface`，保持 `Inputbar` 的 props 接口不变。

**阶段 3（变体接入）**：创建 `ChatComposer`/`AgentComposer` 适配层，`Inputbar` 内部委托给对应的变体组件。

**阶段 4（Inputbar 废弃）**：`V2ChatContent` 直接使用 `ComposerSurface` + `ChatComposer`/`AgentComposer`，`Inputbar` 标记为 `@deprecated`。

**理由**：一次性替换风险高，`Inputbar` 有大量外部消费者。渐进式替换允许每个阶段独立验证。

### D2: 工具运行时 — Provider 注入而非重构

**方案**：`ComposerToolRuntimeProvider` 包裹 `Inputbar` 内容，工具状态通过 `ComposerToolState`/`ComposerToolDispatch` context 访问。`Inputbar` 的现有 props（`knowledgeBaseIds`、`knowledgeBaseOptions` 等）作为 Provider 的初始状态注入。

**理由**：`Inputbar` 有 20+ 个 props，全部改为 context 消费需要大规模重构。Provider 注入方式允许 props 和 context 共存，逐步迁移。

### D3: ComposerSurface — 替换内部编辑器而非替换 Inputbar

**方案**：`Inputbar` 当前使用 `useComposerEditor` hook 创建 TipTap 编辑器。将 `useComposerEditor` 替换为 `ComposerSurface` 的内部编辑器创建逻辑，保持 `Inputbar` 的对外接口。

**理由**：`ComposerSurface` 是 cherry-studio 的编辑器组件，包含完整的 draft 序列化/反序列化、token 管理、工具栏渲染能力。直接替换内部编辑器可以复用这些能力，同时保持 `Inputbar` 的 props 接口不变。

### D4: ChatComposer 适配 — 创建适配层而非直接使用

**方案**：`ChatComposer` 和 `AgentComposer` 是 cherry-studio 的变体组件，它们依赖 `ComposerSurface` 和工具运行时。创建适配层组件 `ChatComposerAdapter`/`AgentComposerAdapter`，将 `Inputbar` 的 props 映射到 `ChatComposer`/`AgentComposer` 的 props。

**理由**：`ChatComposer` 的 props 接口与 `Inputbar` 不同。适配层允许渐进式替换，`V2ChatContent` 无需一次性修改所有 props。

### D5: 文件组织 — 保持现有目录结构

**方案**：激活的文件保持现有位置（`composer/` 下），不移动。`Inputbar` 废弃后保留文件但标记 `@deprecated`，不删除（避免破坏现有引用）。

**理由**：移动文件会产生大量 import 变更，增加 review 负担。现有目录结构已与 cherry-studio 对齐，利于后续同步。

## Risks / Trade-offs

| 风险 | 缓解 |
|------|------|
| ComposerToolRuntimeProvider 增加渲染层级，可能影响性能 | Provider 使用稳定的 context 引用，不触发额外 re-render |
| ComposerSurface 与 Inputbar 的编辑器行为差异 | 阶段 2 期间保持两个编辑器共存，通过 feature flag 切换验证 |
| ChatComposer 依赖的 16 个 hooks 中部分不适用于 yuan-platform | 适配层选择性使用 hooks，未使用的通过条件判断跳过 |
| 渐进式替换周期长，阶段间可能产生技术债务 | 每个阶段完成后清理过渡代码，不留 TODO |
| Inputbar 的 20+ props 与 ChatComposer 的 props 接口不完全匹配 | 适配层 props 映射处理差异，未映射的 props 标记为 `@deprecated` |

## Migration Plan

### Phase 1: 工具运行时激活
1. 修复 `toolRuntime/types.ts` 的 cherry-studio 依赖（`toolLauncher` 引用）
2. 激活 `ComposerToolRuntimeProvider` + `ComposerToolRuntimeHost`
3. 在 `Inputbar` 中集成 Provider，将现有工具状态注入
4. 验证：工具运行时 Provider 正确包裹，现有功能不受影响

### Phase 2: ComposerSurface 编辑器替换
1. 激活 `ComposerSurface` 依赖的 6 个顶层文件（`composerPreset`、`draft/serialize`、`draft/deserialize`、`tokenNode`、`useComposerEditorFrameSizing`、`useCompactComposerPresentation`）
2. 修复这些文件的 cherry-studio 依赖
3. 将 `Inputbar` 内部编辑器替换为 `ComposerSurface`
4. 验证：编辑器功能（输入、token、附件、粘贴）正常

### Phase 3: ChatComposer/AgentComposer 变体接入
1. 激活 `ChatComposer` + `AgentComposer`
2. 创建适配层组件，将 `Inputbar` props 映射到变体 props
3. 激活 `chat/` 和 `agent/` 子目录文件
4. 验证：Chat 和 Agent 场景的 composer 功能正常

### Phase 4: Inputbar 废弃
1. 修改 `V2ChatContent` 直接使用 `ComposerSurface` + `ChatComposer`/`AgentComposer`
2. `Inputbar` 标记为 `@deprecated`
3. 清理 L5 重复文件
4. 验证：全量 typecheck + 测试通过

## Open Questions
- `ComposerSurface` 的 draft 序列化/反序列化是否与当前 `useComposerEditor` 的序列化格式兼容？
- `ChatComposer` 的 `useChatMentionedModels` hook 是否适用于 yuan-platform 的模型选择体系？
- `ComposerSpeedControl` 的 reasoning effort 控制是否需要后端 API 支持？