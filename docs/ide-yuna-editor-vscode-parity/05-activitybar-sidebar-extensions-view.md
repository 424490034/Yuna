# 域 E：活动栏 + 侧栏视图体系 + 扩展视图 UI

> 目标：左侧活动栏/侧边栏视图体系与扩展视图（extensions viewlet）UI 对齐 VS Code 1.138.0。
> VS Code 基准：`src/vs/workbench/browser/parts/activitybar/activitybarPart.ts`、`paneCompositeBar.ts`、`services/activity/browser/activityService.ts`、`contrib/extensions/browser/extensionsList.ts`、`extensionsViewlet.ts`。

## E0. 搬运映射表（官方 → yuna）

| # | 官方源（vscode-main，1.138.0） | 官方职责 | yuna 落点 | 策略 |
|---|---|---|---|---|
| 1 | `services/activity/browser/activityService.ts:77-138` badge 类型与 `showViewContainerActivity`；`contrib/scm/browser/activity.ts:128` NumberBadge 示例 | 角标语义 | `utils/activityBadge.ts`（数字角标聚合）+ EditorLeftSidebar 图标渲染 | 移植 |
| 2 | `paneCompositeBar.ts:615-762` pinned/order 三级存储；compositeDragAndDrop 重排 | 排序/持久化 | localStorage `yuna:editor-left-sidebar-order-v1` + HTML5 DnD 重排 | 移植（存储简化为单级） |
| 3 | `paneCompositeBar.ts:157-199, 796-833` 右键菜单 + iconClickBehavior 双击防抖 | 活动栏交互 | EditorLeftSidebar 右键/toggle（300ms 防抖对齐） | 移植 |
| 4 | `contrib/extensions/browser/extensionsList.ts:70-159` 列表项模板（行高 72px/图标/书签层/动作组） | 扩展列表 | `ExtensionsPaneParts.tsx` 重排（结构 1:1，缺数据字段降级隐藏） | 参考重写 |
| 5 | `extensionsActions.ts` ManageExtensionAction 齿轮菜单全项 | Manage 菜单 | `ExtensionsManageMenu.tsx`（禁用/启用/卸载/复制 ID/安装另一版本，文案 NLS 原文） | 参考重写 |
| 6 | `extensionsViewlet.ts:522-543` 搜索排序过滤菜单 | 排序过滤 | `ExtensionsPaneSections.tsx` 菜单 | 参考重写 |
| 7 | `extensionEditor.ts` 详情头部结构 | 详情头部 | 详情页头部补齐（图标/publisher/安装量/评分降级） | 参考重写 |

## E1. 现状对照

### E1.1 活动栏

| VS Code 能力 | yuna 现状 | 差距 |
|---|---|---|
| 视图容器图标列（explorer/search/scm/extensions…） | ✅ 5 视图 + 2 杂项 | 结构已对齐 |
| **badge 数字角标**（SCM 未提交数/问题错误数） | ❌ | 本域补 |
| 图标拖拽排序/跨侧栏移动 | ❌ | 本域补（排序纳入；跨栏移动归 F 域 auxbar 通用化） |
| 活动栏右键菜单（Move To/隐藏/重置） | ❌ | 本域补 |
| 点击已激活视图收起/聚焦切换 | ⚠️ 现状仅切换 | 补 iconClickBehavior |
| 底部 Settings/Account 图标组 | ⚠️ plugins 按钮代替 | 保持现状（自研口径） |

### E1.2 扩展视图列表项

| VS Code 要素 | yuna 现状 |
|---|---|
| 48px 图标 | ❌ |
| 名称粗体 + 描述单行截断 | ⚠️ |
| publisher + 蓝勾（verified） | ⚠️ 无蓝勾 |
| **安装量**（云图标+数字） | ❌ |
| **评分**（星形） | ❌ |
| **齿轮菜单**（禁用/卸载/安装另一版本/复制 ID） | ❌（现为按钮+垃圾桶） |
| 禁用行半透明 | ✅ |
| 安装进度条 / VSIX 拖放 / 详情页 | ✅（超出基线，保留） |
| 搜索框 + 排序过滤 | ⚠️ 有搜索，排序过滤菜单缺 |

**数据策略（已确认）**：UI 结构 1:1；市场 API 缺少的字段（安装量/评分/蓝勾）降级隐藏，本地已装条目全要素对齐。

## E2. 交付项

### E2.1 活动栏 badge（G13）

锚点 `activityService.ts:77-138`、`contrib/scm/browser/activity.ts:128`：
- badge 类型：数字角标（NumberBadge 语义）；位置：活动栏图标右上/右下圆点+数字（VS Code 官方为右下角圆形，直径 16px 内数字）。
- 数据源：
  - SCM：git status 未提交变更数（`useGitIntegration` 既有数据）。
  - 问题：markers 错误数（`lspDiagnosticsSink` 同源聚合）。
  - 扩展：待更新数（市场 API 有则显示）。
