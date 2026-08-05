## Why

项目中 `YuanUIMessage` 是独立 interface（非 `ai` SDK 的 `UIMessage` 子类型），导致 `useExecutionOverlay.ts`、`SSEChatTransport.ts`、`streamDispatchCoordinator.ts` 中存在 7 处 `as unknown as` 类型断言，在 `YuanUIMessage` ↔ `UIMessage` 之间桥接。Cherry Studio 已通过 `CherryUIMessage = UIMessage<CherryMetadata, CherryDataPartTypes>` 泛型扩展解决同一问题。当前 `ai` SDK v6.0.143+ 的 `UIMessage<METADATA, DATA_PARTS, TOOLS>` 泛型已支持此模式，类型重构条件成熟。

## What Changes

- **类型定义重构**：`YuanUIMessage` 从独立 interface 改为 `extends UIMessage<YuanUIMessageMetadata, YuanDataPartTypes, UITools>`，保留 `content`/`createdAt`/`updatedAt` 扩展字段（向后兼容）
- **Parts 类型对齐**：`YuanMessagePart` 改为 `UIMessagePart<YuanDataPartTypes, UITools>`，将自定义 part 类型（SubagentPart、DataAgentTaskEventPart 等）注册为 `YuanDataPartTypes` 扩展
- **传输层泛型升级**：`ChatTransport` 从 `ChatTransport<UIMessage>` 改为 `ChatTransport<YuanUIMessage>`
- **消除 as 断言**：删除 `useExecutionOverlay.ts` 中 7 处 `as unknown as`，改用类型安全直接赋值
- **文件头注释清理**：删除 `SSEChatTransport.ts`、`streamDispatchCoordinator.ts` 中的 `TODO(F23)` 注释

## Capabilities

### New Capabilities

- `yuan-ui-message-type`: 将 `YuanUIMessage` 重构为 `UIMessage<YuanMetadata, YuanDataPartTypes>` 泛型扩展，定义 `YuanDataPartTypes` 承载自定义 part 类型

### Modified Capabilities

- 无（本次为纯类型重构，不改变运行时行为，不修改已有 spec requirement）

## Impact

### 受影响文件

**核心类型（3 文件）：**
- `src/renderer/src/components/ai/shared/types/message.ts` — `YuanUIMessage` 改为 `extends UIMessage<...>`
- `src/renderer/src/components/ai/shared/types/parts.ts` — `YuanMessagePart` 改为 `UIMessagePart<YuanDataPartTypes, UITools>`，定义 `YuanDataPartTypes`
- `src/renderer/src/components/ai/shared/types/transport.ts` — `ChatTransport` 泛型升级

**消除断言（3 文件）：**
- `src/renderer/src/components/ai/shared/hooks/useExecutionOverlay.ts` — 删除 7 处 `as unknown as`
- `src/renderer/src/components/ai/shared/transport/SSEChatTransport.ts` — 删除 `TODO(F23)` 注释
- `src/renderer/src/components/ai/shared/transport/streamDispatchCoordinator.ts` — 删除 `TODO(F23)` 注释

**消费者类型调整（~40 文件）：** 仅 import 调整（`YuanUIMessage` 路径不变，类型结构不变，无需改逻辑）

### 风险

- `YuanMessagePart` 与 `UIMessagePart` 的联合类型兼容性需验证（`TextUIPart` vs `TextPart` 等字段差异）
- 消费者文件中 `message.createdAt`/`message.content` 等扩展字段在 `UIMessage` 上不存在，但 `extends` 后仍可访问（非 breaking）
- 类型重构不影响运行时行为，但需确保 `typecheck` 零错误