# ui-design.md — manage-remote-terminal UI 设计产出

> UI 设计产出（Taste-Skill 模式）。与 `design.md`（技术架构）并行，供 brainstorming 与 build 阶段引用。

## 模式与配方

- **UI 模式**：Taste-Skill（`ui_mode: taste-skill`）
- **风格配方**：`terminal`（`ui_style_recipe: terminal`）
- **拨杆基准**：`design_variance: 8 / motion_intensity: 3 / visual_density: 7`
- **设计约束**：直接复刻 `features/terminalIntegration` 现有 UI（剥离 AI 功能），拨杆值作为微调基准，不引入全新视觉语言

## 复刻来源

**上游**：`src/renderer/src/features/terminalIntegration/`（现有终端集成页面）

**复刻范围（非 AI 部分）**：

| 源文件 | 复刻内容 |
|---|---|
| `components/TerminalSessionView.tsx` | xterm.js 核心渲染：termOptions（fontSize 13 / Cascadia Code / cursorStyle bar / 霓虹配色），addons（fit/webgl/clipboard/image/progress/unicode11/web-links） |
| `components/TerminalPane.tsx` | Pane 容器：头部（标题 + 操作）+ 内容区；`key=${pane.id}-${sessionVersion}` 重挂载 |
| `components/TerminalTabLayout.tsx` | Tab 布局：单 Pane 渲染 |
| `components/TerminalGridLayout.tsx` | Grid 布局：react-grid-layout 网格 |
| `components/TerminalIntegrationTitleBar.tsx` | 标题栏：标签页切换/关闭、Tab↔Grid 切换、新增 Pane（剥离窗口控制与 AI 按钮） |
| `types/terminalPane.ts` | `TerminalPaneInfo` / `TerminalIntegrationLayoutMode` 数据模型 |
| `utils/terminalPane.ts` | Pane 创建 + Grid 均分算法（COLS/ROWS=12） |

**不复刻（剥离/排除）**：
- `TerminalAiDrawer`（AI 抽屉）、`useTerminalIpc`/`TerminalReadyHandle`（AI IPC 桥）、`SerializeAddon`、`AiFloatingButton`、`fetchTerminalAiStream`、AI 会话 hooks
- `TerminalIntegrationToolbar.tsx`（死代码）
- `TerminalIntegrationResizeHandles.tsx`（无边框独立窗口专用，本页面内嵌 manageRemote 不需要）

## 设计令牌

### 颜色（terminal 配方 + 复刻源）

| 令牌 | 值 | 用途 |
|---|---|---|
| 终端背景 | `#0c0c0c`（沿用上游） | 终端区域底色 |
| 终端前景 | `#ffffff`（xterm theme foreground） | 默认文字 |
| 霓虹绿 | `#A4EFA1`（xterm theme green） | 命令输出成功色 |
| 红 | `#e06c75`（xterm theme red） | 错误输出 |
| 强调色 | `Color.Primary`（项目令牌） | 标题栏/选中态 |
| 工具栏底色 | `Color.EdgeToolbarBackground`（项目令牌） | 标题栏背景 |
| 窗口底色 | `Color.EdgeChromeBackground`（项目令牌） | 页面背景 |

### 排版

| 项 | 值 |
|---|---|
| 终端字体 | `Cascadia Code`（等宽） |
| 终端字号 | 13px（xterm fontSize） |
| 标题栏 | `FontSize.ts` 令牌 + `FontWeight.ts` 令牌（build 时落地） |

### 间距与圆角

- Pane 圆角：8px（沿用上游）
- Grid 间距：沿用 `utils/terminalPane.ts` 网格算法

### 动效（terminal 配方 motion_intensity: 3，克制）

- 会话退出 → 10s 自动重启（沿用上游行为，非视觉动效）
- Pane 高亮闪帧 `terminal-grid-pane-flash 0.9s`（沿用上游）
- 作业区域打开/关闭动画（沿用 `ManageInternalAppWindow` framer-motion 模式）

## 布局模式

- **作业区域外壳**：`ManageInternalAppWindow` 全屏覆盖层（Dock 打开 → switch 分发 → 关闭动画）
- **终端内部**：Tab 布局（单 Pane 最大化）↔ Grid 布局（react-grid-layout 多 Pane）双模式
- **新增 Pane**：`createNextTerminalPane` 追加并激活；`createEvenGridLayout` 网格均分

## 工程落地约束（AGENTS.md）

- 全部 styled-components；颜色走 `Color.ts`、字号走 `FontSize.ts`、字重走 `FontWeight.ts`（缺失则添加）
- 页面代码放 `features/manageRemote/pages/RemoteTerminal/`，拆 components/hooks/types/utils
- 单文件 ≤250 行、中文注释、禁止 any、静态 import
- 通信层用 WS（socket.io-client）替代 IPC
