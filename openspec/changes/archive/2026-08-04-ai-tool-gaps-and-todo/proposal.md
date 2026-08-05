## Why

图像生成功能当前存在两个关键缺口：后端 PaintingTool 虽已定义但未注册到 ToolRegistry，导致图像生成工具在 AI Runtime 中不可用；前端 generateImageTool toggle 完全硬编码为禁用状态，用户无法在界面上启用图像生成。此外，`ai/shared` 目录下积累了大量 TODO 标记，许多功能模块停留在占位状态，需要系统性地扫描并实现，确保图像生成及相关功能的完整可用性。

## What Changes

### 修复两个功能缺口

1. **后端缺口 — PaintingTool 注册**：在 `src/main/utils/aiRuntime/core/tools/builtins/index.ts` 的 `registerBuiltinTools()` 中添加 `reg.register(createGenerateImageToolEntry())`，使 PaintingTool 进入 ToolRegistry 可发现列表
2. **前端缺口 — generateImageTool toggle 实现**：重构 `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/definitions/generateImageTool.tsx`，将硬编码的 `enabled = false` / `isDisabled = true` / `action: () => {}` 替换为真实的 toggle 逻辑，连接 `useAssistant` 上下文和 `usePreference` 配置

### 扫描并实现 `ai/shared` 全部 TODO

- 对 `src/renderer/src/components/ai/shared` 进行全目录递归扫描，收集所有 `// TODO`、`// FIXME`、`// HACK` 注释
- 按功能模块分类整理 TODO 清单
- 制定分阶段实现计划，每个 TODO 必须实现完整功能逻辑（禁止简化/占位）
- 涉及 image generation 相关 TODO 优先处理

### 接入业务流程后完整性验证

- 验证新功能与现有 Composer/Assistant 业务流程的正确集成
- 验证 generateImageTool 在 Inputbar 工具栏中的状态联动
- 验证图片生成请求从前端到后端的完整链路
- 验证 eslint / typecheck / build 通过

## Capabilities

### New Capabilities

- `painting-tool-registration`: 后端 PaintingTool 注册到 ToolRegistry，使图像生成工具在 AI Runtime 中可被发现和调用
- `generate-image-toggle`: 前端图像生成 toggle 的真实逻辑实现，包含配置读取、状态管理、用户交互反馈
- `ai-shared-todo-implementation`: 系统性扫描并实现 `ai/shared` 目录下所有 TODO 标记的功能模块

### Modified Capabilities

- 无（本次不涉及已有 spec 的行为变更）

## Impact

### 受影响文件

**后端注册：**
- `src/main/utils/aiRuntime/core/tools/builtins/index.ts` — 添加 PaintingTool 注册

**前端 toggle：**
- `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/tools/definitions/generateImageTool.tsx` — 实现真实 toggle 逻辑
- `src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/useAssistant.ts` — 补充 `enableGenerateImage` 类型字段和 `updateAssistantSettings` 实现

**TODO 扫描实现：**
- `src/renderer/src/components/ai/shared/` 下多个文件 — 根据 TODO 扫描结果确定

### 风险

- 前端 `useAssistant` 适配器当前 `updateAssistantSettings` 为空函数，需要确认后端对应的配置更新接口
- `ai/shared` TODO 数量未知，可能需要分多个 wave 实现