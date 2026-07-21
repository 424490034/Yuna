## 1. 玻璃拟态组件共享化

- [x] 1.1 确认 `ToolsManager` 的 `GlassCard`、`FloatingCard`、`AnimatedList` 是否可直接被其他页面导入；若路径耦合过重，则抽取到 `features/ai/components` 或 `components/ai/shared`。
- [x] 1.2 更新 `ToolsManager` 内引用，确保抽取后页面正常。
- [x] 1.3 验证 `GlassCard` 已使用 `React.forwardRef`，避免 framer-motion `motion(GlassCard)` 出现 `addEventListener` 报错。

## 2. AgentManager 紧凑化与风格统一

- [x] 2.1 收紧 `AgentManager` Header 内边距，标题与刷新/新建按钮同排。
- [x] 2.2 将智能体卡片替换为玻璃拟态 `GlassCard`/`FloatingCard`。
- [x] 2.3 列表/网格使用 `AnimatedList` 统一入场动画。
- [x] 2.4 运行页面验证无报错，列表区域明显增大。

## 3. McpManager 紧凑化与风格统一

- [x] 3.1 将 `ShareAlertContainer` 从整行卡片收敛为 Header 右侧图标按钮 + Tooltip（或一行可关闭提示）。
- [x] 3.2 收紧 `McpManager` Header 与搜索过滤区，减少顶部占用。
- [x] 3.3 将 MCP 服务器卡片替换为玻璃拟态 `GlassCard`/`FloatingCard`。
- [x] 3.4 运行页面验证无报错。

## 4. SkillManager 紧凑化与风格统一

- [x] 4.1 将 `InheritCard` 从整行卡片收敛为 Header 右侧 `Switch` + Tooltip。
- [x] 4.2 收紧 `SkillManager` Header 与 TabBar，减少顶部占用。
- [x] 4.3 将技能卡片替换为玻璃拟态 `GlassCard`/`FloatingCard`。
- [x] 4.4 运行页面验证无报错。

## 5. antd 主题隔离修复

- [x] 5.1 审查 `XProviderWrapper`，确认 `components/ai/shared` 内使用局部 `ConfigProvider` 包裹 shared 组件树。
- [x] 5.2 修改 `OpenClawThemeProvider` 的 `TokenSync`，不再写入 `document.documentElement`/`document.body`；改为写入 OpenClaw 自身容器。
- [x] 5.3 创建 `AiSharedThemeProvider`，为 `components/ai/shared` 单独维护局部主题状态，替代全局 `UserThemeProvider`。
- [x] 5.4 迁移 `XProviderWrapper` / `ConversationToolbar` / `UnifiedAiChatPanel` / `Inputbar` / `SafeMarkdown` 使用 `useAiSharedThemeContext`。
- [x] 5.5 验证切换 `OperatingFloor` 主题后，AgentManager / McpManager / SkillManager 的 antd 组件颜色不受影响。
- [x] 5.6 验证 OpenClaw 页面自身主题切换仍正常。

## 6. ToolsManager 取消与 Skills/MCP 独立成页

- [x] 6.1 从 `AiSettingTabOptions` 移除 `ToolsManager`，新增 `SkillManager` / `McpManager` 菜单项。
- [x] 6.2 更新 `AiTabPages` 与 `SidebarMenu` IconMap，映射 Skills / MCP 独立页面。
- [x] 6.3 将 `mcp:protocol-install` 监听与协议安装逻辑从 `ToolsManager` 迁移到 `McpManager`。
- [x] 6.4 删除 `ToolsManager` 页面目录及测试文件。

## 7. 质量验证

- [x] 7.1 对修改到的文件运行 `pnpm run typecheck`，修复类型错误。
- [x] 7.2 对修改到的文件运行 ESLint，修复 lint 错误。
- [x] 7.3 手动验证 Agent / Mcp / Skill 管理页加载正常、交互正常。
- [x] 7.4 检查 `GlassCard` + framer-motion 组合无 `addEventListener` 报错。
- [x] 7.5 验证切换 `OperatingFloor` 主题后，AgentManager / McpManager / SkillManager 颜色不受影响。
- [x] 7.6 验证 OpenClaw 主题切换仍正常。
