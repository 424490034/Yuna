# Brainstorming Summary: Message Branch Model

## 一、Cherry Studio 分支模型完整分析

### 核心数据流

```
用户点击 regenerate
  → useChatWriteActions.regenerateWithCapabilities()
    → 计算 parentAnchorId（锚定上一条 user 消息）
    → 通过 IPC 发送 ai.stream.open 请求
    → 后端 PersistentChatContextProvider.prepareDispatch()
      → resolvePersistentSiblingsGroupId() 分配/继承 siblingsGroupId
      → createUserMessageWithPlaceholders() 创建 user 消息 + assistant placeholder
      → placeholder 共享 siblingsGroupId
    → 渲染侧 seedReservedMessages() 乐观注入占位符
    → SSE 流写入新 assistant 消息的 content
    → 流完成后，消息列表刷新，新消息出现在 siblingsGroup 中
```

### 关键机制对比

| 机制 | Cherry Studio | yuan-platform（当前） | 差异 |
|------|--------------|----------------------|------|
| 消息格式 | `BranchMessage[]`（含 `siblingsGroup`） | 扁平 `PersistentMessage[]` | 需改造 |
| 展平逻辑 | `flattenBranchMessages`（按 modelId 分桶） | 无 | 需新增 |
| 兄弟组 ID | `resolvePersistentSiblingsGroupId`（多模型/regenerate 智能分配） | 有实现但未使用 | 需启用 |
| regenerate | 创建 sibling（`POST /messages/:id/siblings`） | 删除+重发 | 需重构 |
| 分支切换 | `POST /topics/:id/active-node`（设置叶子节点） | 无 | 需新增 |
| 活跃标记 | `isActiveBranch` 字段 | 完全缺失 | 需新增 |
| 占位符注入 | `seedReservedMessages`（乐观注入 SWR 缓存） | 有 `seedOptimisticBranch` 但无 reservedMessages 机制 | 需扩展 |
| SSE 参数 | `parentAnchorId` + `trigger: 'regenerate-message'` | 无 | 需新增 |
| UI 组件 | SiblingNavigator + MessageGroup（4 种布局） | 已有实现，但 `onNewBranch` 为空 | 需连接 |
| 用户编辑重发 | `handleForkAndResend`（创建 sibling 并 stream） | `handleResend`（直接重发） | 需重构 |

## 二、差距分析

### 2.1 后端缺失（Phase 1）

| 编号 | 缺失项 | 影响 | 工作量 |
|------|--------|------|--------|
| B1 | `isActiveBranch` 字段（类型 + 数据库列） | 无法标记分支活跃状态 | 中 |
| B2 | `POST /messages/:id/siblings` API | 无法创建 sibling 分支 | 大 |
| B3 | `POST /topics/:topicId/setActiveBranch` API | 无法切换活跃分支 | 中 |
| B4 | `BranchMessage[]` 响应格式 | 前端无法获取完整 sibling 信息 | 中 |
| B5 | `createSibling` 方法（PersistenceBackend + SqliteBackend） | 后端无 sibling 创建逻辑 | 大 |
| B6 | `setActiveBranch` 方法 | 后端无分支切换逻辑 | 中 |
| B7 | `PersistenceListener.createPlaceholder` 支持 `siblingsGroupId` | 占位符无法关联兄弟组 | 小 |
| B8 | `updateMessage` 支持更新 `siblingsGroupId` | 无法回填组 ID | 小 |
| B9 | `listMessages` 支持按 `siblingsGroupId` 过滤 | 无法按组查询 | 小 |

### 2.2 前端数据层缺失（Phase 2）

| 编号 | 缺失项 | 影响 | 工作量 |
|------|--------|------|--------|
| F1 | `flattenBranchMessages` 展平逻辑 | 无法渲染分支消息列表 | 中 |
| F2 | `seedReservedMessages` 乐观注入 | 无法在流开始前显示占位符 | 中 |
| F3 | `SSEChatTransport` 支持 `parentAnchorId` | 无法传递 regenerate 参数 | 中 |
| F4 | `useTopicMessages` 支持 `BranchMessage[]` | 无法加载分支格式消息 | 中 |
| F5 | `buildSiblingsMap` 按 modelId 分桶 | 当前分组逻辑不完整 | 小 |
| F6 | `compat.ts` 转换支持 `isActiveBranch` | 类型转换缺字段 | 小 |

### 2.3 业务逻辑缺失（Phase 4）

