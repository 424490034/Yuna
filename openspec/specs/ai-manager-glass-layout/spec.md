## ai-manager-glass-layout

### 需求

统一 AI 模块管理页（AgentManager、McpManager、SkillManager）的视觉风格为玻璃拟态 + 浮动卡片，并减少顶部非核心元素对内容区域的挤压。

### 验收标准

- AgentManager、McpManager、SkillManager 的列表/网格卡片使用统一的玻璃拟态风格（半透明背景、背景模糊、柔和阴影、悬浮动效）。
- McpManager 顶部的 `ShareAlertContainer` 不再以整行卡片展示，改为 Header 右侧的图标按钮或一行可关闭提示。
- SkillManager 顶部的 `InheritCard` 不再以整行卡片展示，改为 Header 右侧的 Switch + Tooltip。
- AgentManager 顶部内边距和标题区更紧凑，操作按钮与标题同排。
- 三个页面风格与已完成改造的 ToolsManager 保持一致。
- 不引入新依赖，业务逻辑和数据接口不变。

### 范围

- `src/renderer/src/features/ai/pages/AgentManager/index.tsx`
- `src/renderer/src/features/ai/pages/McpManager/index.tsx`
- `src/renderer/src/features/ai/pages/SkillManager/index.tsx`
- `src/renderer/src/features/ai/pages/ToolsManager/components/GlassCard.tsx`
- `src/renderer/src/features/ai/pages/ToolsManager/components/FloatingCard.tsx`
- `src/renderer/src/features/ai/pages/ToolsManager/components/AnimatedList.tsx`
- 可能新增的共享组件目录（如 `src/renderer/src/features/ai/components`）
