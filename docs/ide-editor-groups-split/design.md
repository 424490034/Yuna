---
pulse_change: ide-editor-groups-split
role: technical-design
canonical_spec: openspec
---

# Design — ide-editor-groups-split

> design 阶段正式技术设计（Design Doc）。行为基准：VS Code 编辑器分组 / Grid / 标签机制
> （`src/vs/base/browser/ui/grid/grid.ts`、`src/vs/workbench/browser/parts/editor/*`）。
> UI 视觉基线见 `specs/ui-design.md`；验收场景见 `specs/*/spec.md`。

## 1. 目标与范围

把 yuna 编辑器区从「单分组扁平标签」升级为「多分组网格 + VS Code 级标签与操作」：

- 支持任意方向拆分编辑器组（上/下/左/右/正交）与网格预设（单栏/2列/3列/2行/3行/2×2/两列底/两行右）。
- 每组独立维护标签集合与活动文件、独立视图态（滚动/光标/折叠）。
- 标签具备 VS Code 主要交互：溢出滚动、拖拽排序、跨组拖拽拆分、右键菜单、pin/预览、dirty。
- 编辑器区成为独立 zone，终端剥离为独立 Panel Zone。

非目标（本期不做）：多窗口编辑器拆分、编辑器组锁定（group lock）、新窗口拖拽（dragToOpenWindow）、Centered Layout。

## 2. 架构决策（ADR 摘要）

| 编号 | 决策 | 理由 | 影响 |
|---|---|---|---|
| A1 | **自研忠实复刻 VS Code `Grid` 算法**（视图树 + 方向 + 尺寸策略 + 序列化） | 行为 1:1，长期可维护；不引入外部分屏库的语义偏差 | 新增纯算法层 + React 视图层；P0 最大工作量 |
| A2 | **多分组状态由新增 `EditorGroupsService`（hook + context）承载** | 贴合现有 hooks+props 风格，改动面可控，逐步替换 `useEditorTabs` | `hook + context` 双形态；状态 owner 从 `AppMainWorkspace` 迁至 service |
| A3 | **单 Monaco pane + 按组切换 model**（非每组一个 `<Editor>`） | 与 VS Code 一致；内存/语言服务更优 | 自研 `monacoModelRegistry`（model 复用 + 每组 viewState 存取） |
| A4 | **P0→P1→P2 分期交付**，每期可独立验收 | 控制单次风险，先打通骨架再对齐交互 | tasks.md 按阶段拆分 |
| A5 | **编辑器区独立成 zone，终端剥离为独立 Panel Zone** | 对齐 VS Code 分区模型，为后续 Panel 搬运留接口 | 需重构 `ShellWorkspaceGrid` / `EditorMainPanel` |

## 3. 分层架构

```
ShellWorkspaceGrid（左栏 | 中区 | 右栏）
└── 中区 = 编辑器 Zone
    └── EditorPartGrid（zone 根：装配 GridView + EditorGroupsService）
        └── GridView（递归渲染分支/叶子 + 拖拽分隔条）
            └── EditorGroupView × N   ← 每组：EditorTabsControl + 编辑容器 + 水印 + active/inactive
                  └──（活动组的活动 editor 渲染于共享 EditorPane）
底部 = Panel Zone（终端；从 EditorMainPanel 剥离）
右栏 = Agent 面板（保持）
```

三层职责边界：

- **算法层（纯 TS，无 DOM）**：`gridModel.ts`（树/方向/尺寸/增删移/最大化）与 `gridSerialization.ts`（序列化往返）。
- **服务层（hook + context）**：`useEditorGroups`（分组增删移拷并、活动组、每组模型、布局读写）。
- **视图层（React）**：`GridView`（受控尺寸渲染 + 拖拽）、`EditorGroupView`、`EditorTabsControl`、`EditorTabItem`、`EditorPane`。

## 4. 核心数据结构

