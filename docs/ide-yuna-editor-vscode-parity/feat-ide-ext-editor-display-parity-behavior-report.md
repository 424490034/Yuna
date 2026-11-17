# 行为对照报告：面包屑全集 + 活动栏 badge/交互 + 扩展视图 UI 对齐（域 D+E）

> 分支：`feat/ide-ext-editor-display-parity`（分支 4，任务 DE-1..DE-9）
> 基准：1.138.0 源码锚点（本仓 `D:\code\vscode-main`，只读参考）
> 结论：交互行为按锚点语义落地；实测项统一标注「待集成实机核验」（并行分支合并后统一跑 `pnpm run start:debug:ide` 逐条核验）。

## 一、交互一致五要素逐要素确认（00 §1.3）

| 要素 | 官方锚点 | 本域实现 | 一致性 |
|---|---|---|---|
| 1 事件顺序 | breadcrumbsControl.ts:424 update（光标→outline 定位→符号链） | `EditorFileBreadcrumb` 接 cursorLine → `resolveSymbolChain` → `projectBreadcrumbElements` 投影渲染；光标行变化为唯一触发输入 | ✅ 语义一致（待实机核验时序） |
| 2 焦点与激活语义 | paneCompositeBar.ts:796-833（active viewlet 再点行为） | `EditorLeftSidebar.activateView`：已激活再点收起（父级回调优先，缺省面板内折叠降级）、未激活切换 | ✅（父级 `onToggleSidebarCollapsed` 接线为协调项，见 §四） |
| 3 边界行为 | compositeBarActions.ts:653-655（pinned count>1 才允许隐藏） | `toggleSidebarHidden` 只剩一个可见视图时拒绝隐藏（纯函数 + 用例锁定） | ✅ |
| 4 参数值 | activityaction.css:158-170（badge 16px 高/9px 字号/600 字重/20px 圆角）；ViewContainerActivityAction.preventDoubleClickDelay=300 | `.ref-editor-sidebar-badge` 取 16px/9px/600/20px 原值；`PREVENT_DOUBLE_CLICK_DELAY_MS=300` 原值 | ✅ 参数值逐一对应 |
| 5 输入语义 | breadcrumbsControl.ts:729-744（Alt+点击 → SIDE_GROUP 侧边组）；breadcrumbs.ts:177-182（symbolPathSeparator 默认 '.'） | picker/路径段 Alt+点击 → `onOpenFileAside` 侧边组回调；符号段右键复制按 '.' 拼接 | ✅（侧边组回调接线为协调项） |

## 二、域 D：面包屑（规范 04）

| # | 官方行为锚点 | yuna 实现 | 对照结论 |
|---|---|---|---|
| D-1 | breadcrumbsModel.ts:93-121 getElements（filePath/symbolPath on/off/last） | `utils/breadcrumbReveal.ts` projectBreadcrumbElements（纯函数 + 21 用例） | ✅ 三态语义逐条对齐 |
| D-2 | breadcrumbsControl.ts:424 update reveal 跟随 | 符号链随 cursorLine 更新（`resolveSymbolChain` 既有纯函数沿用） | ✅ 静态链一致；outline provider 增强为域 A 集成项 |
| D-3 | breadcrumbsControl.ts:87-125（FileItem/OutlineItem 图标渲染）+ breadcrumbs.ts:166-170 icons 配置 | 首项文件图标（复用资源管理器 Seti/codicon 字模）+ 符号 kind 图标（10 类映射 `symbolKindCodicon`）；icons 开关生效 | ✅ |
| D-4 | breadcrumbsPicker.ts（树下钻 + 高亮输入） | `EditorBreadcrumbPicker` 升级：fuzzy 过滤输入框（复用 `fuzzyMatchRanges` 命中高亮）、条目图标、Alt+Enter 侧边打开、↑↓/Home/End/Enter 导航保留 | ✅ |
| D-5 | breadcrumbsControl.ts:729-744 revealAside | Alt+点击 picker 条目/文件段 → `onOpenFileAside(rel, line, rootKey)` | ✅ 回调语义一致；split 右开实现点为协调项 |
| D-6 | breadcrumbsControl.ts 右键（Copy Path / Copy Symbol Path '.'） | 文件段右键复制该段 rel；符号段右键复制符号链 '.' 拼接 | ✅ |
| D-7 | breadcrumbs.ts:120-340 配置 schema（默认 filePath/symbolPath=on、icons=true） | `utils/breadcrumbSettings.ts`（默认值逐一对应）+ `EditorDisplaySection` 三个设置控件（面包屑开关沿用既有 breadcrumbsEnabled） | ✅ 默认值一致 |
| D-8 | breadcrumbsControl.ts:237 HEIGHT=22 | `.ref-editor-breadcrumb-inner` min-height 22px + picker 输入/图标行样式 | ✅（常驻条视觉，待实机双主题核对） |

