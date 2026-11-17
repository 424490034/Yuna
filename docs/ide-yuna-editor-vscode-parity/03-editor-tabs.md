# 域 C：Tab 交互全集

> 目标：tab 单元交互全面对齐 VS Code 1.138.0，覆盖用户肌肉记忆全集。
> VS Code 基准：`src/vs/workbench/browser/parts/editor/multiEditorTabsControl.ts`、`editorTabsControl.ts`、`singleEditorTabsControl.ts`、`noEditorTabsControl.ts`、`browser/dnd.ts`。

## C0. 搬运映射表（官方 → yuna）

> 本域以「移植 + 参考重写」为主：交互状态机/节流/阈值移植官方参数，DOM/视觉 React 重写取官方原值。

| # | 官方源（vscode-main，1.138.0） | 官方职责 | yuna 落点 | 策略 |
|---|---|---|---|---|
| 1 | `multiEditorTabsControl.ts:1172-1197` 双击 pin；`editorTabsControl.ts` doubleClickTabToToggleEditorGroupSizes | 双击语义 | `EditorTabItem.tsx` onDoubleClick | 移植 |
| 2 | `multiEditorTabsControl.ts:123-220, 1662-1701` modifierKeyEmitter Alt 悬停 Close Others | Alt 悬停 | `EditorTabItem.tsx` + 修饰键监听（modifierKeyEmitter 等价 hook） | 移植 |
| 3 | `multiEditorTabsControl.ts:1839-1878` doRedrawTabDirty 圆点/×语义 | 脏点 | `EditorTabItem.tsx` 关闭钮位状态机 | 移植 |
| 4 | `multiEditorTabsControl.ts:1373-1423` getTabDragOverLocation 前半/后半 + `drop-target-left/right` 竖线 | 插入指示 | `utils/tabInsertEdge.ts`（纯函数）+ CSS 竖线 | 移植 |
| 5 | `multiEditorTabsControl.ts:504-551` 滚轮切换（150ms 节流）+ scrollToSwitchTabs | 滚轮 | `EditorTabsControl.tsx` wheel handler | 移植 |
| 6 | `multiEditorTabsControl.ts:1275-1284` DRAG_OVER_OPEN_TAB_THRESHOLD=1500 | 悬停切换 | 拖拽悬停定时器 hook | 移植 |
| 7 | `contrib/quickaccess/browser` GotoEditorQuickAccessProvider（MRU picker） | Ctrl+Tab overlay | `EditorQuickSwitcher.tsx` + `useEditorQuickSwitcher.ts` 状态机 | 移植+参考重写 |
| 8 | tab badge（markers→severity 计数，`multiEditorTabsControl.ts` redrawTabLabel badge 分支） | tab 角标 | `utils/tabMarkers.ts` + `aggregateTabMarkers` | 移植 |
| 9 | `editor.contribution.ts:394-431` EditorTitleContext / EditorTabsBarContext 菜单全项 | 菜单 | `EditorTabContextMenu.tsx` 补齐（文案 NLS 原文） | 参考重写 |
| 10 | tab sizing 悬停锁定宽度（`:320-358, 675-686`）、wrapTabs（`:2016-2155`）、showTabIndex（`:1760`） | 细节行为 | 设置项 + 对应渲染逻辑 | 移植 |

## C1. 现状对照（肌肉记忆清单）