```ts
// 分组模型（每组一份）
interface EditorGroupModel {
  id: string;                       // 组标识
  editors: EditorTabRef[];          // 组内已打开编辑器（引用全局 tab 池）
  activeEditorId: string | null;    // 组内活动编辑器
  previewEditorId: string | null;   // 预览态（sticky=null 表示非预览）
  mru: string[];                    // 最近使用顺序（关闭后回焦）
}

// 全局编辑器记录（由现 EditorTab 扩展）
interface EditorRecord {
  id: string;                       // tab:<rootKey?>:<rel>
  filePath: string;
  rootKey?: string;
  dirty: boolean;
  draft?: string;
  loadError?: boolean;
  markdownView?: 'source' | 'preview';
  pinned?: boolean;                 // 固定标签
  viewState?: unknown;              // Monaco ICodeEditorViewState（按组存取）
}

// Grid 视图树（纯算法）
type GridNode = GridBranch | GridLeaf;
interface GridBranch { type: 'branch'; orientation: 'horizontal' | 'vertical'; children: GridNode[]; }
interface GridLeaf   { type: 'leaf'; groupId: string; }

interface EditorPartLayout {
  orientation: 'horizontal' | 'vertical';
  groups: Array<EditorPartLayout | {}>;   // 嵌套即网格；叶子为空对象
}
interface ISerializedGrid {
  root: ISerializedNode;                   // 含叶子/分支 + 尺寸
  orientation: 'horizontal' | 'vertical';
}
```

方向/尺寸/排列枚举（与 VS Code 语义一致）：

- `GroupDirection = 'up' | 'down' | 'left' | 'right'`
- `GroupOrientation = 'horizontal' | 'vertical'`
- `Sizing = 'distribute' | 'split' | 'auto' | 'invisible'`
- `GroupsArrangement = 'even' | 'maximize' | 'expand'`

## 5. 接口草案（EditorGroupsService）

```ts
interface EditorGroupsService {
  // 状态
  groups: EditorGroupModel[];
  activeGroupId: string;
  groupCount: number;

  // 分组操作
  addGroup(anchorGroupId: string, direction: GroupDirection, opts?: { copy?: boolean }): string;
  removeGroup(groupId: string): void;                          // 关闭组（空组自动移除）
  moveGroup(groupId: string, direction: GroupDirection): void;
  copyGroup(groupId: string, direction: GroupDirection): string;
  mergeGroup(sourceId: string, targetId: string): void;
  activateGroup(groupId: string): void;
  setGroupOrientation(orientation: GroupOrientation): void;

  // 布局
  applyLayout(layout: EditorPartLayout): void;
  getLayout(): EditorPartLayout;
  arrangeGroups(arrangement: GroupsArrangement): void;
  toggleMaximizeGroup(groupId?: string): void;

  // 编辑器（组内）
  openEditor(recordId: string, target?: { groupId?: string; position?: 'first' | 'last' }): void;
  openEditorToSide(recordId: string, direction?: GroupDirection): void;
  closeEditor(groupId: string, recordId: string): void;
  moveEditorToGroup(recordId: string, target: { groupId?: string; direction?: GroupDirection }): void;
  setActiveEditor(groupId: string, recordId: string): void;
}
```

命令表（`editorCommands.ts`，节选，P0/P1/P2 覆盖）：

| 命令 | P 级 | 行为 |
|---|---|---|
| `splitEditor` | P0 | 按 `openSideBySideDirection`（默认 right）拆分；复制活动编辑器 |
| `splitEditorOrthogonal` | P0 | 与默认方向正交拆分 |
| `splitEditorLeft/Right/Up/Down` | P0 | 指定方向拆分 |
| `closeGroup` / `focusGroupN(1..9)` | P0 | 关闭组 / 聚焦第 N 组 |
| `editorLayout{Single,TwoColumns,ThreeColumns,TwoRows,ThreeRows,TwoByTwoGrid,TwoColumnsBottom,TwoRowsRight}` | P1 | 应用预设网格 |
| `toggleMaximizeEditorGroup` / `minimizeOtherEditors` / `evenEditorWidths` / `toggleEditorWidths` | P1 | 组尺寸排列 |
| `closeEditor` / `closeOtherEditors` / `closeEditorsToTheRight` / `closeUnmodifiedEditors` / `closeEditorsInGroup` | P1 | 关闭策略 |
| `pinEditor` / `unpinEditor` / `keepEditor` | P1 | 标签固定/预览转正 |
| `moveEditorTo{Left,Right,Above,Below}Group` / `moveEditorTo{Previous,Next}Group` / `moveEditor{Left,Right}InGroup` | P2 | 编辑器跨组/组内移动 |
| `joinTwoGroups` / `joinAllGroups` / `moveActiveEditorGroup*` / `duplicateActiveEditorGroup*` | P2 | 组合并/移动/复制 |
| `nextEditor` / `previousEditor` / `openEditorAtIndex` / `reopenClosedEditor` | P2 | 标签导航 |

