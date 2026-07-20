## 1. 流式 Overlay 优化（shareSettledPartReferences）

- [x] 1.1 实现 `shareSettledPartReferences()` 纯函数：接收 oldParts 和 newParts，返回稳定化后的 newParts（已完成的 part 保持引用）
- [x] 1.2 在 `useExecutionOverlay` 中集成 `shareSettledPartReferences`：每个流式快照更新后调用，仅对 `state: 'done'` 的 part 做引用稳定化
- [x] 1.3 为 `shareSettledPartReferences` 添加单元测试：验证 done part 保持引用、流式 part 使用新引用、id 匹配逻辑

## 2. 分区算法优化（projectCompletedMessageParts）

- [x] 2.1 实现 `isSubstantiveAnswerPart()` 判定函数：text 非空、data-translation 非空为 true，tool-call/reasoning 等为 false
- [x] 2.2 实现 `projectCompletedMessageParts()` 函数：从后向前扫描找到锚点，锚点前归 process，锚点及后归 result
- [x] 2.3 在 `BubbleContent.tsx` 中集成新分区函数：已完成消息使用 `projectCompletedMessageParts()`，流式消息使用 `projectParts()`
- [x] 2.4 为分区函数添加单元测试：验证锚点检测、边缘情况（无锚点、纯工具调用、混合消息）

## 3. Part 类型标准化（SubagentPart → AgentTaskEventPartData）

- [x] 3.1 定义 `AgentTaskEventPartData` 接口和 `DataAgentTaskEventPart` 类型（`type: 'data-agent-task-event'`）
- [x] 3.2 更新 `YuanMessagePart` 联合类型，添加 `DataAgentTaskEventPart` 作为新成员
- [x] 3.3 实现 `isSubagentPart()` type guard，兼容 old `type: 'subagent'` 和 new `type: 'data-agent-task-event'`
- [x] 3.4 实现 `toAgentTaskEventPart()` 和 `fromAgentTaskEventPart()` 转换函数
- [x] 3.5 更新 `MessageProcessGroup` 中的 `subagentShared.ts` 和消费方，支持两种格式
- [x] 3.6 为类型标准化添加单元测试

## 4. 工具渲染器补齐

- [x] 4.1 实现 `AgentToolRenderer` 组件：通用 Agent 工具渲染器，支持展开/折叠
- [x] 4.2 增强 `TaskToolRenderer`：支持 TaskCreate/TaskUpdate/TaskList/TaskGet/TaskStop/TaskOutput 等操作类型
- [x] 4.3 实现 `AskUserQuestionRenderer` 组件：结构化问题展示，支持多选
- [x] 4.4 增强 `SkillToolRenderer`：显示更多 Skill 执行元数据
- [x] 4.5 将所有新渲染器注册到 `toolRendererRegistry`
- [x] 4.6 为新增渲染器添加单元测试