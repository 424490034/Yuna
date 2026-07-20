## ADDED Requirements

### Requirement: projectCompletedMessageParts 回答锚点检测

系统 SHALL 提供 `projectCompletedMessageParts()` 函数，针对已完成消息实现"回答锚点"检测算法，精确划分 history（process 区）和 result 区。

#### Scenario: 从后向前扫描找到锚点
- **WHEN** 调用 `projectCompletedMessageParts(parts)`，parts 包含 reasoning、tool-call、text 混合
- **THEN** 从后向前扫描，找到最后一个 `isSubstantiveAnswerPart` 作为锚点

#### Scenario: 锚点之前的 tool/reasoning 归为 process 区
- **WHEN** 锚点之前存在 tool-call 和 reasoning parts
- **THEN** 这些 parts 归入 `processEntries`

#### Scenario: 锚点及之后的 text 归为 result 区
- **WHEN** 锚点及之后存在 text parts
- **THEN** 这些 parts 归入 `resultEntries`

#### Scenario: 无锚点时兜底到现有 projectParts 逻辑
- **WHEN** parts 中不存在任何 `isSubstantiveAnswerPart`（如纯工具调用消息）
- **THEN** 回退到 `projectParts()` 的按 type 分类逻辑

### Requirement: isSubstantiveAnswerPart 判定

系统 SHALL 提供 `isSubstantiveAnswerPart()` 函数，判定给定 part 是否为有意义的回答。

#### Scenario: 非空 text 为有意义回答
- **WHEN** part 类型为 `text` 且 `text.trim().length > 0`
- **THEN** `isSubstantiveAnswerPart()` 返回 `true`

#### Scenario: data-translation 为有意义回答
- **WHEN** part 类型为 `data-translation` 且 `translatedText` 非空
- **THEN** `isSubstantiveAnswerPart()` 返回 `true`

#### Scenario: 空 text 不为有意义回答
- **WHEN** part 类型为 `text` 但内容为空或仅含空白字符
- **THEN** `isSubstantiveAnswerPart()` 返回 `false`

#### Scenario: tool-call/reasoning 不为有意义回答
- **WHEN** part 类型为 `tool-call`、`reasoning`、`tool-result`、`subagent`、`error`
- **THEN** `isSubstantiveAnswerPart()` 返回 `false`

### Requirement: 流式消息保持现有分区逻辑

系统 SHALL 保留现有 `projectParts()` 函数，用于流式消息（active=true）的分区。已完成消息（active=false）使用新的 `projectCompletedMessageParts()`。

#### Scenario: 流式消息使用 projectParts
- **WHEN** `isActive=true` 调用分区函数
- **THEN** 使用 `projectParts()` 按 type 简单分类

#### Scenario: 已完成消息使用 projectCompletedMessageParts
- **WHEN** `isActive=false` 调用分区函数
- **THEN** 使用 `projectCompletedMessageParts()` 进行锚点检测