## 6. 数据流

**打开文件 → 目标组 → model 切换**

```
Explorer/SCM/Search/Agent 打开入口
  → useFileOperations.openFileInTab(rel, ..., { targetGroup? })
      → EditorGroupsService.openEditor(recordId, { groupId: 目标组(缺省=活动组) })
          → 登记 EditorRecord（去重）
          → 目标组 editors 加入 + activeEditorId 设置
          → EditorPane 依 活动组的 activeEditorId 取 record → 切换/创建 Monaco model
          → 应用该组保存的 viewState
```

**拆分**

```
splitEditor(direction)
  → activeGroupId 的 EditorGroupView 最近一代 editor 记录集合
  → EditorGroupsService.addGroup(activeGroupId, direction, { copy: true })
      → gridModel 在锚点组旁插入新叶子，按 Sizing 分配尺寸
      → 复制（copy）活动编辑器到新组（Singleton 类编辑器除外，与 VS Code 一致）
  → 激活新组
```

**拖拽标签**

```
EditorTabItem 拖拽开始（记录 recordId + 源组）
  → EditorGroupView 边缘命中分区（右/下优先，阈值随方向偏好）
      - 命中边缘 → addGroup(targetGroup, direction) → moveEditorToGroup(recordId, 新组)
      - 命中中部 → moveEditorToGroup(recordId, targetGroup)
  → Ctrl/Alt 修饰键 → 复制而非移动（与 VS Code 一致）
```

## 7. 布局与 Zone 改造

- 编辑器区成为独立 zone（`ShellWorkspaceGrid` 的中区内容由 `EditorPartGrid` 承接）。
- 终端从 `EditorMainPanel` 剥离为独立底部 Panel Zone（xterm/PTY 既有逻辑不动，仅换挂载位置与尺寸管理）。
- 分隔条统一走 `gridModel` 尺寸策略；编辑器区内部的网格分隔与「中区↔终端」分隔互不干扰。
- 面板宽度/高度持续沿用 `shellLayoutStorage` 的 localStorage 持久化；网格布局另走 `editorLayoutStorage`。

## 8. 设置与持久化

- 接入设置子集（`EditorSettingsPanel` 扩展）：`showTabs(multiple|single|none)`、`tabSizing(fit|shrink|fixed)`、`enablePreview`、`highlightModifiedTabs`、`tabActionLocation`、`openSideBySideDirection(right|down)`、`splitSizing(auto|distribute|split)`、`closeEmptyGroups`、`restoreViewState`。
- 网格布局序列化（`getLayout()` → `ISerializedGrid`）持久化到 localStorage / 主进程；启动时按序列化重建分组与尺寸，并按「活动组 + 每组成员」恢复标签。

## 9. 分期（与 tasks.md 对齐）

- **P0**：Grid 算法 + EditorGroupsService + GridView + 每组标签 + 单 pane 切 model + 最小命令/键位 + 终端剥离 + 回归。
- **P1**：布局预设、组尺寸排列、标签右键菜单、拖拽排序与跨组拆分、溢出滚动、设置子集、布局持久化、双击/中键/滚轮。
- **P2**：单/多/隐藏标签模式、预览/pin/固定尺寸、空组菜单、组移动/复制/合并、编辑器跨组命令全量、全量设置与键位、Editor Actions 位置。

## 10. 风险与缓解

