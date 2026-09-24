# Tasks — ide-editor-groups-split

> 行为基准：VS Code 编辑器分组 / Grid / 标签机制。分期交付：P0 骨架 → P1 交互 → P2 完备。

## P0 骨架：拆分编辑器打通（里程碑：`Ctrl+\` 拆出独立双组，各自标签/文件互不干扰）

- [ ] 1.1 Grid 纯算法（`grid/gridModel.ts`）：视图树（分支/叶子）、`horizontal|vertical` 方向、`distribute|split|auto` 尺寸策略、`addView/removeView/moveView/maximizeView/expandView/distributeViewSizes/getNeighborViews` + 单测
- [ ] 1.2 Grid 序列化（`grid/gridSerialization.ts`）：`ISerializedGrid` 序列化/反序列化往返 + 单测
- [ ] 1.3 React 封装（`grid/useGridLayout.ts`）：gridModel 状态化（增删移 + 受控尺寸）+ 单测（纯逻辑部分）
- [ ] 1.4 GridView（`grid/GridView.tsx`）：递归渲染分支/叶子 + 拖拽分隔条 + 最小宽高钳制 + 样式（`editor-layout.css`）
- [ ] 1.5 `EditorGroupModel` + `EditorGroupsService`（`hooks/useEditorGroups.ts` + context）：groups/activeGroupId/addGroup/removeGroup/activateGroup + 组内 open/close/setActive + 单测
- [ ] 1.6 `EditorGroupView`（`groups/EditorGroupView.tsx`）：标签条 + 编辑容器 + 空态水印 + active/inactive 样式
- [ ] 1.7 标签控制与单项（`groups/EditorTabsControl.tsx` / `groups/EditorTabItem.tsx`）：打开/激活/关闭（复用现 `EditorTabBar` 视觉）、dirty 指示
- [ ] 1.8 `EditorPane` + `monacoModelRegistry`：单 Monaco 实例、按活动组切换 model、存取 viewState
- [ ] 1.9 `EditorPartGrid.tsx`：zone 根装配 GridView + EditorGroupsService
- [ ] 1.10 最小命令 + 键位（`editorCommands.ts`）：`splitEditor`(Ctrl+\)、`splitEditorOrthogonal`、方向拆分、`closeGroup`、`focusGroup 1..8`
- [ ] 1.11 编辑器区独立 zone + 终端剥离为 Panel Zone（`EditorMainPanel.tsx` 重构、`ShellWorkspaceGrid.tsx` / `ShellWorkspaceColumns.tsx` 装配）
- [ ] 1.12 打开入口路由（`useFileOperations.ts`）：`openFileInTab` 支持 `targetGroup`，缺省活动组；Explorer/SCM/Search/Agent 入口接线
- [ ] 1.13 P0 回归：breadcrumb / blame / inline diff / beforeunload / 关闭脏标签确认在多组下正常；分组=1 行为与现状一致

## P1 交互对齐（里程碑：日常使用体感接近 VS Code）

- [ ] 2.1 布局预设命令：`editorLayoutSingle/TwoColumns/ThreeColumns/TwoRows/ThreeRows/TwoByTwoGrid/TwoColumnsBottom/TwoRowsRight`（`applyLayout`）
- [ ] 2.2 组尺寸排列命令：`toggleMaximizeEditorGroup` / `minimizeOtherEditors` / `evenEditorWidths` / `toggleEditorWidths`
- [ ] 2.3 标签右键菜单：Close / Close Others / Close to the Right / Close Saved / Close All / Pin / Unpin / Split 子菜单 / Copy Path / Keep Open
- [ ] 2.4 标签拖拽排序（组内）
- [ ] 2.5 跨组拖拽：边缘命中拆分 + 中部入组 + 修饰键复制/移动（`useEditorDropTarget.ts`）
- [ ] 2.6 标签溢出滚动（横向滚动 + 溢出下拉）
- [ ] 2.7 设置子集接入（`EditorSettingsPanel` + service）：`showTabs` / `tabSizing` / `highlightModifiedTabs` / `tabActionLocation` / `enablePreview` / `openSideBySideDirection` / `splitSizing`
- [ ] 2.8 网格布局持久化与恢复（`editorLayoutStorage.ts`）
- [ ] 2.9 标签微交互：双击行为、中键关闭、滚轮切换标签

## P2 完备（1:1）

- [ ] 3.1 标签显示模式 `Single/Multi/None` 三态 + 标签栏右键菜单（`EditorTabsBarContext`）
- [ ] 3.2 预览态（sticky/斜体）+ `keepEditor` + pinned 标签 + `pinnedTabSizing` + 独立 pinned 行
- [ ] 3.3 空组上下文菜单（`EmptyEditorGroupContext`）：拆分方向 / 关闭组
- [ ] 3.4 组移动/复制/合并：`moveGroup` / `copyGroup` / `mergeGroup` / `joinTwoGroups` / `joinAllGroups` / `moveActiveEditorGroup*` / `duplicateActiveEditorGroup*`
- [ ] 3.5 编辑器跨组/组内移动命令全量（Into Left/Right/Above/Below、To Previous/Next Group、Left/Right In Group、To Start/End）
- [ ] 3.6 全量 `workbench.editor.*` 设置与 `tabSizing` 三态实现
- [ ] 3.7 全量键位（`Ctrl+K` 系列、`Ctrl+Alt+方向`、`Ctrl+PageUp/Down`、`Alt+1..9`、`Ctrl+Shift+T`、`Ctrl+1..8`）
- [ ] 3.8 组焦点/相邻导航：`focusLeft/Right/Above/BelowGroup`、`navigateEditorGroups`、`focusActiveEditorGroup`
- [ ] 3.9 Editor Actions 位置：`editorActionsLocation(default|titleBar|hidden)`、`alwaysShowEditorActions`

## 验证

- [ ] 4.1 `pnpm run typecheck`（main + renderer）通过
- [ ] 4.2 `eslint`（改动文件）+ `pnpm run rules:check` 通过
- [ ] 4.3 `jest`：gridModel / gridSerialization / useEditorGroups / monacoModelRegistry 单测通过
- [ ] 4.4 手动验收：拆分（四方向/正交）、布局预设、拖拽排序与跨组、组聚焦快捷键、布局持久化恢复、多组下既有编辑器功能不回归
- [ ] 4.5 搬运完整性逐项核对：按 delta spec 建立「命令/设置/交互 → VS Code id/源文件 → 状态（已实现/非目标/偏离）」对照表，逐项核验**完整搬运**且**无自主发挥**（不得新增 VS Code 无对应的行为/命令/设置）；结论写入 verification_report