| # | 肌肉记忆行为 | 现状 | 本域动作 |
|---|---|---|---|
| 1 | 中键关闭 | ✅ | 保留 |
| 2 | **双击 pin**（未 pin）/ 双击已 pin 切组最大化 | ❌ | 补 |
| 3 | 斜体 preview + hover "(preview)" 提示 | ⚠️ 斜体有，hover 提示无 | 补 hover |
| 4 | 脏文件 active 态**圆点替代关闭钮**（点圆点先出 ×） | ⚠️ 圆点恒在文本后 | 重构为 VS Code 语义 |
| 5 | **相邻插入竖线**拖拽指示 | ❌ | 补 |
| 6 | 四方向 overlay | ❌（归 B 域） | — |
| 7 | 拖拽悬停非激活 tab 1.5s 自动切换 | ❌ | 补 |
| 8 | **滚轮切换 tab**（Shift+滚轮默认；`scrollToSwitchTabs` 开启后直接滚轮）150ms 节流 | ❌（现状滚轮=横滚） | 补两种模式 |
| 9 | Ctrl+Tab **按住预览 overlay**（MRU 面板循环） | ⚠️ 无 overlay 逐次切换 | 补 picker overlay |
| 10 | Ctrl+1..8 / Alt+1..9 / Ctrl+PgUp/PgDn | ✅ | 保留 |
| 11 | Alt+悬停：关闭钮变 Close Others | ❌ | 补 |
| 12 | **tab 错误/警告 badge** | ❌ | 补 |
| 13 | tab 栏空白双击新建 | ❌ | 补 |
| 14 | tab sizing fit/shrink/fixed（悬停锁定宽度） | ⚠️ 三模式有，悬停锁定无 | 补 |
| 15 | wrapTabs 多行换行 | ❌ | 补 |
| 16 | showTabIndex `N: ` 前缀 | ❌ | 补（设置项） |
| 17 | showTabs multiple/single/none | ✅ | 保留 |
| 18 | 脏态顶条（highlightModifiedTabs） | ✅ | 保留 |

## C2. 交付项

### C2.1 双击与 Alt 悬停（G4 + Alt 行为）

锚点 `multiEditorTabsControl.ts:1172-1197, 123-220`：
- 双击未 pin tab → pin（置顶 + 去斜体）；双击已 pin tab → 按 `doubleClickTabToToggleEditorGroupSizes`（默认 off → 本期对齐默认 off，仅 pin 语义；组最大化开关属 B 域设置）。
- Alt 按住 + 悬停 tab：关闭钮临时替换为 `Close Others` 图标钮（modifierKeyEmitter 监听 + 悬停索引状态）；点击执行 Close Others。

### C2.2 脏点语义重构（G6）

锚点 `multiEditorTabsControl.ts:1839-1878`：
- active+dirty：关闭钮位置显示**实心圆点**；hover 该 tab 时圆点变回关闭钮（×）；点击圆点不关闭。
- inactive+dirty：关闭钮位置显示圆点（hover 变 ×）。
- 非 dirty：hover 显示 ×，非 hover 隐藏（`tabActionCloseVisibility` 默认 hover 才显）。
- 圆点/×互斥动画对齐官方（同一位置淡入淡出）。

### C2.3 拖拽插入竖线（G5）

锚点 `multiEditorTabsControl.ts:1373-1423`：
- 组内拖拽：目标 tab 前半/后半判定 → 相邻 tab 间显示竖线指示（`drop-target-left/right`）。
- 跨组拖入落点：同竖线语义（组内插入索引预览）。
- 实现落点：`EditorTabsControl.tsx` dragover 状态提升（当前 dragover tab index + half），`EditorTabItem.tsx` 按状态渲染竖线；纯函数 `computeTabInsertEdge(dragOverX, tabRect)` 放 `utils/`（TDD）。

### C2.4 滚轮与悬停切换（G7 + 悬停切换）

锚点 `multiEditorTabsControl.ts:504-551, 1275-1284`：
- Shift+滚轮：按 tab 顺序切换（150ms 节流）；`workbench.editor.scrollToSwitchTabs` 等价设置项开启后无需 Shift。
- 拖拽悬停非激活 tab ≥1500ms → 自动激活该 tab（定时器 + 拖拽移动重置）。
- 既有「滚轮=横滚」行为保留为滚动兜底（无 Shift 时）。

### C2.5 Ctrl+Tab 快速切换 overlay（G10）

锚点 VS Code quickAccess 的 editorPicker（`contrib/quickaccess/browser/commandsQuickAccess.ts` 同族的 `GotoEditorQuickAccessProvider`）：
- Ctrl+Tab 按住：弹出 MRU 编辑器面板 overlay（列表 = 当前组 mru + 跨组编辑器）；按住期间重复 Tab 向下循环、Shift+Tab 向上循环；释放 Ctrl 激活选中项。
- ESC/失焦取消。
- 实现：`components/editor/groups/EditorQuickSwitcher.tsx` + `hooks/useEditorQuickSwitcher.ts`（键序状态机 TDD：idle→holding→released）。