- 纯函数 `aggregateActivityBadge(view, data)` 放 `utils/`（TDD）。
- 视觉：`--void-badge-*` 令牌，明暗双色板。

### E2.2 活动栏交互（锚点 `paneCompositeBar.ts:615-833`）

- 图标拖拽排序：HTML5 DnD 重排 + 持久化（`editorLeftSidebarTypes` 扩展视图顺序字段，localStorage 键 `yuna:editor-left-sidebar-order-v1`）。
- 右键菜单：隐藏该视图 / 重置排序 / 全部显示。
- 已激活再点：收起侧栏（对齐 `iconClickBehavior='toggle'` 默认）；再点展开回该视图。
- 折叠状态持久化（键 `yuna:editor-left-sidebar-collapsed-v1`）。

### E2.3 扩展视图 UI 1:1（锚点 `extensionsList.ts:70-159`）

列表项结构（行高 72px）：
```
┌──────┬──────────────────────────────┬─────────┐
│ 图标 │ 名称（粗体）    [书签/徽标层] │ Update  │
│ 48px │ 安装量·评分（无数据降级隐藏） │ [齿轮⚙] │
│      │ publisher（蓝勾）· 版本      │         │
│      │ 描述（单行省略）              │         │
└──────┴──────────────────────────────┴─────────┘
```
- 图标：市场条目用 icon URL（`extension-icon` nodeServer 端点或清单 icon 字段）；本地条目读清单 icon 路径（经 `GET /ide/extensions/file`）。无图标用默认拼图占位。
- 齿轮菜单（Manage 菜单）：已装 → 禁用（工作区/全局）/ 启用 / 卸载 / 复制 ID / 打开扩展 VSIX 位置；市场条目 → 安装另一版本（有版本列表时）/ 安装。
- hover 时才显示操作列（对齐 `extensionViewState`）；禁用行 `.is-disabled` 半透明（已有，保留）。
- 排序/过滤菜单：安装量/评分/名称排序 + 已安装/全部过滤（`@` 分类过滤输入支持 `@installed`/`@sort:` 语法可选）。
- 齿轮菜单样式沿用 yuna `ref-mcp-server-*` / ThemeModal 范式（`--void-*` 令牌）。

### E2.4 扩展详情（对齐 extensionEditor 头部，轻量）

- 详情头部补：图标、publisher（蓝勾）、安装量/评分（降级隐藏）、版本。
- 现有 back + install/uninstall 结构保留。

## E3. 文件清单

| 文件 | 动作 |
|---|---|
| `components/sidebar/EditorLeftSidebar.tsx` | 修改：badge/拖拽排序/右键/toggle 行为 |
| `components/sidebar/editorLeftSidebarTypes.ts` | 修改：视图顺序/折叠/隐藏类型 |
| `components/extensions/ExtensionsPaneParts.tsx` | 修改：列表项结构重排 |
| `components/extensions/ExtensionsPaneSections.tsx` | 修改：排序过滤菜单 |
| `components/extensions/ExtensionsManageMenu.tsx` | 新增：齿轮菜单 |
| `components/extensions/extensionIcon.tsx` | 新增：图标加载（含降级占位） |
| `utils/activityBadge.ts` | 新增（TDD） |
| `hooks/useMarketSearch.ts` / `extensionsClient.ts` | 修改：icon/rating/installCount 字段透传（数据尽力） |
| `apis/`（nodeServer 扩展端点） | 修改：市场搜索响应透传 icon/rating/downloadCount（有则传） |

## E4. 验收清单（全部要求附行为对照记录，见 00 §4.2）

- [ ] **行为对照**：官方 VS Code 同数据场景（角标数值来源/排序持久化/齿轮菜单操作序列/hover 行为），与 yuna 逐条比对一致。
- [ ] SCM/问题角标数字与实际状态一致且实时刷新；扩展待更新角标（有数据时）显示。
- [ ] 活动栏图标拖拽排序持久化；右键隐藏/重置生效；已激活再点收起侧栏、再点展开（300ms 防抖）。
- [ ] 扩展列表项 72px 行高：图标/粗体名称/安装量/评分/蓝勾（有数据时）/publisher/描述截断 全对齐。
- [ ] 齿轮菜单全项可用（禁用/启用/卸载/复制 ID），操作后行状态即时更新（免重载）。
- [ ] hover 才显操作列；禁用行半透明；无图标条目占位图。
- [ ] 明暗双主题核对；typecheck/lint/jest 全绿；行为对照记录归档到 `feat-ide-ext-editor-display-parity-behavior-report.md`（与域 D 合并归档）。
