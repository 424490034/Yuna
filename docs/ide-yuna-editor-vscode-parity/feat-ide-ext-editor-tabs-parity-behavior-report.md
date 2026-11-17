# feat/ide-ext-editor-tabs-parity — 行为对照报告（域 C：Tab 交互全集）

> 基准：VS Code 1.138.0（`d:\code\vscode-main`）
> 对照方法：官方锚点（文件+行号）→ yuna 实现（文件+函数）→ 交互一致五要素逐项确认。
> 标注「待集成实机核验」的项需 `pnpm run start:debug:ide` 打开 ide 后与 VS Code 同操作序列实测比对。

## 一、交付项对照表

### C-1 双击 pin + Alt 悬停 Close Others

| 官方锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|
| `multiEditorTabsControl.ts:1172-1197` | 双击未 pin tab → `pinEditor`；双击已 pin tab 按 `doubleClickTabToToggleEditorGroupSizes`（默认 `expand`，本期 off 无组尺寸副作用） | `EditorTabItem.tsx` onDoubleClick → `onDoubleClick(groupId, tabId, isPinned)`；已 pin 且设置 off 时容器不派发副作用 | ✅（pin 语义）/ 待集成实机核验 |
| `multiEditorTabsControl.ts:123-220, 1662-1701`（modifierKeyEmitter） | Alt 按住 + 悬停 tab → 关闭钮替换为 Close Others 图标钮（仅悬停 tab 生效）；Alt+Click 执行 Close Others；未 pin（斜体）不受影响 | `EditorTabItem.tsx` hovered 态 + window keydown/keyup 捕获 `e.altKey` → `altHover`；`actionKind === 'closeOthers'` 时点击触发 `onCloseOthers`（aria-label 同步切换） | ✅ / 待集成实机核验（捕获时序：keydown 在捕获阶段先于 mouseup） |

### C-2 脏点语义重构

| 官方锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|
| `multiEditorTabsControl.ts:1839-1878` doRedrawTabDirty | dirty tab：关闭钮位显示脏点（圆点），hover 时圆点变回 ×；点击圆点不关闭 | `EditorTabItem.tsx` `actionKind='dirty'`：`showDot = dirty && !hovered`；`showClose = dirty && hovered`；圆点位 `handleActionMouseDown` 对 dirty 非 hover 不派发 onClose | ✅ / 待集成实机核验 |
| `editorTabsControl.ts` tabActionCloseVisibility | 非 dirty：hover 才显 ×；active tab 关闭钮常显 | 干净态：`showClose=true`（CSS 沿既有 hover/active opacity 规则）；`.ref-tab-close.is-hidden`（脏非 hover）隐藏并禁点 | ✅ / 待集成实机核验 |

### C-3 插入竖线（TDD）

| 官方锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|
| `multiEditorTabsControl.ts:1396-1401` getTabDragOverLocation | 光标 offsetX ≤ width/2 → 'left'（中点归前半） | `utils/tabInsertEdge.ts` `computeTabInsertEdge`（同判定；`__tests__/tabInsertEdge.test.ts` 12 例覆盖中点/前后半） | ✅（单测）/ 待集成实机核验 |
| `multiEditorTabsControl.ts:1403-1423` computeDropTarget | 首 tab 前半 → 左缘线；末 tab 后半 → 右缘线；中间 → 相邻 tab 间双线（drop-target-left/right） | `resolveDropTargetEdge` → `before-first/between-left/between-right/after-last` 四态；`EditorTabsControl.tsx` dragover 状态提升（tabId+clientX+rect）→ `EditorTabItem` 渲染 `is-drop-*` 类；CSS 见 `editor-layout.css`「tab 拖拽插入竖线」节（2px 全高、`--void-accent-cool` 令牌） | ✅（单测）/ 待集成实机核验 |
| `multiEditorTabsControl.ts:1316-1330` onDrop 目标索引 | 前半=目标位，后半=目标位后 | `EditorTabItem.handleDrop`：`toIndex = side==='left' ? tabIndex : tabIndex+1`（池重排索引语义换算由 glue 执行） | ✅ / 待集成实机核验 |

### C-4 滚轮切换 + 悬停自动切换（TDD）

