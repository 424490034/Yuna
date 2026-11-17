# 域 D：面包屑

> 目标：面包屑（breadcrumbs）对齐 VS Code 1.138.0：层级构成、交互、picker、跟随滚动 reveal。
> VS Code 基准：`src/vs/workbench/browser/parts/editor/breadcrumbs.ts`、`breadcrumbsModel.ts`、`breadcrumbsControl.ts`、`browser/breadcrumbs.ts`（outline service）。

## D0. 搬运映射表（官方 → yuna）

| # | 官方源（vscode-main，1.138.0） | 官方职责 | yuna 落点 | 策略 |
|---|---|---|---|---|
| 1 | `breadcrumbsModel.ts:93-168` getElements 路径段构造（ROOT_FOLDER/逐级/文件） | 层级构成 | 既有实现核对 + 图标段补齐 | 移植 |
| 2 | `breadcrumbsControl.ts:424` update（光标→outline 定位→符号链） | reveal 跟随 | `utils/breadcrumbReveal.ts`（光标位置→符号链投影，symbolPath on/last 语义） | 移植 |
| 3 | `breadcrumbsControl.ts:675-708` picker 锚定算法 + BreadcrumbsFilePicker 树下钻 | picker | `EditorBreadcrumbPicker.tsx` 升级（树下钻/fuzzy/图标） | 参考重写 |
| 4 | symbol kind 图标映射（`breadcrumbsControl.ts` getSymbolIcon 系列，SymbolKind 10 类） | 符号图标 | `utils/breadcrumbSymbols.ts` | 移植 |
| 5 | `breadcrumbsControl.ts:729-744` revealAside（Alt+点击侧边组） | 侧边打开 | Alt 点击 handler → split 右打开 | 移植 |
| 6 | `breadcrumbs.ts:120-340` 配置 schema（filePath/symbolPath/icons/showXXX） | 配置项 | EditorDisplaySection（本期做 filePath/symbolPath/icons 三项） | 参考重写 |

## D1. 现状对照

| VS Code 能力 | yuna 现状 | 差距 |
|---|---|---|
| 路径段（folder→逐级→文件） | ✅ | 已对齐 |
| 符号链（光标所在符号祖先链） | ✅（LSP documentSymbol） | 已对齐 |
| 文件图标段（第一项 icon） | ❌ | 本域补 |
| 点击文件/文件夹 → 下拉树 picker | ✅（兄弟条目浮层） | 补图标与过滤 |
| 点击符号 → outline picker | ✅ | 补图标 |
| **reveal 跟随滚动**（光标移动时面包屑自动高亮对应层级） | ⚠️ 仅静态符号链 | 本域补 |
| Alt+点击侧边组打开 | ❌ | 本域补 |
| 浮层键盘导航 ↑↓/Enter | ✅ | 保留 |
| fuzzy 过滤 | ❌ | 本域补 |
| 右键菜单（复制路径等） | ❌ | 本域补 |
| 高度 22px 常驻条 | ⚠️ 工具行融合布局 | 视觉对齐 |

## D2. 交付项

### D2.1 层级构成对齐（锚点 `breadcrumbsModel.ts:93-121`）

- 第一项：文件图标（FileTypeIcon 复用）。
- 配置项对齐：`breadcrumbs.filePath`（on/off/last）、`breadcrumbs.symbolPath`（on/off/last）、`breadcrumbs.icons`（布尔）→ 进 EditorDisplaySection 设置。

### D2.2 reveal 跟随滚动（锚点 `breadcrumbsControl.ts:424` update 逻辑）

- 光标位置变化（`onDidChangeCursorPosition`）→ outline 树定位当前符号 → 面包屑符号链**从根部到当前符号逐级保持**（`symbolPath='on'`），`='last'` 仅显示最深符号。
- 符号链数据源沿用既有 LSP documentSymbol 桥；A 域桥完成后可增强为官方 outline provider 数据（增强项，不阻塞）。

### D2.3 picker 升级

- 文件夹 picker：下拉树（当前目录兄弟 + 逐级下钻），条目带文件/文件夹图标 + fuzzy 过滤输入框（对齐 VS Code `BreadcrumbsFilePicker`）。
- 符号 picker：全量符号树 + kind 图标（class/function/variable 等 10 类映射）+ fuzzy 过滤。
- Alt+点击元素 → 在侧边组（split 右）打开该文件/符号（`Payload_RevealAside`）。

### D2.4 交互补齐

- 面包屑元素右键菜单：Copy Path（文件元素）/ Copy Symbol Path（符号元素，`symbolPathSeparator='.'` 拼接）。
- Ctrl+Shift+. 聚焦面包屑进入键盘导航（左右移动、↓ 进 picker）。
- 常驻条高度 22px、字号 12px 对齐官方（`--void-*` 令牌，新增 `--void-breadcrumb-*` 组）。

## D3. 文件清单

| 文件 | 动作 |
|---|---|
| `components/editor/EditorFileBreadcrumb.tsx` | 修改：图标段/reveal/右键 |
| `components/editor/EditorBreadcrumbPicker.tsx` | 修改：树 picker/fuzzy/图标 |
| `utils/breadcrumbReveal.ts` | 新增：光标→符号链投影纯函数（TDD） |
| `utils/breadcrumbSymbols.ts` | 新增：symbol kind→icon 映射（TDD） |
| `components/editor/EditorDisplaySection.tsx` | 修改：filePath/symbolPath/icons 设置项 |

## D4. 验收清单（全部要求附行为对照记录，见 00 §4.2）

- [ ] **行为对照**：官方 VS Code 打开同结构项目执行光标移动/picker 下钻/Alt 点击/键盘导航，与 yuna 逐条比对一致。
- [ ] 面包屑首项为文件图标；文件路径段与符号链配置项生效（on/off/last）。
- [ ] 光标在嵌套符号内移动时，符号链逐级展开且当前符号高亮。
- [ ] 文件夹 picker 可下钻树、fuzzy 过滤、条目带图标；符号 picker 带 kind 图标。
- [ ] Alt+点击在侧边组打开；右键复制路径；Ctrl+Shift+. 键盘导航可用。
- [ ] 面包屑开关关闭时编辑区高度回归；明暗双主题核对；typecheck/lint/jest 全绿；行为对照记录归档到 `feat-ide-ext-editor-display-parity-behavior-report.md`（与域 E 合并归档）。
