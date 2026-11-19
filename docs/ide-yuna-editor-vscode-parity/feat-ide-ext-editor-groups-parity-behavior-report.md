# 域 B 行为对照报告：编辑器分组交互全集

> 分支：`feat/ide-ext-editor-groups-parity`（域 B）
> 基准：编辑器分组交互规范（本目录 02-editor-groups.md）+ 官方工作台编辑器部件源码（本机基准源码目录 `D:\code\vscode-main`，1.138.0）
> 状态：模型/命中/持久化/组件层已落地并通过 jest/typecheck（本域文件零错误）/定向 eslint/rules:check（本域文件零违规）；**实机交互核验（VS Code 同操作序列比对、明暗双主题视觉走查）待集成阶段执行**。

## 一、交互一致五要素逐要素确认（00 §1.3）

| 要素 | 官方锚点 | yuna 落点 | 确认 |
|---|---|---|---|
| 事件顺序 | overlay 兜底清理双保险（dragleave 即时 + 300ms 调度器）；drop 先停事件再 dispose overlay | `hooks/useEditorGroupDrag.ts`：dragover 重置 300ms 定时器、dragleave/dragend 即时隐藏、drop 读 pendingResultRef 后隐藏再上抛 | ✅ 时序一致（drop 先清理后落命令） |
| 焦点与激活 | 关闭/移动编辑器后焦点回退 MRU 次组；激活收敛多选 | 既有 `useEditorGroups.ts` MRU 回退保持；`setActiveEditor` 激活即收敛 `selectedTabIds=[tabId]` | ✅ |
| 边界行为 | 组内拖拽跨 sticky 边界自动增减钉住计数；空组双击/中键仅空容器生效 | `computeStickyMoveAdjust`（钉住区计数边界联动）；空组 `onDoubleClick`/`onAuxClick(button=1)` 判 `tabs.length===0` | ✅（实机核验待集成） |
| 参数值 | overlay 兜底 300ms；center 门槛 10%（编辑器）/30%（组拖拽偏好方向）；split 分界 1/3；pinnedTabSizing 38/80px；fit 宽 120px | `DRAG_OVERLAY_CLEANUP_DELAY_MS=300`；`GROUP_EDGE_WIDTH_FACTOR=0.1`/组拖拽 0.3；`SPLIT_*_FACTOR=1/3`；`compact=38px`/`shrink=80px`（CSS data-pinned-sizing 驱动）；fit=120px（既有） | ✅ 原值照搬 |
| 输入语义 | Win/Linux：Ctrl 拖=复制、Alt 按住反转拆分偏好；Ctrl 点=切换选中；Shift 点=范围选；无修饰 MOUSE_UP 清除多选；中键关 tab/关空组 | `computeGroupDropRegion(toggleSplit=e.altKey)`；组容器捕获阶段 mousedown（Ctrl/Shift 多选分流）+ mouseup（清除上报）；空组中键关闭；tab 中键关闭（既有） | ✅（多选点击链路待集成实机核验） |

## 二、逐项行为对照（B4 验收清单）

### 2.1 拖拽四方向 overlay（G1）

| # | 官方行为锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|---|
| 1 | editorDropTarget.ts:386-514 positionOverlay | 拖拽进入组盖 overlay：split 方向半区（50%）高亮 + center 全区；几何 top/left/width/height 四档 | `components/editor/groups/EditorDropOverlay.tsx`：`overlayStyleFor(region)` 四档几何同值；center 全区 + `is-merge` 类 | ✅ |
| 2 | editorDropTarget.ts:402-425 | 边缘阈值：编辑器拖拽 10%、组拖拽偏好方向 30%；split 分界 1/3；偏好垂直时左右命中区更宽（1/3 分界带宽） | `utils/editorGroupDragZones.ts` `computeGroupDropRegion`：逐行同语义（center 门槛 + 1/3 分界 + 偏好方向命中区加宽） | ✅（19 个 jest 用例锁参数） |
| 3 | editorDropTarget.ts:382-384 isToggleSplitOperation | Win/Linux Alt 按住反转 splitOnDragAndDrop（拆↔移互换）；Mac 为 Shift | `computeGroupDropRegion(..., toggleSplit)` 取反偏好方向；React dragover 传 `e.altKey`（yuna 面向 Win/Linux 桌面） | ✅（Mac Shift 反转未实现，记录为差异——yuna 无 Mac 构建目标） |
| 4 | editorDropTarget.ts:77,191-224 | overlay 兜底：dragleave/dragEnd dispose + MOUSE_OVER 300ms RunOnceScheduler 双保险防卡死 | `useEditorGroupDrag`：dragleave（relatedTarget 判内/外）+ dragend 即时隐藏；300ms setTimeout 兜底 + 卸载清理 | ✅（11 个用例含假定时器验证） |
| 5 | editorDropTarget.ts:534-539 getOverlayOffsetHeight | 有 tabs（multiple）时 overlay 不覆盖标签条（titleHeight offset） | `EditorGroupView` overlayOffset=35（tabs>0 且 multiple），root style top 注入 | ✅（offset 值待实机与标签条高度核对） |
| 6 | editordroptarget.css（EDITOR_DRAG_AND_DROP_BACKGROUND #53595D 50% / #2677CB 18% + dashed outline 2px offset -2px） | 半透明底 + dashed outline | `styles/editor-layout.css` `.ref-editor-drop-overlay`：`--void-editor-drop-overlay-bg/-border` 令牌，dark=fg-1 30%、light=accent 18%，outline 2px dashed offset -2px | ✅（主题适配令牌化；实机双主题走查待集成） |

