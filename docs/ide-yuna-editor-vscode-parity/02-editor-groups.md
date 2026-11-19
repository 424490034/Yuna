# 域 B：编辑器分组模型与交互全集

> 目标：分组（editor group）的布局、拖拽、命令、持久化全面对齐 VS Code 1.138.0。
> VS Code 基准：`src/vs/workbench/browser/parts/editor/editorPart.ts`、`editorGroupView.ts`、`editorDropTarget.ts`、`common/editor/editorGroupModel.ts`、`browser/dnd.ts`。

## B0. 搬运映射表（官方 → yuna）

> 本域以「移植 + 参考重写」为主：模型规则与命中算法从官方文件移植核心逻辑（纯函数化），视图层 React 重写但尺寸/参数取官方原值。

| # | 官方源（vscode-main，1.138.0） | 官方职责 | yuna 落点 | 策略 |
|---|---|---|---|---|
| 1 | `common/editor/editorGroupModel.ts:874-896` stick/unstick + sticky 索引；`:589-640` moveEditor 跨 sticky 边界自动增减 | sticky 钉住区模型规则 | `useEditorGroups.ts` stickyTabIds 有序集合 + stick/unstick/moveStickyBoundary——**移植语义**（有序区+边界联动），形态改 hook state | 移植 |
| 2 | `common/editor/editorGroupModel.ts:206-210` selection 数组首位=active；`multiEditorTabsControl.ts:1000-1095` 修饰键选区规则 | 多选模型 | `useEditorGroups.ts` selectedTabIds + setSelection/toggle/range/clear | 移植 |
| 3 | `browser/parts/editor/editorDropTarget.ts:386-514` 方向命中算法（半区/1/3 分界/10%·30% merge 区） | overlay 命中 | `utils/editorGroupDragZones.ts`（既有 computeDropZone 矩阵扩展为区块枚举，参数对齐官方比例） | 移植 |
| 4 | `editorDropTarget.ts:103-107, 116-142` overlay 视觉 + Alt/Shift 反转 | overlay UI | `EditorDropOverlay.tsx` React 重写，尺寸/高亮/dashed outline 取官方样式值 | 参考重写 |
| 5 | `common/editor/editorGroupModel.ts:1163-1265` serialize/deserialize + sticky 降级 | 布局持久化 | `editorLayoutStorage.ts` v2（B2.4 结构）+ `migrateLayoutV1ToV2`；不可序列化降级规则同步移植 | 移植 |
| 6 | `browser/parts/editor/editorGroupView.ts:400-424` 空组双击新建/中键关闭；`editor.contribution.ts:354-368` 空组菜单 | 空组交互 | `EditorGroupView.tsx` + 空组右键菜单项（文案取官方 NLS） | 参考重写 |
| 7 | `editorPart.ts:839-852` 移除有内容组先 merge 再删 | 组删除规则 | 既有 closeEmptyGroups 逻辑核对，参数对齐 | 核对 |

## B1. 现状对照表

| VS Code 概念 | yuna 现状 | 差距 |
|---|---|---|
| GridModel/SerializedGrid | ✅ gridModel.ts（不可变树 + addView/removeView/moveView/resize/distribute） | 已对齐 |
| activeEditor + 组内 mru | ✅ useEditorGroups.ts（activeTabId + mru[]） | 已对齐 |
| preview editor | ✅ previewTabId + computeReplacedPreview | 已对齐 |
| pinned tab | ✅ pinnedTabIds + pin/unpin | 已对齐 |
| **sticky（钉住区滚动固定）** | ❌ | 本域补（G3） |
| **多选编辑器** | ❌ | 本域补（G11） |
| MRU / 组激活栈 | ✅ editorMru.ts + groupMruRef | 已对齐 |
| closeEmptyGroups | ✅ | 已对齐 |
| locked group | ✅（超出 VS Code 的保留能力） | — |
| 拖拽 overlay 高亮 | ⚠️ 有命中矩阵无 UI | 本域补（G1） |
| 布局持久化 preview/pinned/locked | ❌ 持久化丢失 | 本域补（G2） |

> G 编号（G1-G16）为调研期缺口编号，缺口与域映射：G1/G2/G3/G11 → 域 B；G4-G10 → 域 C；G12（面包屑）→ 域 D；G13/G14（活动栏 badge/扩展视图 UI）→ 域 E；G15/G16/G9 → 域 F。本文档各节引用见对应括号标注。

## B2. 交付项

### B2.1 拖拽四方向 overlay（G1）

**行为规范**（锚点 `editorDropTarget.ts:386-514`）：
- 拖拽进入组时盖 `DropOverlay`：上/下/左/右各 50% 半区高亮（`EDITOR_DRAG_AND_DROP_BACKGROUND` + dashed outline），中央区域 = 组间移动/合并。
- 命中区比例：**边缘 10%（editor 拖拽）/ 30%（group 拖拽）为 merge 区**；1/3 处为 split 分界；正交方向 1/10 为组间移动。
- Alt（Win/Linux）拖拽期间按住临时反转 `splitOnDragAndDrop`（拆↔移互换）。
- overlay 兜底清理：dragleave/300ms 调度器双保险，防卡死。
- 既有 `computeDropZone` 命中矩阵保留，仅补视觉层：新组件 `EditorDropOverlay.tsx`（`components/editor/groups/`），由 `EditorGroupView` dragover 状态驱动。

**样式**：`--void-*` 令牌新增 `--void-editor-drop-overlay-bg` 等（Color.ts 双色板同步）；方向指示块复用 VS Code 尺寸（半区 50% + 1/3 分界线）。

### B2.2 sticky tab 钉住区（G3）