### C2.6 tab badge（G8）

- tab 右侧错误/警告数字角标：数据源 = 官方 marker service 同源 markers（`extDiagnosticsBridge` 通道已同源），按 tab path 聚合严重度计数。
- 视觉对齐 VS Code：error=红圆角数字、warning=黄圆角数字；无 marker 不占位。
- 纯函数 `aggregateTabMarkers(markers, path)` 放 `utils/tabMarkers.ts`（TDD，文件名与函数名词序统一）。

### C2.7 tab 栏级交互补齐

锚点 `editor.contribution.ts:394-431`：
- tab 栏空白双击 → 新建文件。
- tab 栏空白右键菜单（`EditorTabsBarContext`）：Split Up/Down/Left/Right、Tab Bar 子菜单（Multiple/Single/Hidden）、Editor Actions Position 子菜单。
- tab 右键菜单补齐既有清单外项：Reopen Editor With…（占位菜单，接入编辑器类型切换时填充）、Move/Copy into New Window（归 F 域接线，菜单项本域占位）。

### C2.8 tab 细节设置项

- `showTabIndex`（`N: ` 前缀）、`wrapTabs`、`scrollToSwitchTabs`、`doubleClickTabToToggleEditorGroupSizes`、`pinnedTabSizing`（B 域定型，本域接入设置 UI）→ 全部进 `EditorSettingsPanel.tsx` + `editorLayoutStorage` 设置持久化。

## C3. 文件清单

| 文件 | 动作 |
|---|---|
| `components/editor/groups/EditorTabItem.tsx` | 修改：双击/脏点/badge/竖线/Alt 悬停 |
| `components/editor/groups/EditorTabsControl.tsx` | 修改：滚轮/悬停切换/tab 栏空白交互 |
| `components/editor/groups/EditorTabContextMenu.tsx` | 修改：菜单补齐 |
| `components/editor/groups/EditorQuickSwitcher.tsx` | 新增 |
| `hooks/useEditorQuickSwitcher.ts` | 新增（状态机 TDD） |
| `utils/tabMarkers.ts` | 新增（TDD） |
| `utils/tabInsertEdge.ts` | 新增（TDD） |
| `components/editor/EditorSettingsPanel.tsx` | 修改：新设置项 |
| `hooks/useEditorGroups.ts` | 小改：多选/sticky 配合（B 域主导） |

## C4. 验收清单（全部要求附行为对照记录，见 00 §4.2）

- [ ] **行为对照**：官方 VS Code 执行同一操作序列（双击/中键/滚轮/Ctrl+Tab/Alt 悬停/拖拽竖线/诊断角标），与 yuna 逐条比对一致（含 150ms/1500ms 时序参数）。
- [ ] 双击 pin / 双击已 pin tab 无组尺寸副作用（默认 off）。
- [ ] active+dirty tab 显示圆点，hover 变 ×；点击圆点不关闭；非 dirty hover 才显 ×。
- [ ] 拖拽出现相邻插入竖线；悬停其他 tab 1.5s 自动切换；Shift+滚轮顺序切 tab（150ms 节流）。
- [ ] Ctrl+Tab 按住弹 MRU overlay，Tab/Shift+Tab 循环，释放激活，ESC 取消。
- [ ] Alt+悬停关闭钮变 Close Others 且执行正确。
- [ ] tab 错误/警告角标数字正确且随诊断实时刷新。
- [ ] tab 栏空白双击新建/右键菜单对齐（菜单项与文案与官方一致）；showTabIndex/wrapTabs/scrollToSwitchTabs 设置项生效并持久化。
- [ ] 明暗双主题核对；typecheck/lint/jest 全绿；行为对照记录归档到 `feat-ide-ext-editor-tabs-parity-behavior-report.md`。