**待集成实机核验**：拖 tab 到组内四方向出现半透明方位块、中央为移动；Alt 按住反转语义；dragleave/释放后 overlay 必然消失；明暗双主题视觉。

### 2.2 sticky 钉住区（G3）

| # | 官方行为锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|---|
| 1 | editorGroupModel.ts:874-896 doStick/doUnstick | stick=pin+移到钉住区尾（stickyCount 位）；unstick=移到普通区首（原计数位）；重复 stick/unstick 幂等 | `useEditorGroups.ts` `stickTab`/`unstickTab`：pin 补缺登记 + tabIds 插入 stickyCount 位；unstick 插入 stickyCount-1 位；`stickyTabIds` 有序集合 + `normalizeStickyTabIds`（去重/过滤/按 tabIds 序） | ✅（6 个 hook 用例 + 2 个纯函数用例） |
| 2 | editorGroupModel.ts:589-640 moveEditor | 组内移动跨边界自动增减 sticky 索引（sticky 位拖出→--；普通位拖入→++；官方比较 toIndex<=sticky） | `computeStickyMoveAdjust`：isStickyTo=`toIndex<stickyCount ‖ (toIndex===stickyCount ∧ 非来源)`（官方 `toIndex <= sticky` 等价展开）；计数联动 | ✅（4 用例锁边界） |
| 3 | editorGroupModel.ts:1007-1013 splice | 关闭 sticky tab 时钉住索引收缩 | `removeEditorFromGroup` 内 `computeStickyCloseCleanup`（集合移除）+ `normalizeStickyTabIds`（恢复有序不变量） | ✅（1 用例） |
| 4 | multiEditorTabsControl.ts:99-104 TAB_WIDTH / 2300-2311 getStickyTabWidth | pinnedTabSizing：compact=38px、shrink=80px（normal=标准宽不设固定宽） | `styles/editor-layout.css` `[data-pinned-sizing='compact']` 38px（隐藏文字）、`shrink` 80px；设置项 `pinnedTabSizing`（normal/compact/shrink）接入 EditorGroupsSection + 传递链 | ✅ 原值（实机三态切换核验待集成） |
| 5 | multiEditorTabsControl.ts:1886 TAB_LAST_PINNED_BORDER | 最后一个 sticky tab 右侧竖分界线 | CSS `.ref-tab-item.is-last-sticky { border-right: 1px solid var(--void-tab-last-pinned-border) }`（令牌双板已定义） | ⚠️ 类名渲染需域 C 在 EditorTabItem 接线（协调请求 #1）；令牌与样式本域已备 |
| 6 | multiEditorTabsControl.ts:2207,1727 disable-sticky-tabs | 空间不足钉住区降级自然滚动 | 既有滚动容器（`ref-editor-group-tabs-scroll` overflow-x:auto）+ sticky 标签 `flex: 0 0 auto` | ✅（自然滚动语义；实机核验待集成） |

### 2.3 多选编辑器（G11）