**行为规范**（锚点 `editorGroupModel.ts:874-896`、`multiEditorTabsControl.ts:1725-1731`）：
- `stick` = pin + 移入钉住区（sticky 区按插入顺序排列在 tab 栏最左）；`unstick` 回普通区尾。
- 钉住区最后一个 sticky tab 有竖分界线（`TAB_LAST_PINNED_BORDER`）。
- 拖拽跨越 sticky 边界时自动增减 sticky 索引；普通 tab 拖到 sticky 区内自动 stick。
- `pinnedTabSizing`：`fit`（标准宽）/ `shrink`（固定 80px）/ `compact`（仅图标 38px），设置项接入 EditorGroupsSection。
- 空间不足时 sticky 区降级自然滚动（`disable-sticky-tabs`），不裁切。
- 模型：`useEditorGroups.ts` 增加 `stickyTabIds: string[]` 与 stickTab/unstickTab/moveStickyBoundary；关闭 sticky tab 时 sticky 索引回收。

### B2.3 多选编辑器（G11）

**行为规范**（锚点 `editorGroupModel.ts:206-210`、`multiEditorTabsControl.ts:1000-1095`）：
- Ctrl/Cmd+左键：切换选中态；Shift+左键：范围选（anchor 到当前点击）。
- `selection` 数组首位 = active editor；MOUSE_UP 无修饰键时清除多选。
- 多选支持的操作：批量关闭（tab 菜单 Close Selected / 中键）、批量拖拽移动（drag 影像 `文件名 +N`）、批量 pin。
- 多选态视觉：顶条高亮（`TAB_SELECTED_BORDER_TOP`）。
- 模型：`useEditorGroups.ts` 增加 `selectedTabIds: string[]`（per group）+ setSelection/toggleSelection/rangeSelection/clearSelection。

### B2.4 布局持久化扩展字段（G2）

`editorLayoutStorage.ts` `SavedEditorLayout` 扩展为 version 2：

```ts
/** 编辑器布局持久化 v2 */
export interface SavedEditorLayout {
  /** 版本号：2 = 含 preview/pinned/locked/sticky 字段 */
  version: 2;
  /** 网格树 */
  grid: ISerializedGrid;
  /** 活动组 id */
  activeGroupId: string;
  /** 组状态 */
  groups: SavedEditorGroup[];
}

/** 组持久化条目 */
export interface SavedEditorGroup {
  id: string;
  tabIds: string[];
  activeTabId: string | null;
  mru: string[];
  /** v2 新增：preview tab */
  previewTabId: string | null;
  /** v2 新增：pinned 集合 */
  pinnedTabIds: string[];
  /** v2 新增：sticky 有序集合 */
  stickyTabIds: string[];
  /** v2 新增：锁定态 */
  locked: boolean;
}
```

- 迁移函数 `migrateLayoutV1ToV2`（TDD）：v1 数据补默认值恢复；`sanitizeSavedLayout` 同步校验新字段（sticky ⊆ pinned ∪ tabIds、preview ∈ tabIds 等）。
- 与 C 域 tab 设置项共用此迁移函数。

### B2.5 组交互补齐

锚点 `editorGroupView.ts:400-424`、`editor.contribution.ts:354-368`：
- 空组**双击**新建文件（现状：无）。
- 空组**中键**关闭组（现状：无）。
- 空组右键菜单对齐 `EmptyEditorGroupContext`：Split Up/Down/Left/Right、Lock Group、Close。
- tab 栏空白区右键菜单对齐 `EditorTabsBarContext`（归 C 域实现，菜单注册归本域定型）。

## B3. 文件清单

| 文件 | 动作 |
|---|---|
| `components/editor/groups/EditorDropOverlay.tsx` | 新增 |
| `hooks/useEditorGroups.ts` | 修改：sticky/多选模型 |
| `components/editor/groups/useEditorGroupDrag.ts` | 新增：拖拽命中→overlay 状态投影（纯函数 TDD） |
| `utils/editorGroupDragZones.ts` | 新增：命中矩阵纯函数（overlay 区块枚举：up/down/left/right/center/move） |
| `editorLayoutStorage.ts` | 修改：v2 字段 + 迁移 |
| `EditorGroupView.tsx` | 修改：overlay 挂载、空组双击/中键/右键 |
| `EditorTabContextMenu.tsx` | 修改：sticky 菜单项、Close Selected |
| `components/editor/EditorGroupsSection.tsx` | 修改：pinnedTabSizing 设置项 |
| `src/renderer/packages/ide/src/styles/Color.ts` | 修改：overlay 令牌 |

## B4. 验收清单（全部要求附行为对照记录，见 00 §4.2）

- [ ] **行为对照**：官方 VS Code 执行同一操作序列（拖 tab 四方向/Alt 反转/stick/多选/空组交互/刷新恢复），与 yuna 结果逐条比对一致。
- [ ] 拖 tab 到组内四方向出现半透明方位块，中央为移动；Alt 按住反转拆分/移动语义；dragleave/释放后 overlay 必然消失。
- [ ] tab 可 stick/unstick；钉住区滚动时固定可见且带分界线；拖普通 tab 进钉住区自动 stick；三种 pinnedTabSizing 生效（38/80px 原值）。
- [ ] Ctrl 多选/Shift 范围选；多选拖拽整体移动（影像 `文件名 +N`）；多选批量关闭；MOUSE_UP 清除多选。
- [ ] 空组双击新建、中键关闭、右键菜单对齐（菜单文案与官方一致）。
- [ ] 刷新后 preview/pinned/sticky/locked 状态完整恢复；v1 旧数据迁移不丢布局；不可序列化编辑器 sticky 降级规则生效。
- [ ] 明暗双主题 overlay/分界线视觉核对；typecheck/lint/jest 全绿；行为对照记录归档到 `feat-ide-ext-editor-groups-parity-behavior-report.md`。
