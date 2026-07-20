## Why

当前 AI 模块的 AgentManager、McpManager、SkillManager 页面存在两个体验问题：

1. **页面空间被非核心内容挤压**：McpManager 顶部的 `ShareAlertContainer`、SkillManager 顶部的 `InheritCard` 以整行玻璃卡片形式占据显著高度，导致真正需要展示的列表/卡片网格被大范围压缩。
2. **暗色主题切换影响范围超出预期**：`OperatingFloor` 引入 antd 主题切换后，其他页面组件颜色也发生变动。根因是 `OpenClawThemeProvider` 的 `TokenSync` 将 CSS 变量同步到 `document.documentElement`/`document.body`，造成全局污染；需要把主题影响范围收敛到 `components/ai/shared` 局部。

本次变更在现有 antd + styled-components 技术栈内，借鉴 cherry-studio 的紧凑布局理念，统一三个管理页的 Glassmorphism Floating 风格，并修复主题泄漏。

## What Changes

- **布局收敛（方案 B 部分）**：
  - AgentManager：收紧 Header 内边距，标题区与操作区同排，减少顶部占用。
  - McpManager：将 `ShareAlertContainer` 从整行卡片收敛为 Header 右侧的图标按钮 + Tooltip，或列表顶部一行提示 + 关闭按钮。
  - SkillManager：将 `InheritCard` 从整行卡片收敛为 Header 右侧的 Switch + 说明 Tooltip。
- **风格统一（方案 A）**：
  - 复用 ToolsManager 已有的 `GlassCard`、`FloatingCard`、`AnimatedList` 到 AgentManager、McpManager、SkillManager。
  - 统一三个管理页的卡片圆角、阴影、悬停浮起、背景模糊、边框颜色等玻璃拟态 token。
- **主题隔离（方案 D）**：
  - 在 `components/ai/shared` 内维护独立的局部 `ConfigProvider`，仅包裹 shared 组件树。
  - 修复 `OpenClawThemeProvider` 的 `TokenSync`，不再向 `document.documentElement`/`document.body` 写入全局 CSS 变量；改为写入 OpenClaw 自身容器。
  - 确保 AI 管理页（Agent/Mcp/Skill）的 antd 组件不受 shared 主题切换影响。

## Capabilities

### New Capabilities

- `ai-manager-glass-layout`: AI 管理页统一玻璃拟态 + 浮动卡片布局风格。
- `ai-shared-theme-isolation`: `components/ai/shared` 局部 antd 主题隔离，避免影响其他页面。

### Modified Capabilities

- `ai-tools-manager-ui`: 已有 ToolsManager 玻璃拟态组件需要验证可复用性，必要时抽取到 `components/ai/shared` 或 `features/ai/components` 供多个管理页共享。

## Impact

- 受影响的页面：`AgentManager`、`McpManager`、`SkillManager`、`OperatingFloor`、`OpenClaw` 相关主题组件。
- 受影响的文件：
  - `src/renderer/src/features/ai/pages/AgentManager/index.tsx`
  - `src/renderer/src/features/ai/pages/McpManager/index.tsx`
  - `src/renderer/src/features/ai/pages/SkillManager/index.tsx`
  - `src/renderer/src/features/ai/pages/ToolsManager/components/GlassCard.tsx`
  - `src/renderer/src/features/ai/pages/ToolsManager/components/FloatingCard.tsx`
  - `src/renderer/src/features/ai/pages/ToolsManager/components/AnimatedList.tsx`
  - `src/renderer/src/components/ai/shared/providers/XProviderWrapper.tsx`
  - `src/renderer/src/features/openclaw/providers/OpenClawThemeProvider.tsx`
- 无新依赖，不改动业务逻辑和数据接口。