| 风险 | 缓解 |
|---|---|
| Grid 算法 React 化（受控尺寸 + 拖拽）最易拖期 | 先纯算法 + 单测（无 DOM），再套视图；尺寸严格受控，禁止在渲染路径做耗时计算 |
| 多 Monaco model 泄漏 | `monacoModelRegistry` 统一复用/释放；切组只换 pane 的 model，不销毁 model |
| 单组单例状态面广（breadcrumb/blame/diff/beforeunload） | P0 专项回归；把消费点改为「按活动组取」，分组=1 时行为与现状一致 |
| 决策 A5 剥离终端影响面大 | 终端独立为 Panel Zone 时保持 xterm/PTY 逻辑不变，仅改挂载与尺寸 |
| 文件体积约束（每文件 < 250 行） | 重构即拆文件；`EditorMainPanel` 20KB 必须拆分 |

## 11. 开放问题决议（design 阶段确定）

1. **EditorTab 迁移路径**：不新增并行 `EditorRecord` 类型。在现有 `EditorTab` 上扩展 `pinned?: boolean`；`EditorGroupsService` 持有 `groups: { id; tabs: EditorTab[]; activeId; mru[] }[]`，对外以派生 selector 暴露 `openTabs`（所有组 tabs 并集）与 `activeTabId`（活动组 activeId），**不改动既有消费点签名**，内部逐步替换单例状态。
2. **viewState 存取时机**：保存=切组 / 切组内活动项 / 关闭编辑器 / 组件卸载 / `beforeunload`；恢复=激活某组某编辑器时 apply；按 `(groupId, tabId)` 各存一份（同一文件在不同组可有独立视图态）；`restoreViewState=false` 时全程跳过。
3. **拖拽阈值与修饰键**：边缘拆分命中区=各方向 1/3，主方向（`openSideBySideDirection`，默认 `right`）优先；编辑器层边缘阈值 10%；中部=并入组；Windows `Ctrl`=复制、`Alt`=切换拆分方向。数值以 VS Code `positionOverlay` 为准。
4. **布局持久化介质**：复用 `shellLayoutStorage` 的 localStorage 模式，新增 `yuna:editor-layout-v1`（窗口本地态，不进主进程）；读取失败 / 版本不符 → 回落单组。
5. **标签溢出实现**：自绘轻量横向滚动容器 + 溢出下拉（列出全部标签），不引入 VS Code 的通用 `ScrollableElement`（过重）。

## 12. 搬运完整性核对机制（Fidelity & Completeness Check）

> 用户追加要求：实现完成后必须**逐项**核对是否完整搬运、且**无自主发挥**（不得新增或臆造 VS Code 不存在的行为、命令或设置）。

- **可核对映射**：每个 delta spec 的验收场景须显式绑定 VS Code 的**命令 id / 设置 key / 源文件**（例：`workbench.action.splitEditorOrthogonal` → `editorCommands.ts`；`workbench.editor.openSideBySideDirection` → `editorSettings`）。
- **核对维度**：
  1. **完整性**：命令表 / 设置表 / 交互（拖拽、右键菜单、键位）逐项对照，确认已实现的项全部覆盖、无遗漏（未覆盖项须显式标注为「非目标」）。
  2. **保真性**：已实现项的行为与 VS Code 一致（方向、阈值、默认值、修饰键、边界）。
  3. **无自主发挥**：不存在 VS Code 中无对应的自造行为/命令/设置；如为适配本仓库而必须偏离，须在 design/delta spec 中显式登记并经用户确认。
- **执行时机**：verify 阶段按 delta spec 清单逐项核验并产出结论（对照结论写入 verification_report）；发现缺口或臆造 → 回退 build 修复。
- **审计产出**：verify 阶段输出「命令/设置对照表 + 逐项状态（已实现/非目标/偏离）」作为核验证据。

## 13. 边界与错误处理

- 组数下限=1（关闭最后一个组时保留一个空组，不进入 0 组）。
- `closeEmptyGroups=true` 时关闭组内最后一个编辑器即自动移除组；否则保留空组显示水印。
- Singleton 编辑器（diff / 计划 / 团队面板）不做复制拆分。
- 脏标签关闭确认在多组下按标签逐个处理，保存/放弃语义不变。
- 布局恢复/反序列化失败 → 回落单组并清空无效序列化。
- 拆分/拖拽时施加最小宽高钳制，防组尺寸退化。
