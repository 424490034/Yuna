## Context

当前 yuan-platform 的 regenerate 功能采用线性消息模型，与 Cherry Studio 的分支模型不一致。消息数据模型（`YuanUIMessage`）和数据库表（`ai_persistent_message_store`）已有 `parentId` 和 `siblingsGroupId` 字段，但前端渲染和后端 API 均未实际利用这些字段实现分支能力。

## Goals / Non-Goals

**Goals:**
- 实现 branch/sibling 消息模型，regenerate 时创建新 sibling 而非删除旧回复
- 提供 sibling 导航 UI（<i/N> 切换器）和多模型气泡组展示
- 后端新增 createSibling、setActiveBranch API
- 消息列表接口返回 BranchMessage[] 格式（含 siblingsGroup）
- SSE 传输层支持 parentAnchorId 参数和 reservedMessages 响应

**Non-Goals:**
- 不改动消息数据模型（已有 parentId/siblingsGroupId）
- 不改动数据库 schema（已有对应列）
- 不涉及多窗口分支同步（这是后续优化）
- 不涉及流程图（ReactFlow）中的分支展示

## Decisions

### D1: 后端消息列表改为 BranchMessage 格式

**决定**：`GET /api/ai/messages` 响应改为 `BranchMessage[]`，每条消息附带其 `siblingsGroup` 数组。

**理由**：前端需要完整的分支信息来渲染 sibling 导航器。一次性返回比 N+1 查询更高效。

**替代方案**：保持扁平结构，前端通过 `siblingsGroupId` 自行分组。缺点：前端需要额外请求获取完整 sibling 组。

### D2: regenerate 逻辑改为创建 sibling

**决定**：regenerate 时通过 `POST /messages/:id/siblings` 创建新 sibling 分支，不再删除旧回复。

**流程**：
1. 点击 regenerate → 找到上一条 user 消息
2. 调用 `POST /messages/:id/siblings` → 后端创建新 sibling 组（如尚未创建）并生成占位符
3. `reservedMessages` 注入 SWR 缓存（乐观渲染）
4. SSE 流写入新 assistant 消息的 content
5. 新消息通过 `siblingsGroupId` 与旧回复关联

**替代方案**：继续使用删除+重发（当前方案）。缺点：无法保留历史回复。

### D3: 前端使用 `flattenBranchMessages` 展平

**决定**：参考 Cherry Studio 的 `flattenBranchMessages` 逻辑，将 `BranchMessage[]` 展平为 `DisplayBranchMessage[]`。

**分组规则**：
- 同模型 regenerate → 同一 `SiblingNavigator` 气泡
- 不同模型回复 → 各自独立气泡（`MessageGroup` 多气泡布局）
- 用户消息 → 按 `siblingsGroupId` 分组（编辑历史）

### D4: `setActiveBranch` 切换活跃分支

**决定**：新增 `POST /topics/:topicId/setActiveBranch` API，切换时：
1. 旧分支消息标记 `isActiveBranch = false`
2. 新分支消息标记 `isActiveBranch = true`
3. 返回新分支的完整消息路径

### D5: SSE 传输层支持分支参数

**决定**：`AIStreamOpen` 请求增加 `parentAnchorId` 字段，响应增加 `reservedMessages` 字段。

**理由**：后端需要知道新消息的父节点以正确构建树结构，前端需要占位符用于乐观渲染。

## Risks / Trade-offs

- **[风险] 前端渲染复杂度增加**：消息列表需要支持 `SiblingNavigator` 和 `MessageGroup` 两种渲染模式 → 可复用 Cherry Studio 的 `MessageGroup` 组件设计，分阶段实现（先 fold 模式，再扩展其他布局）
- **[风险] AI SDK 集成差异**：yuan-platform 使用 `ChatTransport` 接口而非 `useChat`，需要自行实现 sibling 注入 → 已有 `seedOptimisticBranch` 机制，可基于此构建 `seedReservedMessages`
- **[风险] 分支切换时的消息顺序**：切换分支时需要重新排序消息列表 → 后端返回完整路径，前端按 `createdAt` 排序
- **[风险] 兼容性**：旧数据没有 `siblingsGroupId` → 后端默认 `siblingsGroupId = 0`，前端不渲染导航器

## Migration Plan

1. **Phase 1**：后端 API 就绪（createSibling、setActiveBranch、BranchMessage 格式）
2. **Phase 2**：前端数据层改造（flattenBranchMessages、seedReservedMessages、SSEChatTransport 改造）
3. **Phase 3**：UI 组件（SiblingNavigator、MessageGroup）
4. **Phase 4**：regenerate 逻辑切换（从删除+重发改为创建 sibling）

## Open Questions

- 分支切换后，未激活分支的流式生成是否需要中止？
- 多模型并行回复时，用户关闭页面后如何恢复 sibling 关系？