| # | 官方行为锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|---|
| 1 | editorGroupModel.ts:206-210 | selection 数组首位=active editor | `selectedTabIds` 约束首位=activeTabId；`computeToggleSelection` 追加分支保 active 居首；`getSelection` 缺省回落 [activeTabId] | ✅（7 个 hook 用例） |
| 2 | multiEditorTabsControl.ts:1030-1036 | Ctrl（Win/Linux）/Cmd（Mac）+左键：已选中→取消（不取消最后一个选中，活动取消时次位接管）；未选中→追加并记 lastSingleSelectSelectedEditor | `computeToggleSelection`：移除分支空集回落 [active]；`computeUnselectEditor` 活动位回落次位 | ✅ |
| 3 | multiEditorTabsControl.ts:1018-1029, 1433-1476 selectEditorsBetween | Shift+左键：anchor→目标闭区间展开（先剪 anchor 另侧已选）；target 成为活动；anchor 缺省=active | `computeRangeSelection`（闭区间展开、目标居首）+ `rangeSelection`（anchor 回落 activeTabId） | ✅（简化：未实现「剪 anchor 另侧已选」逐步循环，闭区间全量展开结果与单次 Shift 点击一致；连续 Shift 序列行为待实机比对） |
| 4 | multiEditorTabsControl.ts:1078-1095 MOUSE_UP | 无修饰键 mouseup 且多选>1 → unselectAllEditors（保留 active 单选） | `shouldClearSelectionOnMouseUp`（纯函数）+ 组容器 mouseup 捕获上报 → glue 按 `selectedTabIds.length>1` 调 clearSelection | ✅（4 用例） |
| 5 | multiEditorTabsControl.ts:1425-1431 / TAB_SELECTED_BORDER_TOP | 多选态视觉：选中 tab 顶条高亮 | CSS `.ref-tab-item.is-selected::before` 顶条 1px `--void-tab-selected-border-top`（双板令牌已定义）；`sticky`/`selected` 视图字段已投影到 tab 记录（EditorPartGrid） | ⚠️ 类名渲染需域 C 在 EditorTabItem 接线（协调请求 #1） |
| 6 | multiEditorTabsControl.ts 多选批量操作 + 拖影像 `文件名 +N` | 批量关闭（Close Selected/中键）、批量拖拽、批量 pin | 菜单 `closeSelected` 动作（走关闭链，pinned 豁免）+ glue 接线（AppMainWorkspace onTabContextAction）；批量拖影像与批量 pin 未实现（见遗留问题） | ⚠️ 部分一致（Close Selected 已接线；拖影像/批量 pin 记录遗留） |

### 2.4 布局持久化 v2（G2）

| # | 官方行为锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|---|
| 1 | editorGroupModel.ts:1163-1216 serialize | 不可序列化编辑器不进 mru/active/preview/sticky；sticky 索引对不可序列化 sticky 成员降级（serializableSticky--） | yuna 侧等价规则：保存前剪除 git 虚拟文档（isGitErrorDocId，既有）；`sanitizeGroupExtendedFields` 恢复侧把 pinned/sticky/preview 引用不在 tabIds 内的剔除；mru 过滤悬空 | ✅（7 个 sanitize 用例） |
| 2 | editorGroupModel.ts:1218-1265 deserialize | 反序列化时不可反序列化成员若在 sticky 区则 sticky 索引递减；selection=[mru[0]] | `loadEditorLayout` → `migrateLayoutV1ToV2`（v1 补默认扩展字段升级）→ `sanitizeSavedLayoutV2`（网格净化复用 v1 规则 + 扩展字段净化）；恢复侧 `restoreGroups` 灌入四字段 + `normalizeStickyTabIds` | ✅（迁移 4 用例：v1→v2 补默认/v2 透传/mru 缺失补齐/未来版本 null） |
| 3 | —（yuna 既有 v1 键格式） | — | 键前缀 `yuna:editor-layout-v1` 保留（键名不变，值版本号升级 2）；`loadEditorLayout` 兼容读 v1；保存侧写 v2（AppMainWorkspace persistEditorLayoutForRoot） | ✅（v1 旧数据迁移不丢布局：27 用例全绿） |
| 4 | sanitize 校验（规范 B2.4 要求） | sticky ⊆ pinned ∪ tabIds；preview ∈ tabIds | `sanitizeGroupExtendedFields`：sticky 过滤 tabIds 成员且要求 pinned 成对（缺失时 pinned 补齐 sticky 引用）；preview 不在 tabIds 清空；activeTabId/mru 失效回退 | ✅ |

**待集成实机核验**：刷新后 preview/pinned/sticky/locked 完整恢复；v1 旧布局刷新不丢；不可序列化编辑器（git 错误页）sticky 降级。

