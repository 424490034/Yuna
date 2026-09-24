# UI Design — ide-editor-groups-split

> 设计原则：**沿用 yuna IDE 现有主题设计**，不引入新的配色、字体或组件风格。
> 一切视觉令牌取自 `src/renderer/packages/ide/src/features/yuna/styles/tokens.css`
> 的 `--void-*` 变量与既有编辑器 chrome 类名；编辑器分组/标签仅在既有语言内扩展。
> Windows 下 `DESIGN.md` 与 `design.md` 同名冲突，故 UI 设计置于本文件。

## 1. 设计模式

- 模式：**沿用现有设计语言（inherit existing theme）**，不启用生成式设计系统。
- 依据：本次为编辑器**结构性布局/交互**改造，视觉语言已由现有 IDE chrome 定义（暗/亮双主题 `theme-dark.css` / `theme-light.css`）。
- 约束：禁止硬编码色值、禁止内联样式；颜色/字体/字重分别走 `Color.ts` / `FontSize.ts` / `FontWeight.ts` 或既有 CSS 变量。

## 2. 编辑器网格视觉

| 元素 | 视觉规范 |
|---|---|
| 组容器 | 复用现有编辑器区底色；组之间以 1px 分隔（`--void-border-soft`） |
| 活动组 | 激活组边框/亮度强调（沿用现有 active 语义色），非活动组降一档透明度 |
| 分隔条（splitter） | 默认透明；hover/拖拽时显示 `--void-bg-2` 高亮；宽度 1–4px，命中区加宽便于拖拽 |
| 最大化组 | 其余组隐藏，恢复时按序列化尺寸还原 |
| 空组水印 | 组内无编辑器时居中显示轻量水印（复用现有空态文案样式 `ref-editor-sidebar-empty` 一族的令牌） |

## 3. 标签条视觉（在现有标签视觉上扩展）

| 元素 | 视觉规范 |
|---|---|
| 普通标签 | 沿用现 `EditorTabBar` 视觉（图标 + 文件名 + git 状态色类） |
| 活动标签 | 沿用现有 active 高亮；下边框/底色强调 |
| dirty 指示 | 沿用现 `ref-tab-dot` 点；`highlightModifiedTabs` 开启时标签文字/边框着色 |
| 预览态（sticky） | 标签文字斜体（VS Code 语义）；打开新编辑器时被替换 |
| 固定标签（pin） | 标签前置 pin 图标；`pinnedTabSizing` 控制宽度（normal/compact/shrink） |
| 关闭按钮 | 沿用现 SVG `×`；`tabActionLocation(left/right)` 控制位置；hover 才显隐由 `tabActionCloseVisibility` 决定 |
| 溢出 | 标签条横向滚动 + 溢出时右侧下拉入口 |
| 拖拽 | 拖动标签半透明；目标组内显示插入位置指示线；跨组边缘拆分时显示分区命中高亮层 |

## 4. 拖拽命中分区（Drop Overlay）

- 右/下优先（随 `openSideBySideDirection`）：主方向边缘阈值 33%，正交方向阈值可调（编辑器 10% 级）。
- 命中分区用现有强调色半透明覆盖层表示将要拆分的区域；中部命中表示并入目标组。
- 修饰键复制/移动沿用 VS Code 映射，视觉上用光标/提示区分（复制时覆盖层带「复制」提示可选）。

## 5. 动效

- 拆分/合并/组尺寸变化：短过渡（≤150ms，`ease-out`），遵循现有 `motion.css` 约定。
- 尊重 `prefers-reduced-motion`：关闭非必要过渡。
- 不在渲染路径做耗时计算；尺寸变化走受控 props，避免布局抖动。

## 6. 反模式

- ❌ 新引入独立配色/字体，破坏主题一致性。
- ❌ 硬编码颜色/尺寸；跳过 `--void-*` 令牌。
- ❌ 内联 `style`；列表渲染省略 `key`。
- ❌ 组/标签状态用颜色作为唯一区分（需配合图标/边框/文本）。

## 7. 与后续实现的关系

- 本文件为 UI 视觉基线；技术实现（组件架构、状态、数据流）见 `design.md` 与 build 阶段的 Design Doc。
- Build 阶段不得偏离本文件的视觉决策；如需调整，先回到 design 阶段更新本文件。
