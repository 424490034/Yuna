## ADDED Requirements

### Requirement: 标签显示模式

IDE SHALL 支持三种标签显示模式：`multiple`（多标签）、`single`（单标签）、`none`（隐藏），由设置 `workbench.editor.showTabs` 控制（默认 `multiple`）。隐藏模式下编辑器操作入口 SHALL 仍可用。

> VS Code 映射：`workbench.editor.showTabs`（默认 `multiple`）；`workbench.action.showMultipleEditorTabs` / `showEditorTab` / `hideEditorTabs`。

#### Scenario: 切换到 none 模式

- **WHEN** 用户将 `showTabs` 设为 `none`
- **THEN** 标签条不显示，但编辑器区与操作仍可用

#### Scenario: 单标签模式

- **WHEN** `showTabs` 为 `single`
- **THEN** 仅呈现当前活动编辑器的单个标签位

### Requirement: 标签状态

每个标签 SHALL 维护活动态（active）、脏态（dirty）、预览态（preview/sticky）、固定态（pinned）。预览标签 SHALL 以斜体呈现并在打开下一个编辑器时被替换；固定标签 MUST NOT 被预览打开替换。

> VS Code 映射：`isActive/isDirty/isPreview/isSticky/isPinned`；设置 `workbench.editor.enablePreview`（默认 true）、`workbench.editor.highlightModifiedTabs`（默认 false）。

#### Scenario: 预览标签被替换

- **WHEN** `enablePreview` 为 true，当前活动标签为预览态，用户再打开另一个编辑器
- **THEN** 预览标签被新编辑器替换，而不是新增标签

#### Scenario: 固定标签不被替换

- **WHEN** 标签已固定（pinned）
- **THEN** 后续打开编辑器不会替换该标签

#### Scenario: 脏态指示

- **WHEN** 标签对应文件有未保存修改
- **THEN** 标签显示脏指示（点）；`highlightModifiedTabs` 为 true 时标签着色

### Requirement: 标签拖拽排序与跨组拖拽

IDE SHALL 支持在组内拖拽重排标签；SHALL 支持把标签拖拽到其他分组的边缘以拆分出新分组、或拖拽到分组中部以并入该分组。拖拽时按住修饰键（Windows `Ctrl`）SHALL 执行复制而非移动。

> VS Code 映射：`editorDropTarget.ts`（`DropOverlay.positionOverlay`、`isCopyOperation`）；设置 `workbench.editor.splitOnDragAndDrop`（默认 true）、`allowDropIntoGroup`（默认 true）。

#### Scenario: 组内重排

- **WHEN** 用户在组内拖动标签到另一位置
- **THEN** 标签顺序更新，活动标签不变

#### Scenario: 拖拽到边缘拆分

- **WHEN** 用户把标签拖到目标分组边缘命中区
- **THEN** 在该边缘方向新建分组，并把该编辑器移入新分组

#### Scenario: 拖拽到中部并入组

- **WHEN** 用户把标签拖到目标分组中部
- **THEN** 该编辑器移动进目标分组

#### Scenario: 修饰键复制

- **WHEN** 拖拽时按住 `Ctrl`（Windows）
- **THEN** 执行复制而非移动（源分组保留该编辑器）

### Requirement: 标签溢出滚动

当标签数量超出一行宽度时，IDE SHALL 提供横向滚动，并在溢出时提供全部标签的下拉入口。

> VS Code 映射：`MultiEditorTabsControl`（`ScrollableElement` + 溢出处理）；设置 `workbench.editor.wrapTabs`（默认 false）。

#### Scenario: 标签溢出

- **WHEN** 打开的标签总宽超出一行
- **THEN** 标签条可横向滚动，并提供溢出下拉列出全部标签

### Requirement: 标签右键菜单

标签 SHALL 提供右键菜单，至少包含：关闭、关闭其他、关闭右侧、关闭已保存、全部关闭、固定/取消固定、拆分到（子菜单）、复制路径、保持打开。

> VS Code 映射：`MenuId.EditorTitleContext`（`editor.contribution.ts`）：`closeActiveEditor` / `closeOtherEditors` / `closeEditorsToTheRight` / `closeUnmodifiedEditors` / `closeEditorsInGroup` / `pinEditor` / `unpinEditor` / `keepEditor` / `splitEditor*`。

#### Scenario: 关闭其他

- **WHEN** 用户在标签右键菜单选择「关闭其他」
- **THEN** 除该标签外，本组其他标签被关闭

#### Scenario: 关闭已保存

- **WHEN** 用户选择「关闭已保存」
- **THEN** 本组内所有无未保存修改的标签被关闭，脏标签保留

### Requirement: 标签尺寸

IDE SHALL 按 `workbench.editor.tabSizing` 控制标签尺寸：`fit`（自适应撑满）、`shrink`（收缩至最小）、`fixed`（固定宽度，最小/最大由 `tabSizingFixedMinWidth`/`tabSizingFixedMaxWidth` 决定，默认 50/160）。

> VS Code 映射：`workbench.editor.tabSizing`（默认 `fit`）、`tabSizingFixedMinWidth`（50）、`tabSizingFixedMaxWidth`（160）。

#### Scenario: fixed 尺寸

- **WHEN** `tabSizing` 为 `fixed`
- **THEN** 标签宽度固定，介于最小与最大宽度之间

### Requirement: 搬运完整性与保真（ide-editor-tabs）

本能力实现完成后 MUST 逐项核对标签显示模式/状态/拖拽/溢出/右键菜单/尺寸与 VS Code 对应设置项和行为一致；未实现项显式登记为「非目标」；MUST NOT 新增 VS Code 无对应的自造标签行为。核对依据见 `design.md` §12。

#### Scenario: 逐项核对

- **WHEN** 进入 verify 阶段
- **THEN** 输出本能力「标签行为 → VS Code 设置/命令 → 实现状态」对照结论
