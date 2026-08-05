# AI Shared TODO Implementation

## 概述

系统性地实现 `src/renderer/src/components/ai/shared` 目录下扫描发现的 4 个可操作 TODO 功能占位（排除 3 个 F23 阻塞 TODO），确保功能模块完整可用。参考 Cherry Studio 的实现模式进行优化。

## 需求

### TODO 清单

| # | 文件 | 行号 | TODO 内容 | 优先级 | Cherry Studio 参考 |
|---|------|------|-----------|--------|-------------------|
| 1 | `V2ChatContent/index.tsx` | 616 | 实现助手切换逻辑 | 中 | `ChatComposer.handleAssistantChange` → `updateTopic(topicId, { assistantId: nextId })` |
| 2 | `ComposerToolRuntime.tsx` | 116 | 与后端 Provider 系统集成 | 中 | `ComposerToolRuntimeHost.useProvider(model.providerId)` → 注入 `ToolContext` |
| 3 | `generateImageTool.tsx` | 37, 39 | 实现 toggle 逻辑（已在 generate-image-toggle spec 中处理） | 高 | `useGenerateImageToolController` 模式 |
| 4-6 | `useExecutionOverlay.ts`、`streamDispatchCoordinator.ts`、`SSEChatTransport.ts` | 4 | F23 类型体系统一（阻塞，本轮不处理） | 低 | — |

### 功能需求

**TODO 1: V2ChatContent 助手切换逻辑**
- `handleDraftAssistantChange` 接收 `assistantId: string | null`
- 参考 Cherry Studio 的 `ChatComposer.handleAssistantChange` 实现：
  - 当 `assistantId` 不为 null 且不等于当前 ID 时，执行切换
  - 通过 `useTopicMutations` 或等效 adapter 更新 topic 的 `assistantId`
  - 当 `assistantId` 为 null 时跳过（保持当前助手）
- 如果存在 `onDraftAssistantChange` 回调，委托给父组件处理

**TODO 2: ComposerToolRuntime Provider 集成**
- 参考 Cherry Studio 的 `ComposerToolRuntimeHost` 实现：
  - 替换当前占位 `useProvider` 为 `useProviders` adapter hook 的真实实现
  - 通过 `useProvider(model.providerId)` 获取当前 model 的 provider
  - 将 `provider` 注入到 `ToolRenderContext` 中
  - 传递给 `getToolsForScope` 的 `condition` 回调，使工具定义可以基于 provider 做可见性判断

## 接口定义

### V2ChatContent 新增依赖

```typescript
// 参考 Cherry Studio 的 ChatComposer.handleAssistantChange
const handleDraftAssistantChange = useCallback(
  async (assistantId: string | null) => {
    if (!assistantId || assistantId === currentAssistantId) return;
    // 调用 topic mutations 更新 assistantId
    await updateTopic(topicId, { assistantId });
  },
  [currentAssistantId, topicId, updateTopic],
);
```

### ComposerToolRuntime Provider 集成

```typescript
// 参考 Cherry Studio 的 ComposerToolRuntimeHost
// 替换
const useProvider = (_providerId: string | undefined) => {
  return useMemo(() => ({ provider: undefined }), []);
};

// 为
import { useProviders } from '../adapter/useProviders';

const useProvider = (providerId: string | undefined) => {
  const { providers } = useProviders();
  return useMemo(
    () => ({ provider: providers.find(p => p.id === providerId) }),
    [providers, providerId],
  );
};
```

## 关键流程

### 助手切换流程
1. 用户选择新助手 → `onDraftAssistantChange(assistantId)` 触发
2. → `handleDraftAssistantChange` 被调用
3. → 检查 `assistantId` 有效性（不为 null、不等于当前 ID）
4. → 调用 `updateTopic(topicId, { assistantId })` 更新 topic
5. → 触发重渲染，Inputbar 和消息列表更新

### Provider 集成流程
1. `ComposerToolRuntimeHost` 挂载 → `useProvider(model?.providerId)` 调用
2. → 从 `useProviders` 获取所有 provider 列表
3. → 按 `providerId` 匹配到对应的 provider 对象
4. → provider 信息通过 `ToolRenderContext` 传递给工具运行时
5. → 工具运行时可根据 provider 的 capabilities 做判断

## 边界条件

- `assistantId` 为 null 时不做任何操作（保持当前助手）
- 切换助手时如果目标助手 ID 与当前相同，跳过更新
- Provider 列表中未找到匹配 ID 时返回 `undefined`
- F23 TODO 保持现状，添加注释说明阻塞原因和期望版本