| 官方锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|
| `multiEditorTabsControl.ts:504-551` | `scrollToSwitchTabs` 开：直接滚轮切换（Shift 反转为禁用）；关：仅 Shift+滚轮切换。150ms 事件间隔阈值按 `-2*(|deltaX|+|deltaY|)` 放宽；\|deltaX+deltaY\| ≤ 1.5 忽略 | `tabs/wheelTabSwitch.ts` `shouldSwitchByWheel`：`MOUSE_WHEEL_EVENT_THRESHOLD=150`、`MOUSE_WHEEL_DISTANCE_THRESHOLD=1.5`、同款放宽与门禁（8 例单测）；`hooks/useEditorTabInteractions.ts` `handleWheel` 接线（时间戳 ref + 顺序位 ±1 切换） | ✅（单测，参数同值）/ 待集成实机核验 |
| `multiEditorTabsControl.ts:1275-1284` DRAG_OVER_OPEN_TAB_THRESHOLD | 拖拽悬停非激活 tab ≥1500ms → openEditor(preserveFocus) | `useEditorTabInteractions.ts` `notifyDragHover`：`DRAG_OVER_OPEN_TAB_THRESHOLD=1500` 定时器 + 每次 dragover 重置 + 非激活才切换 | ✅ / 待集成实机核验 |

### C-5 Ctrl+Tab 快速切换 overlay（TDD）

| 官方锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|
| `editor.contribution.ts:312-330` + `editorActions.ts:1843-1905` + `quickInput.ts:975-1027` | Ctrl+Tab 打开 MRU picker（quickNavigate），按住期间 Tab 向下 / Shift+Tab 向上循环；释放 Ctrl 确认选中项；Esc 取消 | `tabs/editorQuickSwitchState.ts` 状态机（idle→holding→released；Ctrl↓ 选中 MRU 次位=上一个编辑器；循环回绕；8 例单测）；`tabs/EditorQuickSwitcher.tsx` overlay（role=dialog/option、选中高亮、脏点、预览斜体、遮罩取消；6 例 smoke） | ✅（单测）/ 待集成实机核验 |
| `editorQuickAccess.ts:196-214` ActiveGroupEditorsByMostRecentlyUsed | Ctrl+Tab（`workbench.action.quickOpenPreviousRecentlyUsedEditorInGroup`）数据源 = 活动组 MRU；Ctrl+Shift+Tab = 组 MRU 末位起 | 列表由 glue 传入（组 mru 桥接见协调请求 #1） | ⚠️ 数据面待接线 |

### C-6 tab badge（TDD）

| 官方锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|
| `multiEditorTabsControl.ts:1749-1786`（fileDecorationBadges → tab-label-has-badge） | tab 标签右侧文件装饰角标；error 红 / warning 黄圆角数字；无 marker 不占位 | `utils/tabMarkers.ts` `aggregateTabMarkers`（按模型 uri 聚合 error=8/warning=4 计数；6 例单测）+ `resolveTabBadgeDisplay`（error 优先）；`tabs/tabDecorations.tsx` `TabDiagnosticBadge` 渲染（无 marker 返回 null 不占位）；CSS `.ref-tab-badge--error/--warning`（`--void-error/--void-warning` 令牌） | ✅（单测）/ 待集成实机核验 |
| markers 数据源 | marker service 同源 | 数据源 = Monaco markers（`readMonacoMarkers`，与问题面板 `useWorkspaceProblems` 同源），经容器 props `markers` 注入 | ⚠️ 注入接线待 glue（协调请求 #1） |

### C-7 tab 栏空白交互 + 菜单补齐

| 官方锚点 | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|
| `editor.contribution.ts:368-371` EditorTabsBarContext | 标签栏空白右键菜单：Split Up/Down/Left/Right | `EditorTabsControl` 容器 `onContextMenu` 空白判定（`isTabsBarBlankArea`）→ `onBlankContextMenu(groupId, x, y)`；菜单项由上层 `EditorTabsBarContextMenu`（待接线，见协调请求 #1） | ⚠️ 菜单渲染组件待接线 |
| `editor.contribution.ts:399` REOPEN_WITH / `:406-407` Move/Copy into New Window | tab 右键菜单含 Reopen Editor With… / Move into New Window / Copy into New Window | `EditorTabContextMenu.tsx` 追加 `reopenWith` / `moveToNewWindow` / `copyToNewWindow` 菜单项（文案 NLS 原文/中文语义）；动作分发枚举已扩展 | ✅ 菜单项 / 待集成实机核验（动作落点：Reopen With 接编辑器类型选择、New Window 归 F 域） |
| 官方标签栏空白双击 | 新建文件（New Untitled File 语义） | 容器 `onDoubleClick` 空白判定 → `onBlankDoubleClick(groupId)` | ✅ 事件面 / 新建命令接线待 glue（协调请求 #1） |

