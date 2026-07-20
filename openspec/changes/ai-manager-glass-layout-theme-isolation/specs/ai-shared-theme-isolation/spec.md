## ai-shared-theme-isolation

### 需求

将 antd 主题切换的影响范围严格限制在 `src/renderer/src/components/ai/shared` 组件树内，避免 `OperatingFloor` 的主题切换影响 AI 管理页或其他模块。

### 验收标准

- `components/ai/shared` 内部通过局部 `ConfigProvider` 管理自己的 antd 主题（暗色/亮色）。
- `OpenClawThemeProvider` 不再向 `document.documentElement` 和 `document.body` 写入全局 CSS 变量；改为仅作用于 OpenClaw 自身容器。
- 切换 `OperatingFloor` 主题时，AgentManager、McpManager、SkillManager 页面的 antd 组件颜色保持不变。
- OpenClaw 页面自身主题切换仍然正常工作。
- 不引入新依赖。

### 范围

- `src/renderer/src/components/ai/shared/providers/XProviderWrapper.tsx`
- `src/renderer/src/features/openclaw/providers/OpenClawThemeProvider.tsx`
- `src/renderer/src/features/openclaw/index.tsx`（确认 Provider 包裹范围）
- `src/renderer/src/features/ai/pages/OperatingFloor/index.tsx`（确认主题切换入口）
