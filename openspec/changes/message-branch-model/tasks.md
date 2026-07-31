## 1. 后端 API 就绪

- [ ] 1.1 **数据库迁移**：`ai_persistent_message_store` 表新增 `isActiveBranch` 列（INTEGER DEFAULT 1）
- [ ] 1.2 **类型定义**：`PersistentMessage` 和 `YuanUIMessageMetadata` 新增 `isActiveBranch` 字段
- [ ] 1.3 **PersistenceBackend 接口扩展**：新增 `createSibling`、`setActiveBranch`、`listMessagesBySiblingsGroupId` 方法
- [ ] 1.4 **SqliteBackend 实现**：实现 `createSibling`（分配/继承 siblingsGroupId，回填源消息）、`setActiveBranch`（切换 topic 活跃分支）
- [ ] 1.5 **SqliteBackend 扩展**：`updateMessage` 支持更新 `siblingsGroupId` 和 `isActiveBranch`，`listMessages` 支持按 `siblingsGroupId` 过滤
- [ ] 1.6 **新增 `POST /messages/:id/siblings` 端点**：创建 sibling 分支，返回新消息（含 siblingsGroup）
- [ ] 1.7 **新增 `POST /topics/:topicId/setActiveBranch` 端点**：切换活跃分支，返回活跃路径
- [ ] 1.8 **修改消息列表接口为 `BranchMessage[]` 格式**：每条消息附带 siblingsGroup 数组，新增 `activeNodeId` 字段
- [ ] 1.9 **修改 `AIStreamOpen` handler**：支持 `parentAnchorId` 参数和 `reservedMessages` 响应
- [ ] 1.10 **`PersistentChatContextProvider` 改造**：`createPlaceholder` 支持 `siblingsGroupId`，`prepareSubmitDispatch` 启用 `resolvePersistentSiblingsGroupId` 分配组 ID

## 2. 前端数据层改造

- [ ] 2.1 实现 `flattenBranchMessages` 展平逻辑（BranchMessage[] → DisplayBranchMessage[]，按 modelId 分桶，用户消息直接通过）
- [ ] 2.2 实现 `seedReservedMessages` 乐观注入机制（将后端占位符注入 SWR 缓存，使用 seedOptimisticBranch）
- [ ] 2.3 实现 `buildSiblingsMap` 构建 sibling 导航映射（用户消息按 siblingsGroupId 分组，assistant 消息按 (siblingsGroupId, modelId) 分组）
- [ ] 2.4 修改 `SSEChatTransport` 支持 `parentAnchorId` 参数（trigger=regenerate-message 时携带，请求/响应体扩展）
- [ ] 2.5 修改 `useTopicMessages` 加载 `BranchMessage[]` 格式并调用 `flattenBranchMessages` 展平
- [ ] 2.6 `compat.ts` 补充转换：`toYuanUIMessage`/`fromYuanUIMessage` 支持 `siblingsGroupId` 和 `isActiveBranch`

## 3. UI 组件对接

- [ ] 3.1 **SiblingNavigator 对接**：连接 `onNewBranch` → `handleRegenerate`，左右箭头切换 → `handleSetActiveBranch`
- [ ] 3.2 **MessageGroup 对接**：连接 `onSelectMessage` → `handleSetActiveBranch`，默认 fold 模式
- [ ] 3.3 **SiblingsContext 更新**：`buildSiblingsMap` 按新规则构建（用户/assistant 分别处理）
- [ ] 3.4 **消息列表集成**：完善分支渲染流程，确保 `flattenBranchMessages` 的输出正确渲染

## 4. regenerate 逻辑切换

- [ ] 4.1 重构 `useV2ChatOverrides.handleRegenerate`：从"删除+重发"改为"创建 sibling（POST /messages/:id/siblings）+ 注入 reservedMessages + SSE 流携带 parentAnchorId"
- [ ] 4.2 新增 `handleSetActiveBranch`：切换活跃分支（调用后端 API + 刷新消息列表 + 更新 activeNodeId）
- [ ] 4.3 重构 `handleResend` 为 `handleForkAndResend`：编辑重发时创建 sibling 而非替换

## 5. 测试与验证

- [ ] 5.1 编写后端 API 单元测试（createSibling、setActiveBranch、BranchMessage 格式）
- [ ] 5.2 编写前端数据层测试（flattenBranchMessages、seedReservedMessages、buildSiblingsMap）
- [ ] 5.3 编写 UI 组件对接测试（SiblingNavigator 交互、MessageGroup 分支切换）
- [ ] 5.4 E2E 验证 regenerate 完整流程（点击重新生成 → 创建 sibling → 切换查看 → 保留旧回复）