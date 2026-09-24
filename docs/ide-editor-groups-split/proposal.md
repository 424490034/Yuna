## Why

yuna IDE 的编辑器区当前是**单分组扁平标签**架构：`useEditorTabs` 持有唯一的 `filePath` / `editorValue` / `monacoEditorRef`，`EditorTabBar` 平铺渲染，编辑器区与底部终端耦合在 `EditorMainPanel` 内。由此导致：

- 无法**并排/上下拆分编辑器**，无法同时查看或对照多个文件（跨文件重构、Agent diff 并排审查、文档+实现对照均受限）。
- 无**编辑器分组**概念：无法把不同文件放入不同组、无法按组维护独立活动文件与视图态（滚动/光标/折叠）。
- 标签能力薄弱：无拖拽排序、无标签右键菜单（关闭其他/已保存/右侧全部）、无 pin/预览态、无溢出滚动、无 tab sizing。
- 无 `workbench.editor.*` 设置体系、无编辑器布局持久化，与 VS Code 的编辑器交互差距明显。

## What Changes

- **Grid 视图树布局引擎（自研，忠实复刻 VS Code `Grid` 语义）**：视图树（分支/叶子）、水平/垂直方向、尺寸策略（distribute/split/auto）、拆分/移动/隐藏、最大化/展开/均分、拖拽分隔条、序列化。
- **EditorGroupsService（hook + context）**：多分组增删移拷并、活动组、每组 `EditorGroupModel`（editors / active / 预览 / 固定 / MRU）、布局读写与持久化。
- **单 Monaco pane + model 切换**：所有分组共享一个 editor pane，通过切换 model 并保存/恢复每组 viewState 实现多组独立活动文件，避免多实例内存膨胀与重复 LSP。
- **编辑器区独立为 zone**：终端从 `EditorMainPanel` 剥离为独立底部 Panel Zone；编辑器区成为承载 Grid 的独立 zone（对齐 VS Code 的分区模型）。
- **标签体系升级**：单/多/隐藏三种显示模式、pin/预览（sticky）态、dirty、拖拽排序与跨组拖拽拆分、溢出滚动、标签右键菜单、tab sizing（fit/shrink/fixed）。
- **命令与快捷键全量**：拆分（正交/方向）、移动/复制/合并组、聚焦组 1..9、布局预设（单栏/2列/3列/2行/3行/2×2/两列底/两行右）、关闭组/全部组、标签导航。
- **设置与持久化**：接入 `workbench.editor.*` 子集，网格布局序列化并持久化恢复。

## Capabilities

### New Capabilities

- `ide-editor-groups`: 编辑器分组网格——Grid 视图树、拆分方向、尺寸策略、最大化/展开/均分、分组增删移拷并、布局序列化与恢复。
- `ide-editor-tabs`: 标签体系——单/多/隐藏模式、pin/预览/dirty 状态、拖拽排序与跨组、溢出滚动、标签右键菜单、tab sizing。
- `ide-editor-commands`: 编辑器命令与快捷键——拆分/移动/合并、布局预设、组聚焦、标签导航、关闭策略。

### Modified Capabilities

- 现有编辑器打开链路（资源管理器 / SCM / 搜索 / Agent 文件变更）由「单组」改为「按目标组路由」；`openspec/specs/` 下当前无 IDE 编辑器相关 capability，故不修改既有 spec。

## Impact

- **渲染进程（主要）**
  - 新增：`components/editor/grid/*`（gridModel / gridSerialization / useGridLayout / GridView）、`components/editor/groups/*`（EditorGroupView / EditorTabsControl / EditorTabItem）、`components/editor/EditorPartGrid.tsx`、`components/editor/EditorPane.tsx`、`components/editor/editorCommands.ts`、`components/editor/useEditorDropTarget.ts`、`hooks/useEditorGroups.ts`（+ context）、`utils/monacoModelRegistry.ts`、`utils/editorLayoutStorage.ts`。
  - 改造：`components/editor/EditorMainPanel.tsx`（拆分重构，终端剥离）、`components/editor/EditorTabBar.tsx`、`hooks/useEditorTabs.ts`、`hooks/useFileOperations.ts`、`hooks/useEditorMainPanelProps.ts`、`hooks/useEditorCenterDerived.ts`、`components/AppMainWorkspace.tsx`、`components/shell/ShellWorkspaceGrid.tsx`、`components/shell/ShellWorkspaceColumns.tsx`、`components/shell/AppShellMenubar.tsx`、`components/editor/EditorSettingsPanel.tsx`、`styles/editor-layout.css`。
  - 微改：`components/sidebar/WorkspaceExplorer.tsx`、`components/sidebar/ScmMainGroup.tsx`、`components/sidebar/SearchPanel.tsx`、`components/panel/AgentFileChanges.tsx` 的打开入口路由到目标组。
- **兼容性**：`useEditorTabs` 的单例字段被「按活动组取用」取代，需同步 breadcrumb / blame / inline diff / beforeunload 等消费点；分组数为 1 时必须退化为与现状一致的单一行为，保证既有功能不回归。
- **风险**：Grid 算法的 React 化（受控尺寸 + 拖拽 + 序列化）、多 Monaco model 生命周期与泄漏、单组单例状态面广（改动牵动多处）。
