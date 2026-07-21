## Context

yuan-platform 的 AI 模块包含多个管理页面：`AgentManager`、`McpManager`、`SkillManager`、`ToolsManager` 等。其中 `ToolsManager` 已完成玻璃拟态 + 浮动卡片的视觉改造（`GlassCard`、`FloatingCard`、`AnimatedList`），但 `AgentManager`、`McpManager`、`SkillManager` 仍使用传统 antd `Card` 布局，顶部存在大面积说明/配置卡片，挤压了列表内容区域。

同时，`OperatingFloor` 通过 `UnifiedAiChatPanel` 内部的 `XProviderWrapper` 引入了 antd 主题切换能力，但 `OpenClawThemeProvider` 的 `TokenSync` 将 antd token 同步到 `document.documentElement`/`document.body`，导致主题变量全局泄漏，影响其他页面。

## Goals / Non-Goals

**Goals:**
- 在现有 antd + styled-components 技术栈内，复用 `ToolsManager` 的玻璃拟态组件，统一三个管理页视觉风格。
- 将 `McpManager` 的共享提示、`SkillManager` 的继承开关从整行卡片收敛到 Header 右侧，释放列表区域。
- 将 antd 主题切换的影响范围收敛到 `components/ai/shared` 组件树，修复全局 CSS 变量泄漏。
- 保持业务逻辑、数据接口、路由结构不变。

**Non-Goals:**
- 不迁移到 cherry-studio 的 Tailwind + Shadcn 技术栈。
- 不做完整的左右分栏重构（ cherry-studio 风格），只借鉴其"紧凑头部 + 配置收敛"的理念。
- 不改动 `OpenClaw` 页面内部的主题消费方式，只修复其向全局 root 写入变量的行为。

## Decisions

### Decision 1: 玻璃拟态组件复用而非重建
- **选择**：将 `ToolsManager` 的 `GlassCard`、`FloatingCard`、`AnimatedList` 抽取/复用到 `features/ai/components`（或确认可直接从 `pages/ToolsManager/components` 导入）。
- **理由**：已有经过验证的组件（含 `forwardRef` 修复），避免重复实现；保持视觉 token 一致。
- **替代方案**：在三个页面各自重写玻璃卡片。排除原因：重复代码、风格易漂移。

### Decision 2: 配置提示收敛到 Header 右侧
- **选择**：
  - `McpManager`：`ShareAlertContainer` 改为 Header 右侧的图标按钮，点击后弹出简要说明/操作确认。
  - `SkillManager`：`InheritCard` 改为 Header 右侧的 `Switch` + Tooltip 说明。
- **理由**：将全局配置/提示从内容区移除，列表区域最大化；保留用户可发现和操作的能力。
- **替代方案**：直接删除提示/配置。排除原因：可能降低功能可发现性。

### Decision 3: 主题隔离通过修复 `TokenSync` 实现
- **选择**：
  - 修改 `OpenClawThemeProvider` 的 `TokenSync`，不再写入 `document.documentElement` 和 `document.body`。
  - 改为向 OpenClaw 自身容器（如 `#openclawApp` 或 Provider 包裹的 div）写入 CSS 变量。
  - 保持 `XProviderWrapper` 作为 `components/ai/shared` 内部局部 `ConfigProvider` 不变。
- **理由**：从根本上消除全局污染；`components/ai/shared` 的主题切换继续只影响其内部组件。
- **替代方案**：在 AI 管理页重新覆盖 antd token。排除原因：治标不治本，维护成本高。

### Decision 4: 不新增依赖
- **选择**：复用现有 `styled-components`、`framer-motion`（若已使用）、`antd`。
- **理由**：降低回归风险，符合项目最小改动原则。

## Risks / Trade-offs

- **[Risk] `GlassCard`/`FloatingCard` 抽取后，ToolsManager 原有引用需要更新** → 抽取时保留原路径 re-export，或一次性更新引用；改后运行 ToolsManager 页面验证。
- **[Risk] Header 右侧空间不足，Switch + 图标按钮拥挤** → 在小屏幕下将操作项折叠为更多菜单（Dropdown）；优先保证桌面端效果。
- **[Risk] 修改 `TokenSync` 后 OpenClaw 内部组件颜色异常** → 验证 OpenClaw 页面在主题切换后仍正常；必要时在 OpenClaw 容器内补充 CSS 变量兜底。
- **[Risk] 玻璃拟态背景在暗色/亮色主题下对比度不足** → 统一使用 `rgba` +  backdrop-filter，并确保文字颜色继承 antd token。

## Migration Plan

1. 本次变更纯前端 UI 调整，无后端/数据迁移。
2. 回归验证：
   - AgentManager / McpManager / SkillManager / ToolsManager 页面正常加载。
   - `GlassCard` 与 framer-motion `motion(...)` 组合不触发 `addEventListener` 报错。
   - 切换 `OperatingFloor` 主题后，AgentManager / McpManager / SkillManager 的 antd 组件颜色保持不变。
3. 无需回滚策略，改动可安全撤销。

## Open Questions

- `ShareAlertContainer` 当前是否承载必须常驻的告警信息，还是可接受折叠/Tooltip 形式？（已与用户确认：收敛到 Header 右侧。）
- `InheritCard` 的 Switch 状态变更是否需要即时生效并刷新列表？（按现有逻辑保持不变，仅改 UI 入口。）
