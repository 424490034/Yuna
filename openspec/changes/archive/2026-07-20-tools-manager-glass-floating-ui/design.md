## Context

`ToolsManager` 是 `Skills` 与 `MCP` 两个管理页面的容器，使用 antd `Tabs` 切换；`McpManager` 展示 Server 列表卡片，支持拖拽排序；`SkillManager` 分「市场」网格卡片与「已安装」列表卡片。当前视觉以白底/灰底 + 浅灰边框为主，缺少层次与动效反馈。

项目技术栈：React 18 + TypeScript + styled-components + antd + framer-motion（v10）。已有 `Color.ts`、`FontSize.ts`、`FontWeight.ts` 设计令牌。`ToolsManager` 现有代码已使用 `backdrop-filter: blur(10px)` 与 `rgba(255,255,255,0.6)` 等玻璃态元素，说明该风格在项目中有先例。

## Goals / Non-Goals

**Goals：**

- 在三个页面建立一致的「玻璃拟态 + 浮动卡片」视觉语言。
- 通过动效提升操作反馈：卡片入场、hover 悬浮、状态切换、Tab 切换。
- 100% 保留现有业务逻辑、交互流程和数据流。
- 使用现有设计令牌，不硬编码颜色值；尊重 `prefers-reduced-motion`。

**Non-Goals：**

- 不引入拟物风（Skeuomorphism）或新拟态（Neumorphism）的大面积改造。
- 不新增运行时依赖（不使用新的动画库）。
- 不改 API / IPC / 数据模型 / 路由。
- 不做全局主题切换或暗黑模式专属适配（沿用现有 CSS 变量与 ThemeColor 体系）。

## Decisions

### 1. 视觉层：玻璃拟态卡片组件 `GlassCard`

- 采用与项目现有 `InheritCard`、`SkillCard` 一致的 `backdrop-filter: blur(12px)` + `rgba(255,255,255,0.55)` 背景。
- 边框使用 `Color.BorderColorTwo`（主题感知），hover 时切换为 `Color.Primary` 或 `Color.BorderPrimary`。
- 阴影分层：静态使用柔和漫射阴影（`0 8px 32px rgba(0,0,0,0.06)`），hover 加深并产生悬浮感（`0 16px 40px rgba(0,0,0,0.1)`）。
- 圆角统一为 `16px`（比现有 `12px` 更柔和）。

**理由**：与现有代码兼容最高，改动面可控；玻璃态在浅色/深色主题下都能通过 `Color` 令牌自然切换。

### 2. 动效层：`framer-motion` 负责入场与布局动画

- 列表/网格使用 `motion.div` + `variants` 实现 stagger 入场（opacity 0→1，translateY 12px→0）。
- 卡片 hover 使用 `whileHover={{ y: -4, boxShadow: '...' }}`，保持 60fps 硬件加速。
- Tab 内容切换使用 `AnimatePresence` + 淡入淡出，避免突兀跳变。
- 所有动画时长控制在 `0.2s ~ 0.3s`，缓动使用 `easeOut` 或 `[0.22, 1, 0.36, 1]`。

**理由**：framer-motion 已在 `package.json`，无需新增依赖；声明式 API 与 React 组件模型契合；对 reduced-motion 自动降级。

### 3. 组件改造范围

- 新增 `src/renderer/src/features/ai/pages/ToolsManager/components/GlassCard.tsx`：可复用的玻璃卡片容器。
- 新增 `src/renderer/src/features/ai/pages/ToolsManager/components/FloatingCard.tsx`：在 `GlassCard` 基础上封装 framer-motion hover/enter 动画。
- 新增 `src/renderer/src/features/ai/pages/ToolsManager/components/AnimatedList.tsx`：为卡片列表提供 stagger 入场动画。
- 修改 `SkillCard`、`InstalledSkillCard`、`McpServerCard`：替换外层容器为 `FloatingCard`，保留内部结构与 antd 控件。
- 修改三个页面根组件：标题区、Tab 栏、搜索栏、继承开关卡片应用玻璃态背景与浮动效果。

### 4. 主题与无障碍

- 所有颜色引用 `Color` 令牌；需要新增的玻璃态背景色在 `Color.ts` 中补充 `GlassBackground`、`GlassBorder` 等映射（如果当前令牌不足）。
- 动画组件外层包裹 `@media (prefers-reduced-motion: reduce)` 检测，或直接设置 `framer-motion` 的 `reducedMotion="user"`。
- 保持键盘焦点环（focus-visible）可见，不因为玻璃态背景降低对比度。

## Risks / Trade-offs

| 风险 | 缓解措施 |
|---|---|
| 大量卡片同时动画导致低端设备掉帧 | 限制同时动画卡片数量；使用 `transform` / `opacity` 启用 GPU 加速；`will-change` 仅在 hover 时短暂添加。 |
| 玻璃态在复杂背景下可读性下降 | 背景使用半透明白色 + 轻微模糊；文字仍使用 `Color.TextColor` 等高对比度颜色。 |
| antd 组件默认样式与玻璃态冲突 | 仅覆盖必要样式（如 `border`、`background`），不重置 antd 全局主题。 |
| 动效可能让用户感到拖沓 | 动画时长 ≤ 0.3s，并提供 reduced-motion 降级。 |

## Migration Plan

- 无需数据迁移或配置迁移。
- 按页面分阶段实现：SkillManager → McpManager → ToolsManager 容器，降低回归风险。
- 每完成一个页面运行 `pnpm run typecheck` 与 `pnpm run lint`，确保样式与类型无误。

## Open Questions

- 是否需要在 `Color.ts` 新增专门的玻璃态令牌，还是复用现有的 `WhiteLucency` / `MenuBackground`？
- `McpServerCard` 当前使用 antd `Card` 组件并覆盖样式；是否改用自定义 `div` 以获得更一致的玻璃态效果？