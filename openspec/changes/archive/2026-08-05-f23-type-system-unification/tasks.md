## 1. 核心类型定义

- [x] 1.1 在 `src/renderer/src/components/ai/shared/types/parts.ts` 中定义 `YuanDataPartTypes`（type alias，注册 8 个自定义 part 数据形状）
- [x] 1.2 在 `parts.ts` 中定义 `YuanMessagePart = UIMessagePart<YuanDataPartTypes, YuanTools> & { id?; timestamp? }`（交叉类型保留 id/timestamp）+ 兼容守卫函数（isErrorPart/isToolCallPart/getPartTimestamp 等）
- [x] 1.3 在 `types/message.ts` 中将 `YuanUIMessage` 重构为 `UIMessage<YuanUIMessageMetadata, YuanDataPartTypes, UITools> & { parts: YuanMessagePart[]; content; createdAt; updatedAt }`，保留扩展字段
- [x] 1.4 在 `types/transport.ts` 中升级 `ChatTransport` 为 `YuanUIMessage`/`YuanUIMessageChunk` 泛型体系
- [x] 1.5 验证：`pnpm typecheck` 核心类型无错误

## 2. 消除类型断言

- [x] 2.1 在 `hooks/useExecutionOverlay.ts` 中删除全部 `as unknown as`，改用 `readUIMessageStream<YuanUIMessage>` 泛型收敛 + 兼容守卫
- [x] 2.2 在 `transport/SSEChatTransport.ts` 中删除 `TODO(F23)` 注释，泛型升级 `ChatTransport<YuanUIMessage>`
- [x] 2.3 在 `transport/streamDispatchCoordinator.ts` 中删除 `TODO(F23)` 注释，泛型升级
- [x] 2.4 验证：`rg "as unknown as"` 在 3 个目标文件为零结果

## 3. 消费者适配

- [x] 3.1 适配 `types/compat.ts`：`persistentMessageToYuanUIMessage` 归一化旧持久化 part 形状（type 加 data- 前缀、载荷迁 data）
- [x] 3.2 迁移 `Messages/` 下 30+ 消费文件（46 处 type 判别 → 兼容守卫、37 处 id、10 处 timestamp、metadata 可选链）
- [x] 3.3 适配 `V2ChatContent/index.tsx`、hooks 目录、三个 transport 的 `YuanUIMessage` 使用
- [x] 3.4 更新 `types/index.ts` barrel 导出（移除 BasePart、新增守卫/访问器）

## 4. 集成验证

- [x] 4.1 运行 `pnpm run typecheck` 确认零类型错误（0 errors）
- [x] 4.2 运行 `pnpm exec jest src/main/utils/aiRuntime/core/tools/__tests__/` 确认 75/75 测试通过
- [x] 4.3 运行 `pnpm exec eslint` 检查 65 个修改文件 0 lint 错误
- [x] 4.4 确认 `as unknown as` 在 `useExecutionOverlay.ts`、`SSEChatTransport.ts`、`streamDispatchCoordinator.ts` 中为零
- [x] 4.5 确认 `TODO(F23)` 注释已全部删除
- [x] 4.6 renderer ai/shared 测试 910 通过（12 个失败经 git stash 验证为 base 预存失败）
- [x] 4.7 防孤儿检查：30 个消费者引用新类型、97 处兼容守卫使用、`openspec validate` 通过
