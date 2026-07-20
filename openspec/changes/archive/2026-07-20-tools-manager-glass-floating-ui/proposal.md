## Why

当前 `ToolsManager` / `McpManager` / `SkillManager` 三个页面以扁平卡片 + 浅灰边框为主，视觉层次较弱，操作反馈偏生硬。为提升 AI 工具管理区的品质感与可感知性，计划引入「玻璃拟态 + 浮动卡片」的视觉语言：在保留现有功能与交互的前提下，通过毛玻璃背景、多层阴影、悬浮动效和入场动画，让卡片具备空间层次感，同时保持与项目现有设计令牌（Color / FontSize / FontWeight）和 antd 组件体系的兼容。

## What Changes

- 为 `ToolsManager`、`McpManager`、`SkillManager` 三个页面统一应用玻璃拟态容器与浮动卡片样式。
- 新增/复用可共享的 `GlassCard`、`FloatingCard`、`GlowBadge` 等视觉组件（优先放在 `src/renderer/src/features/ai/pages/ToolsManager/components` 或上层共享目录）。
- 为卡片列表增加入场动画（stagger fade-in + translateY）和 hover 悬浮动效（lift + shadow 加深）。
- 对 `McpServerCard`、`SkillCard`、`InstalledSkillCard` 以及页面级容器进行样式改造，不改动业务逻辑与数据流。
- 保持 antd `Button`、`Switch`、`Badge`、`Tag`、`Tabs` 等控件可用，仅做局部样式覆盖以融入新风格。
- 增加 `prefers-reduced-motion` 媒体查询，尊重用户减少动画的系统偏好。

## Capabilities

### New Capabilities

- `ai-tools-manager-ui`: AI 工具管理页面（ToolsManager / McpManager / SkillManager）的玻璃拟态 + 浮动卡片视觉与动效体系。

### Modified Capabilities

- 无。本次变更仅涉及样式与动效，不改变现有功能的需求契约。

## Impact

- **受影响文件**：
  - `src/renderer/src/features/ai/pages/ToolsManager/index.tsx`
  - `src/renderer/src/features/ai/pages/McpManager/index.tsx`
  - `src/renderer/src/features/ai/pages/McpManager/components/McpServerCard.tsx`
  - `src/renderer/src/features/ai/pages/SkillManager/index.tsx`
  - `src/renderer/src/features/ai/pages/SkillManager/components/SkillCard.tsx`
  - `src/renderer/src/features/ai/pages/SkillManager/components/InstalledSkillCard.tsx`
  - `src/renderer/src/features/ai/pages/SkillManager/components/SkillMarketView.tsx`
  - `src/renderer/src/features/ai/pages/SkillManager/components/SkillInstalledView.tsx`
  - 可能新增的共享视觉组件文件。
- **依赖**：项目已包含 `styled-components`、`framer-motion`（v10）和现有设计令牌，无需新增运行时依赖。
- **兼容性**：不改 IPC / API / 数据模型；所有交互按钮、表单、弹窗保持原行为。