## 三、域 E：活动栏 + 扩展视图（规范 05）

| # | 官方行为锚点 | yuna 实现 | 对照结论 |
|---|---|---|---|
| E-1 | activityService.ts:77-138（badge 类型/生命周期）+ scm/activity.ts:128-135（NumberBadge 语义：0 不显示） | `utils/activityBadge.ts`：clampBadgeCount（负数/非有限数→0、上限夹取）+ aggregateActivityBadge（全 0 → null 隐藏；优先级 SCM > problems > extensions） | ✅ 语义一致（TDD 17 用例） |
| E-2 | scm/activity.ts:91-107（多仓 count 聚合） | `editorLeftSidebarBadgeData.ts`：主项目 changedPaths + 参考项目各根 changedPaths 求和 | ✅ |
| E-3 | activityaction.css badge 视觉 | `.ref-editor-sidebar-badge`（16px/9px/600/胶囊圆角，`--void-*` 令牌） | ✅ 尺寸原值 |
| E-4 | paneCompositeBar.ts:615-762（pinned/order 持久化 + compositeDragAndDrop） | `editorLeftSidebarOrder.ts`：normalizeSidebarOrder/reorderSidebarViews（localStorage 键 `yuna:editor-left-sidebar-order-v1`，单级存储简化）+ HTML5 DnD（自定义 MIME `application/x-yuna-sidebar-view`，前/后落点指示） | ✅ 排序/持久化语义一致（跨栏移动归 F 域 auxbar） |
| E-5 | paneCompositeBar.ts:157-199, 796-833（右键菜单 + 300ms 双击防抖 + toggle） | `EditorSidebarContextMenu`（隐藏/重置/全部显示）+ activateView 300ms 防抖 + 已激活再点收起 | ✅（父级折叠回调为协调项） |
| E-6 | extensionsList.ts:70-159 列表项模板 | `ExtensionsPaneParts` 重排：48px 图标 + 名称粗体 + 安装量/评分（缺数据降级隐藏）+ publisher/蓝勾 + 版本 + 描述单行截断 + hover 显操作列 + 禁用行半透明保留 + 72px 行高 | ✅ 结构 1:1（市场字段降级为「数据尽力」决策） |
| E-7 | extensionsActions.ts ManageExtensionAction | `ExtensionsManageMenu`：禁用/启用（崩溃态=重启）/卸载（内置隐藏）/复制扩展 ID/复制版本；`ScmContextMenu` 范式 | ✅ 菜单项与门禁一致（「安装另一版本」待市场版本列表接口，登记遗留） |
| E-8 | extensionsViewlet.ts:522-543 排序过滤 | `extensionsListCore.ts` parseExtensionsQuery（@installed/@sort: 语法）+ sortExtensionItems（installs/rating/publishedDate 降序、name 升序、缺字段排尾）+ 排序菜单（四项勾选态） | ✅ |
| E-9 | extensionEditor.ts:306-312 详情头部 | `ExtensionsPaneChrome` 详情头部：图标 + 名称粗体 + publisher/蓝勾 + 安装量/评分/下载量（降级隐藏）；back + install/uninstall 保留 | ✅ |
| E-10 | 角标数据源（SCM/问题/扩展） | SCM：`useAppShellGitFiles().gitChangedPaths` + referenceChangedPaths；问题：`useWorkspaceProblems().counts.error`；扩展：暂无待更新数据源（null → 角标隐藏降级） | ⚠️ SCM/问题已接线；扩展待更新待市场版本比对接口（遗留 R2） |

## 四、协调请求清单

1. **`EditorPane.tsx` / `AppMainWorkspace.tsx`（域 A/B/C 所有权）**：面包屑新交互需要两个接线点——
   - `onOpenFileAside`（Alt+点击侧边组打开）：在 `openFileAtLocation`（AppMainWorkspace.tsx:8395）旁按 `editorGroupsApi.addGroup(groupId, 'right', {})` 新建右组并落档，把回调传入 EditorPane → EditorFileBreadcrumb；未接线时 Alt 降级为主区打开（已实现，不阻塞）。
   - `onToggleSidebarCollapsed`（活动栏 toggle 整体显隐）：`toggleSidebarVisibility`（AppMainWorkspace.tsx:3935）沿 `useEditorSidebarProps` 传入；未接线时降级为面板内折叠（已实现，活动栏保留、面板隐藏，折叠态持久化键 `yuna:editor-left-sidebar-collapsed-v1` 已就绪）。
