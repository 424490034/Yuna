## Context

yuan-platform 的 AI 消息渲染链路在 4 个方面与 cherry-studio 存在差距：

1. **流式渲染效率** — 当前 `useExecutionOverlay` 使用 `readUIMessageStream` 已实现基础流式覆盖层，但缺少 `shareSettledPartReferences` 机制。每次流式更新都会创建新的 part 引用，导致 React 重新渲染所有 part，即使内容未变化。
2. **分区算法精度** — 当前 `projectParts()` 仅按 part type 做简单分类，无法处理复杂场景（如 tool 调用后跟 text 回答，text 后跟更多 tool 调用）。`BubbleContent.tsx` 和 `MessageProcessGroup` 消费此分区结果。
3. **Part 类型标准化** — 当前使用 `SubagentPart`（`type: 'subagent'`）作为自定义类型，独立于 AI SDK 的 Part 类型体系，无法利用 SDK 内置的序列化/反序列化支持。
4. **工具渲染器覆盖** — 当前注册 26 个映射项，但与 cherry-studio 的 30+ 相比，缺少 AgentToolRenderer、TaskToolRenderer 增强、AskUserQuestionRenderer 等高级渲染器。

## Goals / Non-Goals

**Goals:**
- 实现 `shareSettledPartReferences` 机制，稳定 part 在流式更新中保持引用不变
- 实现 `projectCompletedMessageParts()` 回答锚点检测算法，精确分区 history/result
- 将 `SubagentPart` 标准化为 `AgentTaskEventPartData`（`data-agent-task-event`），复用 AI SDK DataUIPart 机制
- 补齐工具渲染器到 30+，覆盖 Agent、Task、Skill、AskUserQuestion 等高级渲染器
- 保持向后兼容性，现有 API 和消费者不受影响

**Non-Goals:**
- 不修改 AI SDK 的 `readUIMessageStream` 核心逻辑
- 不修改后端流式传输协议（SSE 事件格式不变）
- 不修改 DB 存储模型（Part 标准化仅在渲染层处理）
- 不涉及 cherry-studio 的 `TopicStreamSubscription` 移植（yuan-platform 使用 SSE 传输，架构不同）

## Decisions

### D1: shareSettledPartReferences 实现策略

**方案选择：** 在 `useExecutionOverlay` 中实现 `shareSettledPartReferences` 包装器，而非修改 `readUIMessageStream`

**理由：**
- `readUIMessageStream` 是 AI SDK 的标准函数，不应修改
- 包装器方案：每次流式快照到达后，对比新旧 parts，对已完成（`state: 'done'`）且内容未变的 part 保持旧引用
- 对 `text-delta`/`reasoning-delta` 等流式中的 part 使用新引用
- 对 `tool-call`/`tool-result` 等完成后不再变化的 part 保持引用

**替代方案：** 重写 `readUIMessageStream` 返回结果 → 拒绝，维护成本高

### D2: projectCompletedMessageParts 回答锚点检测

**方案选择：** 新增 `projectCompletedMessageParts()` 函数，保留现有 `projectParts()` 用于流式消息

**理由：**
- 流式消息（active=true）仍使用 `projectParts()` 按 type 简单分类
- 已完成消息（active=false）使用 `projectCompletedMessageParts()` 精确检测锚点
- 锚点检测规则：从后向前扫描，找到最后一个 `isSubstantiveAnswerPart`（text 内容非空且非纯工具输出描述）
- 锚点之前的 tool/reasoning/subagent 归为 process 区
- 锚点及之后的 text/file/data-translation 归为 result 区

**替代方案：** 统一使用新算法 → 拒绝，流式消息中无法确定"最后一个回答"

### D3: SubagentPart → AgentTaskEventPartData 标准化

**方案选择：** 使用 AI SDK 的 `DataUIPart` 机制，添加 `type: 'data-agent-task-event'` 作为新的 part 类型

**理由：**
- `DataUIPart` 是 AI SDK 的标准扩展点，支持 `data: { type: string, ... }` 格式
- 标准化后可以利用 SDK 的流式合并和序列化能力
- 保留 `SubagentPart` 接口作为 type alias，保留 `isSubagentPart()` type guard
- 添加 `toAgentTaskEventPart()` 转换函数

**替代方案：** 继续使用自定义 `type: 'subagent'` → 拒绝，偏离 SDK 生态

### D4: 工具渲染器补齐

**方案选择：** 新增组件，参考 cherry-studio 的 `AgentToolRenderer` 模式

**理由：**
- 现有 `AgentExecutionTimelineAdapters` 已提供基础的适配器模式
- 新增 `AgentToolRenderer` 实现通用 Agent 工具渲染，支持子智能体工具调用的展开/折叠
- 增强 `TaskToolRenderer` 支持更多任务操作类型
- 新增 `AskUserQuestionRenderer` 渲染用户提问交互
- 增强 `SkillToolRenderer` 显示更多 Skill 执行元数据

## Risks / Trade-offs

| 风险 | 缓解措施 |
|------|----------|
| shareSettledPartReferences 的深比较可能导致性能开销 | 仅对 `state: 'done'` 的 part 做比较，流式中的 part 不比较 |
| 回答锚点检测可能误判（如空 text 被误判为锚点） | 要求 `text.trim().length > 0` 且非纯工具描述文本 |
| SubagentPart 标准化可能导致旧的 SubagentPart 数据无法渲染 | 保留 type guard 兼容两种格式，渲染时统一处理 |
| 新增渲染器可能与现有注册项冲突 | 使用 `toLowerCase()` 统一键名，避免重复注册 |