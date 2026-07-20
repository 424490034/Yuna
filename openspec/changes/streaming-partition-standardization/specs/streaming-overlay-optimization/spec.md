## ADDED Requirements

### Requirement: shareSettledPartReferences 稳定 Part 引用机制

系统 SHALL 在 `useExecutionOverlay` 中实现 `shareSettledPartReferences` 机制，确保流式更新时已完成（`state: 'done'`）且内容未变的 Part 保持同一 JavaScript 引用，避免不必要的 React 重渲染。

#### Scenario: 已完成 text part 保持引用
- **WHEN** 流式快照更新，之前的 text part 已处于 `state: 'done'` 且内容未变
- **THEN** 新快照中该 text part 引用与旧快照相同

#### Scenario: 流式中的 text delta 使用新引用
- **WHEN** 流式快照更新，text part 仍处于 `state: 'pending'` 或 `state: 'streaming'`
- **THEN** 新快照中该 text part 使用新引用（允许 React 更新 UI）

#### Scenario: 已完成 tool-call part 保持引用
- **WHEN** 流式快照更新，tool-call part 已完成且参数未变
- **THEN** 新快照中该 tool-call part 引用与旧快照相同

#### Scenario: 引用比较仅对 done part 生效
- **WHEN** 流式快照更新，part 的 `state` 不是 `'done'`
- **THEN** 系统 SHALL NOT 对该 part 进行引用共享

### Requirement: 引用稳定化函数实现

系统 SHALL 提供 `shareSettledPartReferences` 纯函数，接收旧 parts 数组和新 parts 数组，返回稳定化后的 parts 数组。

#### Scenario: 稳定化函数返回新数组
- **WHEN** 调用 `shareSettledPartReferences(oldParts, newParts)`
- **THEN** 返回新数组实例（即使所有 part 都稳定，数组引用也不同）

#### Scenario: 稳定化函数通过 id 匹配 part
- **WHEN** 新旧 parts 中 `id` 相同的 part 内容相同且均为 `state: 'done'`
- **THEN** 新数组中该位置使用旧 part 引用

#### Scenario: 稳定化函数不会修改旧数组
- **WHEN** 调用 `shareSettledPartReferences`
- **THEN** 旧 parts 数组不会被修改