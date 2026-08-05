# PaintingTool Registration

## 概述

将 `PaintingTool.ts` 中定义的 `createGenerateImageToolEntry()` 注册到 `ToolRegistry`，使图像生成工具在 AI Runtime 中可被发现和调用。同时升级 `applies` 门控为 per-assistant 模式，参考 Cherry Studio 实现。

## 需求

### 功能需求

1. **PaintingTool 注册到 ToolRegistry**：在 `registerBuiltinTools()` 中添加 `reg.register(createGenerateImageToolEntry())`
2. **ToolApplyScope 类型扩展**：添加 `assistant` 字段以支持 per-assistant 门控
3. **门控升级为 per-assistant 模式**：`applies` 回调从检查 `scope.enableGenerateImage`（扁平字段）改为 `scope.assistant?.settings?.enableGenerateImage`（嵌套字段），与 Cherry Studio 一致

### 非功能需求

- 保留 `scope.enableGenerateImage` 字段的向后兼容性（其他代码可能仍在使用）
- `assistant` 字段为可选，未设置时门控回退为 false（fail-closed）

## 接口定义

### ToolApplyScope 类型变更

```typescript
// src/main/utils/aiRuntime/core/tools/types.ts
export interface ToolApplyScope {
  featureType: string;
  providerId?: string;
  modelId?: string;
  enabledToolIds?: ReadonlySet<string>;
  paintingModel?: string;
  enableGenerateImage?: boolean;  // 保留向后兼容
  hasFileAttachments?: boolean;
  // 新增：per-assistant 设置
  assistant?: {
    settings?: {
      enableGenerateImage?: boolean;
    };
  };
}
```

### PaintingTool.applies 变更

```typescript
// 当前
applies: (scope) => Boolean(scope.paintingModel) && Boolean(scope.enableGenerateImage),

// 升级后
applies: (scope) =>
  Boolean(scope.paintingModel) && Boolean(scope.assistant?.settings?.enableGenerateImage),
```

## 数据结构

无变更（`ToolApplyScope` 接口新增可选字段）。

## 关键流程

1. `AiRuntimeCore` 初始化 → 调用 `registerBuiltinTools(registry)` 
2. → 注册 `PaintingTool` 到 `ToolRegistry`
3. → 运行时调用 `registry.selectActive(activeScope)` 时，传入的 `scope` 包含 `assistant` 设置
4. → `PaintingTool.applies(scope)` 检查 `scope.paintingModel` 和 `scope.assistant?.settings?.enableGenerateImage`
5. → 双门控通过时 PaintingTool 出现在可用工具列表中

## 边界条件

- 如果 `scope.paintingModel` 为 falsy，工具自动隐藏
- 如果 `scope.assistant?.settings?.enableGenerateImage` 为 false 或 undefined，工具自动隐藏
- 如果 `scope.assistant` 为 undefined，工具自动隐藏（fail-closed）
- 保留 `scope.enableGenerateImage` 字段确保其他代码不受影响