2. **`extMarketClient.ts`（主进程 aiRuntime/ide/extensions，所有权外）**：市场搜索响应 `toSearchItem`（extMarketClient.ts:175-194）目前只透传 6 字段；建议补 Open VSX 响应的 `files.icon`/`averageRating`/`verified`/`timestamp` 透传（渲染层 `ExtSearchItem` 已声明可选字段，补齐后 UI 字段自动点亮，无需改 UI）。
3. **扩展待更新角标数据源**：需「已装版本 vs 市场最新版本」比对通道（建议主进程在 `extensions:list` 时顺带探测或新增 `extensions:outdated` 动作）；补齐后在 `EditorLeftSidebar` badge 聚合处把 `extensionUpdates: null` 换成实际计数即可。
4. **`readExtensionFile` MIME**：本地图标经 `extensions:fileContent` base64 已可用；若后续要直接 `<img src=扩展目录路径>`，需要主进程注册 `GET /ide/extensions/file` 静态端点（当前未发现该端点，渲染层已用 data URL 方案绕开）。

## 五、遗留问题清单

| # | 项 | 状态 | 处理建议 |
|---|---|---|---|
| R1 | Alt 侧边组打开/活动栏 toggle 的父级接线 | 降级路径可用 | 集成阶段按 §四-1 接线后切主路径 |
| R2 | 扩展待更新角标 | 隐藏降级 | 按协调项 3 补数据源 |
| R3 | 「安装另一版本…」菜单项 | 未展示 | 需市场版本列表接口（`/api/:publisher/:name` 已有 detail 支持按版本查询，可在菜单打开时拉取版本列表后展示） |
| R4 | 符号 picker 树形下钻（官方 outline 树多级） | 现为全量平铺 + fuzzy | 符号数据源为 navigation tree 平铺结构；outline provider 多级树随域 A 桥增强 |
| R5 | Ctrl+Shift+. 键盘导航进入面包屑 | 未实现 | 需全局快捷键注册点（编辑器命令层，域 B/C 命令表协同），面包屑条目间左右导航/↓ 进浮层的浮层侧能力已就绪 |
| R6 | 明暗双主题实机核对 | 待集成实机核验 | 新增样式全部走 `--void-*` 令牌，无硬编码色值；合并后按 SOP 实机核对 |
| R7 | 市场字段（安装量/评分/蓝勾/图标） | UI 结构就绪、字段降级隐藏 | 待协调项 2 透传后自动点亮 |

## 六、实测项（待集成实机核验）

以下项需要与其他域合并后在 `pnpm run start:debug:ide` 实机逐条核验（SOP 见 docs/agent-debug.md）：

1. 光标在嵌套符号内移动 → 符号链逐级展开且当前符号高亮（D-2）。
2. 文件夹 picker 下钻 + fuzzy 过滤 + 图标；符号 picker kind 图标（D-4）。
3. Alt+点击在侧边组打开；右键复制路径/符号路径（D-5/D-6，依赖协调项 1 后全量可用）。
4. 面包屑开关关闭时编辑区高度回归；filePath/symbolPath/icons 三项设置生效（D-7/D-8）。
5. SCM 角标数字与 git 状态一致且实时刷新；问题角标随 markers 更新（E-1/E-2/E-10）。
6. 活动栏图标拖拽排序持久化（重启保持）；右键隐藏/重置生效；已激活再点收起、再点展开（E-4/E-5）。
7. 扩展列表 72px 行高与字段降级；齿轮菜单操作后行状态即时更新（免重载）（E-6/E-7）。
8. hover 才显操作列；禁用行半透明；无图标占位（E-6）。
9. 明暗双主题全部新 UI 核对（R6）。

## 七、门禁记录

| 门禁 | 结果 |
|---|---|
| jest（本域 8 套件 / 87 用例：breadcrumbReveal 21 + breadcrumbSymbols 23 + breadcrumbSettings 6 + activityBadge 10 + editorLeftSidebarOrder 16 + extensionsListCore 18 + EditorLeftSidebar.smoke 1 + editorSettingsSections 回归） | ✅ 全绿（--forceExit 规避 react-dom MESSAGEPORT 既有泄漏） |
| typecheck（typecheck:changed 全仓改动面） | ✅ 本域文件 0 错误（其余报错均在域 B/C 并行 WIP 文件 editorLayoutStorage/groupDropEvents/editorGroupDragZones，非本域改动） |
| eslint（本域 33 文件定向） | ✅ 0 报错 |
| rules:check（check-rules + dependency-placement + comment-sanitize） | ✅ 三段全过 |