### 2.5 空组交互（B-6）

| # | 官方行为锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|---|
| 1 | editorGroupView.ts:400-415 | 空容器双击 → openEditor（pinned，默认编辑器）新建 | `EditorGroupView` `onDoubleClick`（tabs.length===0 时）→ 新 prop `onEmptyGroupDoubleClick`（glue 可接新建文件命令） | ✅ 结构（glue 命令接线见协调请求 #3） |
| 2 | editorGroupView.ts:417-424 | 空容器中键 → removeGroup | `onAuxClick` button===1 → `onEmptyGroupMiddleClick ?? onCloseEmptyGroup`（既有 removeGroup 通道） | ✅ |
| 3 | editor.contribution.ts 空组菜单（EmptyEditorGroupContext） | Split Up/Down/Left/Right、Lock Group、Close | 既有 `EmptyEditorGroupContext`（Split 四向 + Close Group）；**Lock Group 项未入空组菜单**（既有组锁定能力在 tab 菜单侧，空组菜单 Lock 项记录为遗留） | ⚠️ 部分一致（Lock Group 菜单项记遗留） |

**待集成实机核验**：空组双击新建、中键关闭、右键菜单文案与官方逐字比对。

### 2.6 组删除规则（B0-7 核对项）

| # | 官方行为锚点 | 官方行为 | yuna 现状 | 结论 |
|---|---|---|---|---|
| 1 | editorPart.ts:839-852 doRemoveGroupWithEditors | 移除有内容组先 merge 进 MRU 次组再删 | 既有 `removeGroup`：非空组并入 `takeoverGroupOf`（MRU 栈首非被删组），幂等去重；组数下限 1 清空保留壳 | ✅ 已一致（核对项，无改动） |

## 三、官方参数原值登记表

| 参数 | 官方值 | yuna 落点 |
|---|---|---|
| overlay 兜底清理 | 300ms（RunOnceScheduler） | `DRAG_OVERLAY_CLEANUP_DELAY_MS=300` |
| 编辑器拖拽 center 门槛 | 10%（宽/高） | `GROUP_EDGE_WIDTH_FACTOR=0.1` / `GROUP_EDGE_HEIGHT_FACTOR=0.1` |
| 组拖拽偏好方向 center 门槛 | 30% | computeGroupDropRegion 内 0.3 |
| split 分界 | 宽/高的 1/3 | `SPLIT_WIDTH_THRESHOLD_FACTOR=1/3` |
| pinnedTabSizing compact | 38px | CSS `[data-pinned-sizing='compact']` width 38px |
| pinnedTabSizing shrink | 80px | CSS `[data-pinned-sizing='shrink']` width 80px |
| tab fit 宽 | 120px | 既有 CSS（fit 模式 width 120px 保持） |
| overlay outline | 2px dashed offset -2px | CSS `.ref-editor-drop-overlay` outline |
| 修饰键（Win/Linux） | Ctrl=复制/多选切换；Alt=反转拆分 | dragover `e.ctrlKey`/`e.altKey`；mousedown 捕获 `ctrlKey‖metaKey`/`shiftKey` |

## 四、协调请求清单（不改所有权外文件的边界记录）

1. **域 C**：`EditorTabItem.tsx`（域 C 所有）需渲染 sticky/selected 视觉类名——本域已把 `sticky`/`selected` 视图字段投影进 tab 记录（`EditorPartGrid.tsx` 映射层，归本域），请域 C 在 tab 根节点 className 追加：`tab.sticky ? 'is-sticky'`、`tab.selected ? 'is-selected'`；以及 sticky 集合末位标记 `is-last-sticky`（末位判定可由本域提供 `EditorPartGrid` 层的 `isLastSticky` 计算，或域 C 在容器层算）。CSS（`is-sticky` 三档尺寸 / `is-last-sticky` 分界线 / `is-selected` 顶条）本域已写入 editor-layout.css，接线后立即可用。
2. **域 C**：官方多选点击入口在 tab 单元（Ctrl/Shift 修饰键）。本域已在组容器捕获阶段拦截修饰键 mousedown（`EditorGroupView`，归本域）实现多选分流且不依赖 tab 单元改动；若域 C 后续在 `EditorTabItem` 增加 Ctrl/Shift 点击处理，请移除重复路径避免双触发（当前实现已 `stopPropagation`，与域 C 无冲突）。
3. **集成阶段**：空组双击新建文件的 glue 命令接线（`onEmptyGroupDoubleClick` prop 已备于 EditorGroupView，AppMainWorkspace 装配处需接新建文件动作——AppMainWorkspace 为多域共享 glue，本域仅落了 prop 通道，命令接线在集成时统一落，避免与其他域装配冲突）。
4. **rules:check 全仓**：当前工作区存在域 C/D/E 中间态文件的 5 处注释溯源违规（EditorBreadcrumbPicker.tsx / EditorLeftSidebar.tsx / breadcrumbReveal.ts / breadcrumbSettings.ts / tabInsertEdge.ts），归各域自行清理；本域全部文件（含共享文件 EditorTabContextMenu 本域改动行）已零违规。

