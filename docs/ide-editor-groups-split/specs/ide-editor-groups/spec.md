## ADDED Requirements

### Requirement: 编辑器分组网格布局

IDE 的编辑器区 SHALL 由可容纳多个编辑器分组（editor group）的网格承载；分组之间 SHALL 以可拖拽的分隔条切分，每个分组独立维护自己的标签集合与活动编辑器。分组数量下限 MUST 为 1（关闭最后一个分组时保留一个空分组，不得进入 0 分组状态）。

> VS Code 映射：`EditorPart`（`editorPart.ts`，`SerializableGrid<IEditorGroupView>`）、`Grid`（`src/vs/base/browser/ui/grid/grid.ts`）。

#### Scenario: 单分组初始状态

- **WHEN** IDE 启动且无持久化布局
- **THEN** 编辑器区呈现单一分组，行为与改造前的单编辑器区一致

#### Scenario: 关闭最后一个分组

- **WHEN** 用户关闭当前唯一分组的全部编辑器
- **THEN** 仍保留一个空分组（显示空态水印），不得出现 0 分组

#### Scenario: 拖拽分隔条

- **WHEN** 用户拖拽两个相邻分组之间的分隔条
- **THEN** 两分组按拖拽距离调整尺寸，且各自不小于最小宽高

### Requirement: 拆分编辑器

IDE SHALL 支持按方向拆分编辑器分组，拆分时 SHALL 将当前活动编辑器复制到新分组（Singleton 类编辑器除外），并激活新分组。默认拆分方向 SHALL 由设置 `workbench.editor.openSideBySideDirection`（默认 `right`）决定；正交拆分 SHALL 取默认方向的正交方向。

> VS Code 映射：`workbench.action.splitEditor` / `splitEditorOrthogonal` / `splitEditorLeft` / `splitEditorRight` / `splitEditorUp` / `splitEditorDown`（`editorCommands.ts`）。

#### Scenario: 默认拆分

- **WHEN** 用户执行默认拆分（键位 `Ctrl+\`）
- **THEN** 依据 `openSideBySideDirection` 在右侧（或下方）新建分组，并把当前编辑器复制过去
- **AND** 新分组成为活动分组

#### Scenario: 正交拆分

- **WHEN** 用户执行正交拆分
- **THEN** 拆分方向为默认方向的正交方向（默认 right 时正交为 down）

#### Scenario: 指定方向拆分

- **WHEN** 用户执行 `splitEditorLeft/Right/Up/Down`
- **THEN** 在指定方向新建分组并复制当前编辑器

#### Scenario: Singleton 编辑器不复制

- **WHEN** 当前活动编辑器为 Single 能力编辑器（如 diff / 计划面板）
- **THEN** 拆分仍创建新分组，但不复制该编辑器

### Requirement: 编辑器组尺寸排列

IDE SHALL 支持对编辑器分组进行尺寸排列：最大化当前分组、展开当前分组（其余收缩）、均分所有分组（等宽/等高）、在展开与均分之间切换。

> VS Code 映射：`workbench.action.toggleMaximizeEditorGroup` / `minimizeOtherEditors` / `evenEditorWidths` / `toggleEditorWidths`；`GroupsArrangement(EVEN|MAXIMIZE|EXPAND)`。

#### Scenario: 最大化组

- **WHEN** 用户执行「切换最大化编辑器组」
- **THEN** 当前分组占满编辑器区，其余分组隐藏；再次执行恢复原尺寸

#### Scenario: 均分组

- **WHEN** 用户执行「重置编辑器组尺寸」
- **THEN** 所有分组尺寸均等

### Requirement: 编辑器布局预设

IDE SHALL 提供预设的编辑器布局命令，并可按预设重建分组网格：单栏、两列、三列、两行、三行、2×2 网格、两列底、两行右。

> VS Code 映射：`workbench.action.editorLayoutSingle/TwoColumns/ThreeColumns/TwoRows/ThreeRows/TwoByTwoGrid/TwoColumnsBottom/TwoRowsRight`（`editorActions.ts` → `applyLayout(EditorGroupLayout)`）。

#### Scenario: 应用到两列布局

- **WHEN** 用户执行「两列」布局
- **THEN** 编辑器区重构为左右两个等宽分组，原有编辑器按规则迁移保留

#### Scenario: 应用到 2×2 网格

- **WHEN** 用户执行「网格 2×2」布局
- **THEN** 编辑器区重构为 2×2 四个分组

### Requirement: 布局序列化与恢复

IDE SHALL 将编辑器分组网格序列化并持久化；启动时 SHALL 按序列化重建分组与尺寸，并恢复各分组的成员编辑器与活动编辑器。反序列化失败或版本不匹配时 MUST 回落为单分组，不得导致编辑器区不可用。

> VS Code 映射：`SerializableGrid.serialize/deserialize`、`editorpart.state` 记忆项。

#### Scenario: 布局往返

- **WHEN** 用户拆分/调整尺寸后重启 IDE
- **THEN** 编辑器区按上次的分组结构与尺寸恢复

#### Scenario: 反序列化失败回落

- **WHEN** 持久化数据损坏或版本不符
- **THEN** 回落到单分组，且不影响编辑器正常打开文件

### Requirement: 编辑器区独立分区与终端剥离

编辑器区 SHALL 作为独立分区承载分组网格；底部终端 SHALL 从编辑器面板中剥离为独立面板分区，二者互不影响。终端既有的 xterm/PTY 行为 MUST 保持不变，仅调整其挂载位置与尺寸管理。

> VS Code 映射：Editor Part 与 Panel Part 分离的分区模型。

#### Scenario: 终端与编辑器解耦

- **WHEN** 用户切换终端显隐或调整终端高度
- **THEN** 编辑器分组网格结构与尺寸不受影响，反之亦然

### Requirement: 搬运完整性与保真（ide-editor-groups）

本能力实现完成后 MUST 逐项核对：网格/拆分/尺寸排列/布局预设/序列化恢复的已实现项须与 VS Code 对应行为一致；未实现项须显式登记为「非目标」；MUST NOT 存在 VS Code 无对应的自造分组/布局行为。核对依据见 `design.md` §12。

#### Scenario: 逐项核对

- **WHEN** 进入 verify 阶段
- **THEN** 输出本能力「功能项 → VS Code 命令/源文件 → 实现状态（已实现/非目标/偏离）」对照结论