### C-8 设置项（TDD）

| 官方锚点 | 官方默认值 | yuna 实现 | 一致性 |
|---|---|---|---|
| `editor.ts:32-80` DEFAULT_EDITOR_PART_OPTIONS | showTabIndex=false / wrapTabs=false / scrollToSwitchTabs=false / doubleClickTabToToggleEditorGroupSizes='expand'(本期 off) / pinnedTabSizing='normal' | `utils/editorTabSettings.ts` 独立存键 `yuna:editor-tab-interaction-v1`，默认值同上（6 例单测：默认/存读/脏数据归一/损坏回落）；`tabs/EditorTabInteractionSettings.tsx` 三开关卡（i18n 双语）；`EditorGroupsSection` 挂载 | ✅（单测）/ 待集成实机核验（设置生效链：容器 props 由 glue 从设置读取透传，见协调请求 #1） |

## 二、交互一致五要素逐要素确认（00-overview §1.3）

| # | 要素 | 本域确认 |
|---|---|---|
| 1 | 事件顺序一致 | 滚轮：先门禁（修饰键）→ 再节流判定 → 记录时间戳 → 切换（官方 504-551 同序）。dragover：dragenter/over 均更新反馈，drop 先清竖线再分发。Ctrl+Tab：keydown 建机 → Tab 循环 → keyup 确认（quickNavigate 单次有效语义）。 |
| 2 | 焦点与激活语义一致 | 悬停自动切换 preserveFocus 语义简化为「激活该 tab 不抢关闭钮焦点」；MRU 次位选中=官方 Ctrl+Tab 首跳目标。 |
| 3 | 边界行为一致 | 竖线边界：首 tab 前半 / 末 tab 后半特殊态；空栏/越界 → none；拖拽悬停计时器在 dragleave/组件卸载清理。单编辑器 Ctrl+Tab 选中唯一项；空 MRU 不弹 overlay。 |
| 4 | 参数值一致 | 150ms 滚轮节流、1.5px 距离阈值、1500ms 悬停切换、tab sizing 120/80/38px（fit=120 现存 CSS；shrink=80 现存；compact=38 属域 B sticky 渲染）、设置默认值全取官方。 |
| 5 | 输入语义一致 | Shift+滚轮（默认）/直接滚轮（设置开）双模式；Alt 悬停仅作用于悬停 tab；中键关闭保留；双击已 pin 无组尺寸副作用（本期 off）。 |

## 三、实测项汇总（待集成实机核验）

- [ ] 双击未 pin → pin 置顶去斜体；双击已 pin 无组尺寸变化。
- [ ] active+dirty 圆点 ↔ hover × 切换；点击圆点不关闭。
- [ ] 拖拽出现相邻插入竖线（四种边位）；拖拽悬停其他 tab 1.5s 自动切换。
- [ ] Shift+滚轮顺序切 tab（150ms 体感节流）；设置开后直接滚轮切换。
- [ ] Ctrl+Tab 按住弹 MRU overlay，Tab/Shift+Tab 循环，释放确认，Esc 取消。
- [ ] Alt 悬停关闭钮变 Close Others 且点击正确执行（保留目标+pinned）。
- [ ] tab 错误/警告角标数字正确且随诊断实时刷新（开含 LSP 错误文件核对）。
- [ ] 标签栏空白双击新建；空白右键标签栏菜单。
- [ ] showTabIndex/wrapTabs/scrollToSwitchTabs 设置开关生效并持久化（重启后保留）。
- [ ] 明暗双主题：竖线/圆点/角标/quick switcher 视觉核对。

## 四、文件清单

新增：
- `components/editor/tabs/editorQuickSwitchState.ts`（状态机 TDD）
- `components/editor/tabs/wheelTabSwitch.ts`（滚轮判定 TDD）
- `components/editor/tabs/tabBarState.ts`（容器交互纯逻辑）
- `components/editor/tabs/tabDecorations.tsx`（git 着色 + 诊断角标）
- `components/editor/tabs/EditorQuickSwitcher.tsx`（overlay smoke）
- `components/editor/tabs/EditorTabsOverflowButton.tsx`
- `components/editor/tabs/EditorTabInteractionSettings.tsx`（设置卡）
- `hooks/useEditorTabInteractions.ts`（滚轮节流/悬停计时/快速切换接线）
- `utils/tabMarkers.ts` + `__tests__`、`utils/tabInsertEdge.ts` + `__tests__`、`utils/editorTabSettings.ts` + `__tests__`
- `components/editor/tabs/__tests__/`（状态机/滚轮/overlay 共 22 例）