| 编号 | 缺失项 | 影响 | 工作量 |
|------|--------|------|--------|
| L1 | `handleRegenerate` 改为创建 sibling | 核心功能不完整 | 大 |
| L2 | `handleSetActiveBranch` 方法 | 无法切换分支 | 中 |
| L3 | `handleForkAndResend`（编辑重发创建 sibling） | 编辑重发不产生分支 | 中 |
| L4 | `SiblingNavigator.onNewBranch` 连接 regenerate | 导航器新建按钮无效 | 小 |

### 2.4 UI 组件（Phase 3）- 已有但需连接

| 组件 | 状态 | 需要做的 |
|------|------|----------|
| `SiblingNavigator` | 已有，导航逻辑完整 | 连接 `onNewBranch` → `handleRegenerate` |
| `MessageGroup` | 已有，4 种布局完整 | 连接 `onSelectMessage` → `handleSetActiveBranch` |
| `SiblingsContext` | 已有，管理 siblingsMap | 更新 `buildSiblingsMap` 逻辑 |

## 三、关键设计决策（待确认）

### D1: isActiveBranch 实现方式

**选项 A**：在 `ai_persistent_message_store` 表新增 `isActiveBranch` 列（boolean）
- 优点：查询直观，无需计算
- 缺点：需要数据库迁移，切换时需要更新多条记录

**选项 B**：在 `topic` 表存储 `activeNodeId`，通过树路径推导活跃分支
- 优点：无需每条消息标记，切换只需更新一个字段
- 缺点：查询时需要回溯树路径，复杂度高

**决策**：**选项 A**（新增 `isActiveBranch` 列，对齐 Cherry Studio）

### D2: siblingsGroupId 类型统一

**问题**：当前 DB 中 `siblingsGroupId` 为 `string`，前端类型为 `number`

**选项 A**：统一为 `number`（对齐 Cherry Studio）
- 优点：`nextSiblingsGroupId()` 返回 `number`，无需转换
- 缺点：需要数据库迁移

**选项 B**：统一为 `string`
- 优点：无需迁移
- 缺点：与 Cherry Studio 对齐增加复杂度

**决策**：**选项 B**（保持 `string`，前端转换时处理）

### D3: 消息列表 API 改造策略

**选项 A**：新增 `GET /api/ai/messages/branch` 端点，返回 `BranchMessage[]`
- 优点：向后兼容，旧端点不变
- 缺点：需要维护两个端点

**选项 B**：修改现有 `GET /api/ai/messages` 返回 `BranchMessage[]`
- 优点：简洁，前端一次切换
- 缺点：不兼容旧前端

**推荐**：**选项 B**（一次性切换，前端同步更新）

**决策**：**选项 B**（修改现有端点，前端同步更新）

### D4: UI 设计优先级

**选项 A**：先实现功能，再美化 UI（功能优先）
- 优点：快速验证分支模型
- 缺点：UI 后续可能需要大改

**选项 B**：按 Impeccable 模式同时推进 UI 设计
- 优点：一次到位，减少返工
- 缺点：初期投入较大

**推荐**：**选项 B**（用户已选 Impeccable 模式）

## 四、遗留问题决策

1. **分支切换时流式生成的处理**：对齐 Cherry Studio → 不自动中止，流式在后台继续，切换回来后显示完整内容
2. **多模型并行回复的 UI 展示**：默认 **fold 模式**，通过 SegmentedControl 切换模型
3. **旧数据兼容性**：**静默兼容**，`siblingsGroupId = 0` 或 `null` 的消息不渲染导航器，保持现有线性展示
4. **SiblingNavigator 的 onNewBranch 行为**：触发生成（调用 `handleRegenerate`），而非创建空分支

## 五、最终决策汇总

| 决策 | 选项 | 依据 |
|------|------|------|
| D1: isActiveBranch | 新增数据库列（boolean） | 对齐 Cherry Studio，查询直观 |
| D2: siblingsGroupId 类型 | 保持 string | 无需迁移，前端转换时处理 |
| D3: API 改造策略 | 修改现有端点 | 简洁，一次切换 |
| D4: UI 设计优先级 | Impeccable 模式 | 用户已选 |
| 流式切换 | 后台继续，不中止 | 对齐 Cherry Studio |
| 多模型默认布局 | fold 模式 | 对齐 Cherry Studio |
| 旧数据兼容 | 静默兼容 | 最小侵入 |