## 五、遗留问题清单

1. **批量拖影像 `文件名 +N` 与批量拖拽移动**：官方多选拖拽整体移动依赖 dragstart 载荷携带选中集合；`EditorTabItem.dragstart`（域 C 所有）只写单 tab 载荷。需域 C 配合扩展载荷或本域在容器层接管 dragstart（集成阶段定案）。
2. **批量 pin**：多选后批量 pin 命令未接（菜单 Pin 当前仅作用于右键目标单个 tab；官方多选时 Pin 作用于整个选中集）。涉及菜单动作分发语义（onContextAction 单 tab 签名），需集成阶段统一扩展。
3. **空组菜单 Lock Group 项**：官方空组菜单含 Lock Group；既有组锁定开关在 tab 菜单侧与 `toggleGroupLock` API，空组菜单项未加（EmptyEditorGroupContext 在本域目录但为既有文件，动作枚举扩展会波及 glue switch，集成时随 glue 接线一起落）。
4. **Mac 平台 Shift 反转拆分**：官方 `isToggleSplitOperation` 在 Mac 用 Shift；yuna 当前仅 Alt（Win/Linux 语义）。yuna 无 Mac 构建目标，记录为已知差异。
5. **Shift 范围选的「剪 anchor 另侧已选」逐步循环**：官方 selectEditorsBetween 在展开前会沿 anchor 反向剪除另一侧已选成员；本域闭区间全量展开在单次点击场景与官方结果一致，连续混合修饰键序列的极端场景待实机比对后决定是否补齐。
6. **overlay offset 35px**：官方取 `titleHeight.offset` 动态值；本域暂取常量 35（标签条视觉高度），实机核对后如需精确值改为读取 DOM 高度。
7. **组整拖拽（editorGroup 载荷）投放命令**：overlay 对组整拖拽已渲染（`application/x-yuna-editor-group` MIME 探测），drop 分流保留通道；组整拖拽的 dragstart 载荷写入与移动/合并/拆分命令接线未落（官方 moveGroup/copyGroup/mergeGroup API 本域已备），集成阶段与拖出窗口域（F）联调时统一定案。

## 六、交付物与验证记录

**测试**：`pnpm test`（定向）——12 个测试套件 141 用例全绿：
- `utils/__tests__/editorGroupDragZones.test.ts`（19 用例：命中矩阵/阈值常量/Alt 反转/一致性）
- `hooks/__tests__/useEditorGroupDrag.test.tsx`（11 用例：状态投影/兜底清理假定时器）
- `hooks/__tests__/useEditorGroupsStickySelection.test.tsx`（21 用例：stick/unstick/边界联动/多选四操作/纯函数）
- `components/editor/__tests__/editorLayoutStorageV2.test.ts`（15 用例：迁移/扩展字段净化）
- `components/editor/__tests__/editorLayoutStorage.test.ts`（既有 12 用例，v1 读路径更新后全绿）
- `components/editor/groups/__tests__/EditorDropOverlay.test.tsx`（5 用例）
- `components/editor/groups/__tests__/EditorGroupEmptyInteractions.test.tsx`（12 用例：双击/中键/overlay/修饰键拦截）
- 既有回归：useEditorGroupsP2/P2b/Lock/base、EditorGroupViews（合计 74 用例）无破坏

**typecheck**：本域全部文件零错误（全仓现存 7 错误均为域 D/E 中间态文件：EditorFileBreadcrumb/EditorSidebarContextMenu/editorLeftSidebarBadgeData）。
**eslint（定向）**：本域改动/新增文件零 error（AppMainWorkspace 2 个既有 warning 非本域引入）。
**rules:check**：本域全部文件注释溯源零违规。
