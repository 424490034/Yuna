## Why

yuan-platform 的 AI 消息渲染链路与 cherry-studio 相比存在 4 个关键差异，导致流式渲染效率较低、分区算法不够精确、Part 类型不够标准化、工具渲染器覆盖不够全面。补齐这些差异可以提升 AI 交互的流畅度、渲染性能和可维护性。

## What Changes

### 1. useExecutionOverlay 流式优化（shareSettledPartReferences）

- 当前 `useExecutionOverlay` 已使用 `readUIMessageStream` 实现基础流式覆盖层
- 缺少 `shareSettledPartReferences` 机制：稳定 part 在流式更新中保持引用不变，避免不必要的重渲染
- 实现 `readUIMessageStream` 的共享引用模式，让已完成的 text/reasoning/tool-call 等 part 在后续 delta 更新中保持同一引用

### 2. projectParts() 分区算法优化

- 当前 `projectParts()` 仅按 part type 分类（reasoning/tool-call → process，text/file → result）
- 参考 cherry-studio 的 `projectCompletedMessageParts()` 实现"回答锚点"检测：
  - 从后向前扫描 parts，找到最后一个 `isSubstantiveAnswerPart`（有意义的回答 text 或 data 块）
  - 锚点之前的 tool/reasoning 归为 history（process 区）
  - 锚点之后的归为 result 区
  - 复杂场景下 history/result 划分更精确

### 3. SubagentPart → AgentTaskEventPartData 标准化

- 当前使用自定义 `SubagentPart` 类型（`type: 'subagent'`），独立于 AI SDK 的 Part 类型体系
- 改为复用 AI SDK 的 `DataUIPart` 机制，使用 `type: 'data-agent-task-event'` 作为内置 part 类型
- 标准化后与 `AgentTaskEventPartData` 接口对齐，支持更丰富的子智能体事件数据
- 向后兼容：保留 `SubagentPart` 的 type guard 和转换函数，API 层保持兼容

### 4. 补齐工具渲染器（从 ~26 到 30+）

- 当前注册了约 26 个工具渲染器映射项（对应 ~12 个独立组件）
- 需要新增的高级渲染器：
  - **AgentToolRenderer** — 通用 Agent 工具渲染器，支持子智能体工具调用的展开/折叠
  - **TaskToolRenderer** — 任务管理工具增强（TaskCreate/TaskUpdate/TaskList/TaskOutput）
  - **SkillToolRenderer** — Skill 工具渲染器增强
  - **AskUserQuestionRenderer** — 用户提问工具渲染器
  - **SearchToolRenderer** — 搜索工具增强
  - 参考 cherry-studio 的 `AgentToolRenderer` 模式，实现工具名称到组件的智能路由

## Capabilities

### New Capabilities
- `streaming-overlay-optimization`: 流式覆盖层引用稳定性优化
- `part-partition-algorithm`: 精确的 part 分区算法（回答锚点检测）
- `part-type-standardization`: SubagentPart → AgentTaskEventPartData 标准化
- `tool-renderer-enhancement`: 工具渲染器补齐

### Modified Capabilities
- 无（当前不存在对应的 spec 文件，本次为新增能力）

## Impact

### 影响范围
- `src/renderer/src/components/ai/shared/hooks/useExecutionOverlay.ts` — 流式优化
- `src/renderer/src/components/ai/shared/Messages/utils/messagePartLayouts.ts` — 分区算法
- `src/renderer/src/components/ai/shared/types/parts.ts` — Part 类型标准化
- `src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/` — 渲染器补齐
- `src/renderer/src/components/ai/shared/Messages/components/MessageProcessGroup/` — 消费分区算法
- `src/renderer/src/components/ai/shared/Messages/components/BubbleContent.tsx` — 消费分区算法

### 兼容性
- SubagentPart 标准化需要保留向后兼容的 type guard
- 分区算法变更不影响已完成消息的显示（仅流式消息的分区逻辑变化）
- 渲染器新增不影响已有注册项