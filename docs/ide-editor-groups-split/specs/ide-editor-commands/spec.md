## ADDED Requirements

### Requirement: 编辑器拆分命令

IDE SHALL 提供编辑器拆分命令，命令 id 与行为 SHALL 与 VS Code 一致：`splitEditor`、`splitEditorOrthogonal`、`splitEditorLeft`、`splitEditorRight`、`splitEditorUp`、`splitEditorDown`。

> VS Code 映射：`src/vs/workbench/browser/parts/editor/editorCommands.ts` + `editorActions.ts`。

#### Scenario: 命令可用

- **WHEN** 用户在命令入口触发上述任一条命令
- **THEN** 按对应方向/正交方向完成拆分，行为与 VS Code 一致

### Requirement: 编辑器组聚焦命令与键位

IDE SHALL 提供编辑器组聚焦命令 `focusFirstEditorGroup` … `focusEighthEditorGroup`、`focusActiveEditorGroup`、`focusLeftGroup` / `focusRightGroup` / `focusAboveGroup` / `focusBelowGroup`、`navigateEditorGroups`，并绑定与 VS Code 一致的键位（`Ctrl+1` … `Ctrl+8`；`Ctrl+K Ctrl+方向`）。

> VS Code 映射：`editorCommands.ts`（组焦点相关命令与 `KeybindingsRegistry`）。

#### Scenario: 聚焦第 N 组

- **WHEN** 用户按 `Ctrl+2`
- **THEN** 第二个编辑器分组成为活动分组

#### Scenario: 相邻组导航

- **WHEN** 用户按 `Ctrl+K Ctrl+Left`
- **THEN** 焦点移动到左侧相邻分组

### Requirement: 编辑器跨组与组内移动命令

IDE SHALL 提供编辑器移动命令：`moveEditorToLeftGroup` / `moveEditorToRightGroup` / `moveEditorToAboveGroup` / `moveEditorToBelowGroup` / `moveEditorToPreviousGroup` / `moveEditorToNextGroup` / `moveEditorLeftInGroup` / `moveEditorRightInGroup` / `moveEditorToStart` / `moveEditorToEnd`，且当目标方向无分组时 SHALL 新建分组。

> VS Code 映射：`editorCommands.ts`（`moveCopyEditorsToGroup`，目标模式 left/right/up/down/previous/next/first/last）。

#### Scenario: 移动到右侧组（无组则新建）

- **WHEN** 用户执行「移动到右侧分组」而右侧无分组
- **THEN** 新建右侧分组并把活动编辑器移入

#### Scenario: 组内左移

- **WHEN** 用户执行「组内左移编辑器」
- **THEN** 活动编辑器在组内标签顺序中左移一位

### Requirement: 组合并与组移动命令

IDE SHALL 提供 `joinTwoGroups`、`joinAllGroups`、`moveActiveEditorGroupLeft/Right/Up/Down`、`duplicateActiveEditorGroupLeft/Right/Up/Down`、`closeGroup`、`closeAllGroups`。

> VS Code 映射：`editorActions.ts`（Join/Close/Move/Duplicate 组动作）。

#### Scenario: 合并所有组

- **WHEN** 用户执行「合并所有编辑器组」
- **THEN** 所有分组的编辑器归并到一个分组，其余分组移除

#### Scenario: 关闭分组

- **WHEN** 用户执行「关闭编辑器组」
- **THEN** 该分组及其编辑器被关闭，且组数下限保持 1

### Requirement: 标签导航命令与键位

IDE SHALL 提供 `nextEditor` / `previousEditor` / `nextEditorInGroup` / `previousEditorInGroup` / `openEditorAtIndex(1..9)` / `reopenClosedEditor` / `closeActiveEditor`，并绑定与 VS Code 一致的键位（`Ctrl+PageDown` / `Ctrl+PageUp`、`Alt+1..9`、`Ctrl+Shift+T`、`Ctrl+W`）。

> VS Code 映射：`editorCommands.ts`（标签导航命令）。

#### Scenario: 重新打开已关闭编辑器

- **WHEN** 用户按 `Ctrl+Shift+T`
- **THEN** 最近关闭的编辑器重新打开

#### Scenario: 按索引打开

- **WHEN** 用户按 `Alt+3`（存在第 3 个标签）
- **THEN** 第 3 个标签成为活动标签

### Requirement: 关闭策略命令

IDE SHALL 提供关闭策略命令并可在标签右键菜单与命令入口触发：`closeActiveEditor`、`closeOtherEditors`、`closeEditorsToTheRight`、`closeUnmodifiedEditors`、`closeEditorsInGroup`、`closeActivePinnedEditor`。

> VS Code 映射：`editor.contribution.ts`（`MenuId.EditorTitleContext` 关闭组命令）。

#### Scenario: 关闭右侧

- **WHEN** 用户执行「关闭右侧编辑器」
- **THEN** 活动标签右侧的所有标签被关闭

### Requirement: 命令注册与键位一致性

所有新增命令 MUST 以 VS Code 相同的命令 id 语义注册，键位 MUST 与 VS Code 默认键位一致（Windows）。MUST NOT 新增 VS Code 中不存在的编辑器命令。

> VS Code 映射：`editorCommands.ts` + `editorActions.ts` 的命令 id 与默认键位。

#### Scenario: 键位一致

- **WHEN** 对照 VS Code 默认键位表核对
- **THEN** 已实现命令的键位逐项一致，无额外自造键位

### Requirement: 搬运完整性与保真（ide-editor-commands）

本能力实现完成后 MUST 逐项核对命令 id、行为与键位是否完整搬运且与 VS Code 一致；未实现项显式登记为「非目标」；MUST NOT 存在自造命令或键位。核对依据见 `design.md` §12，产出「命令 → VS Code id → 实现状态」对照表。

#### Scenario: 逐项核对

- **WHEN** 进入 verify 阶段
- **THEN** 输出命令/键位对照表与逐项状态（已实现/非目标/偏离）
