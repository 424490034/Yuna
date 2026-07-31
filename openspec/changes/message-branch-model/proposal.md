## Why

当前 yuan-platform 的 regenerate（重新生成）功能采用线性消息模型：点击重新生成时，删除旧 assistant 回复及其后续消息，再重新发送 user 消息。而 Cherry Studio 采用分支（branch/sibling）模型：重新生成时创建新的 assistant 回复作为 sibling，新旧回复共存，用户可在不同回复间切换查看。

这种差异导致：
1. **用户体验不一致**：regenerate 后旧回复被完全删除，无法回退查看
2. **不支持多模型对比**：无法在同一轮对话中对比不同模型的回复
3. **与 Cherry Studio 生态对齐需求**：作为基于 Cherry Studio 的项目，需要在核心消息模型上保持对齐

## What Changes

- **消息列表渲染**：引入分支/sibling 展示能力，支持 `SiblingNavigator`（<i/N> 导航器）和 `MessageGroup`（多模型气泡组）
- **regenerate 逻辑重构**：从"删除+重发"改为"创建 sibling 分支"，保留旧回复
- **后端新增 API**：`createSibling`、`setActiveBranch`、`BranchMessage` 响应格式
- **SSE 传输层改造**：支持 `parentAnchorId` 参数和 `reservedMessages` 响应
- **消息列表数据层**：引入 `flattenBranchMessages` 展平逻辑和 `seedReservedMessages` 乐观注入机制

## Capabilities

### New Capabilities

- `message-branch-model`: 消息分支模型核心能力，包括 sibling 创建、分支切换、多回复共存
- `sibling-ui`: 分支消息 UI 组件，包括 SiblingNavigator、MessageGroup、MessageGroupModelList

### Modified Capabilities

<!-- 当前无需要修改的现有 spec -->

## Impact

- **前端组件**：新增 3-4 个 UI 组件，修改 4-5 个 hooks/数据层文件
- **后端 API**：新增 2 个 API 端点，修改消息列表和流式入口
- **数据模型**：`YuanUIMessage` 已有 `parentId`/`siblingsGroupId` 字段，无需迁移
- **数据库**：`ai_persistent_message_store` 表已有 `parentId`/`siblingsGroupId` 列，无需迁移