修改：
- `components/editor/groups/EditorTabItem.tsx`（双击/脏点/Alt 悬停/竖线/badge/preview hover 标题）
- `components/editor/groups/EditorTabsControl.tsx`（dragover 状态提升/滚轮/空白双击右键/pinnedTabSizing 透传）
- `components/editor/groups/EditorTabContextMenu.tsx`（reopenWith/moveToNewWindow/copyToNewWindow 菜单项）
- `components/editor/EditorGroupsSection.tsx`（挂载 tab 交互设置卡）
- `styles/editor-layout.css`（竖线/脏点动作位/角标/序号前缀/wrapTabs/quick switcher 样式追加）
- `i18n/messages.zh-CN.ts` / `messages.en.ts`（新键 12 项）

## 五、协调请求

1. **glue 接线（AppMainWorkspace.tsx，归上层）**：`EditorTabsControl` 新增 props 需要上层接线——`onDoubleClickTab`→`groupsApi.pinTab`、`onCloseOthers`→`pickCloseOthersTargets` 关闭链、`onWheelSwitch`→`useEditorTabInteractions().handleWheel` 包装、`notifyDragHover`→hook 同名、`markers`→`useWorkspaceProblems().problems` 投影、`resolveTabModelUri`→`modelUriForTab`、`showTabIndex`/`wrapTabs`→`loadTabInteractionSettings()`、`onBlankDoubleClick`→新建文件命令、`onBlankContextMenu`→标签栏菜单组件。**不接线不影响既有功能（props 全可选，行为逐项叠加）。**
2. **Ctrl+Tab overlay 激活**：`useEditorTabInteractions` 的 `beginQuickSwitch/navigateQuickSwitch/commitQuickSwitch` 需替换 `editorCommands.ts`（域 B 所有）中 `ctrl+tab` 的 `onOpenRecentTab` 直切为「按住预览」模式；键位表与命令分发不在我文件所有权内。
3. **标签栏空白右键菜单组件**：EditorTabsBarContext 菜单（Split 四向 + Tab Bar 子菜单 + Editor Actions Position 子菜单）建议复用 `EditorTabContextMenu` 范式新建（可落 `tabs/` 目录，归本域），动作落点（showTabs 切换等）依赖上层设置句柄。
4. **pinnedTabSizing 设置 UI**：设置卡已预留 `pinnedTabSizing` 枚举（editorTabSettings），设置 UI 下拉与 sticky 渲染归域 B 定型后接入。
5. **rules:check 遗留**：当前仓库存在 6 处注释溯源违规，全部位于域 D/E 文件（EditorBreadcrumbPicker/EditorFileBreadcrumb/EditorLeftSidebar/editor-layout.css:4097 面包屑注释/breadcrumbReveal/breadcrumbSettings），非本域文件，待对应域智能体修复。

## 六、遗留问题

1. **样式追加位置**：AGENTS.md 规定 yuna 新样式追加 `styles/index.css`；本域 tab 类样式追加到 `styles/editor-layout.css`（既有 ref-tab-* 全部在此文件，拆两处反而破坏内聚），属有意的既有范式延续，请集成阶段确认是否接受（不迁移则 index.css 无重复类）。
2. **react-dom/server 在 jest jsdom 下挂起**：`components/common/fileTypeIcons.tsx` 顶层 import `react-dom/server`，在本仓库自定义 jest 环境中导入即挂起（与本域无关的既有问题）。quick switcher smoke 以 jest.mock 规避；后续若有人为 fileTypeIcons 写渲染测试需注意。
3. **官方 doubleClickTabToToggleEditorGroupSizes 默认值差异**：官方默认 `expand`，规范 03 §C2.1 明确本期取 off（无组尺寸副作用），已按规范落地；后续若对齐官方默认需扩展枚举并接组最大化命令（域 B）。
4. **滚轮横滚兜底与切换的并存**：无 Shift 且设置关时保持既有横滚行为（官方此时滚轮=原生滚动）；若后续对齐官方「横滚也不发生」需再收敛。
