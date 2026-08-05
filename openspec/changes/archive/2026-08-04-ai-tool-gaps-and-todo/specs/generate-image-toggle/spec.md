# Generate Image Toggle

## 概述

实现 `generateImageTool.tsx` 中 `GenerateImageToolRuntime` 组件的真实 toggle 逻辑，替代当前硬编码的禁用状态。采用 Cherry Studio 的 `useGenerateImageToolController` 模式，实现 per-assistant 的图像生成开关。

## 需求

### 功能需求

1. **Toggle 开关**：用户点击工具栏中的"生成图片"按钮，切换当前助手的 `assistant.settings.enableGenerateImage` 状态
2. **状态联动**：启用状态与 `assistant.settings.enableGenerateImage` 绑定（per-assistant）
3. **禁用态**：当未配置绘画模型时（`usePreference('imageModelId')` 为空），按钮显示为禁用状态并提示"未配置绘画模型"
4. **配置持久化**：toggle 状态变更后通过 `updateAssistantSettings` 或 `updateAssistant` 持久化到后端

### 非功能需求

- 遵循 Cherry Studio 的 `useGenerateImageToolController` 模式（Headless 组件 + `useEffect` + `launcher.registerLaunchers()`）
- 按钮状态与 `useAssistant` 和 `usePreference` 实时同步
- 切换逻辑：参考 Cherry Studio 的 `handleToggle` -> `updateAssistant({ settings: { enableGenerateImage: !enabled } })`

## 接口定义

### 依赖的 adapter 接口

```typescript
// useAssistant 返回的 AssistantContext（增强后）
interface AssistantContext {
  assistant: {
    id: string;
    name: string;
    settings: {
      enableWebSearch: boolean;
      enableGenerateImage: boolean;  // 新增 per-assistant 字段
      reasoning_effort?: string;
      knowledgeBaseIds?: readonly string[];
    };
  } | null;
  updateAssistantSettings: (settings: Record<string, unknown>) => Promise<void>;  // 实现化
  updateAssistant: (dto: Record<string, unknown>) => Promise<void>;  // 新增完整 DTO 方法
  // ... 其他字段
}

// usePreference 返回的绘画模型配置
usePreference('imageModelId') => [string | undefined, (value: string) => void]
```

## 数据结构

`assistant.settings.enableGenerateImage`：
- 类型：`boolean`
- 默认值：`false`
- 持久化：通过 `updateAssistantSettings` 或 `updateAssistant` 写入后端

## 关键流程

1. 组件挂载 → 读取 `useAssistant()` 获取 `assistant.settings.enableGenerateImage` 和 `updateAssistantSettings`
2. 读取 `usePreference('imageModelId')` 获取绘画模型配置
3. 计算 `enabled = assistant?.settings.enableGenerateImage ?? false`
4. 计算 `isDisabled = !imageModelId`
5. 计算 `disabledReason = !imageModelId ? '未配置绘画模型' : undefined`
6. 通过 `useEffect` + `launcher.registerLaunchers()` 注册启动器（`active`/`disabled`/`disabledReason`/`action`）
7. 用户点击 → `action` 回调 → `handleToggle()` → `updateAssistantSettings({ enableGenerateImage: !enabled })`

## 边界条件

- 无绘画模型时按钮禁用，显示提示文字"未配置绘画模型"
- 切换后立即更新本地状态，后端持久化失败时不影响本地交互
- 当前模型不支持图像生成时（如纯文本模型），按钮应显示禁用态（由 `usePreference('imageModelId')` 控制）
- `assistant` 为 null 时按钮不显示（`enabled = false`）