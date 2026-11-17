# Wave3 设计（文件序号 08）：TreeView 宿主 与 CustomEditor 最小闭环

> 目标：在不改动 `MainThreadTreeViews` / `MainThreadCustomEditors` 官方协议的前提下，为 yuna 补上「扩展 TreeView 可用」与「CustomTextEditor 可用」两条真实链路。
> 基准：monaco-vscode `37.3.3`（`node_modules/@codingame/monaco-vscode-*`）+ vscode-main `1.136.0`（`D:\code\vscode-main`）。
> 本文只做设计与施工清单，不含任何源代码改动。

---

## 0. 结论速览（先看这一节）

1. **TreeView 的真正卡点不是数据源，而是视图注册**：`MainThreadTreeViews.getTreeView()` 读的是 `Registry.as(Extensions.ViewsRegistry).getView(id).treeView`（`mainThreadTreeViews.js:219-222`），不是 `IViewsService.getViewWithId`。因此除现有 `registerIdeViewDescriptor` 外，必须把视图描述**同时**注册进官方 `Extensions.ViewsRegistry` 并挂上 `treeView` 实例。
2. **37.3.3 没有 views 扩展点**：官方 `contrib/views` 与 `viewsExtensionPoint` 不在集成包内，`contributes.views` / `contributes.viewsContainers` 不会被解析，`onView:` 隐式激活事件也不会生成。必须自建「贡献解析 + 注册 + 隐式激活事件补齐」。
3. **现有 `extViewsServiceOverride.ts` 已就绪但未接线**：它满足 `$reveal` 的 `openView` 语义，但 `extHostEntry.ts` 尚未 `...createExtViewsServiceOverride()`，且其 `registerIdeViewDescriptor` 不写官方注册表 → 本期补齐两处。
4. **CustomEditor 卡点是 webview 工作台服务语义**：`IdeWebviewPanelService.resolveWebview()` 目前是空实现（`webviewPanelService.ts:127-130`），`registerResolver()` 也只存不匹配；`CustomEditorInput.resolve()` 依赖它把 resolver 跑通，否则 `models.tryRetain` 断言失败。
5. **CustomTextEditor 的 dirty/save 依赖文本文件桥**：`CustomTextEditorModel` 只用 `ITextFileService`（`customTextEditorModel.js:84-98`）。现有 `extDocumentSaveBridge` 已有 `save`，但缺 `files.get`、`revert` 与「非 IDE tab 模型」的脏跟踪，且 `installIdeDocumentSaveWriter` 尚未在宿主装配。
6. **两条链路的硬依赖**：TreeView 依赖「IViewsService 接线 + 官方 ViewsRegistry 注册 + 宿主 focus/visibility 注册」；CustomEditor 依赖「Webview 宿主（并行任务）+ 文本文件桥补齐 + tab 池接入」。

---

## 1. 能力目标

### 1.1 TreeView 能力分级

| 级别 | 能力 | 本期 |
|---|---|---|
| L1 最小可用 | `createTreeView` / `registerTreeDataProvider` 生效；根节点加载；展开/折叠；`reveal`；`refresh`；`title/description/message/badge`；空态文案；宿主显隐事件 | ✅ MVP |
| L2 交互完整 | `canSelectMany` 多选；键盘导航（↑↓←→）；`showCollapseAllAction`；`tooltip`；`themeIcon` / `icon` / `iconDark`；`command` 点击；`highlights` | ✅ MVP 后半 |
| L3 树形高级 | `checkbox`（含级联）/ `manuallyManageCheckboxes`；`dragAndDropController`（`handleDrag/handleDrop`）；`resourceUri` 文件图标；`accessibilityInformation` | ⏭ 完整期 |
| L4 视图容器 | `contributes.viewsContainers`（activitybar / panel / secondarySidebar）三类落点；多视图堆叠；容器级 badge/actions | ✅ 容器 MVP（experience 见 §2.2） |

**明确不支持（本期）**：`viewsWelcome`、`TreeView.message` 中的 command link 按钮、`TreeViewDragAndDropController` 的跨窗口拖拽、树虚拟滚动（节点数 > 800 时先降级为「展开即渲染」，记录为性能债）。

### 1.2 TreeDataProvider 的关注点（官方语义）

- 数据源是 `ITreeViewDataProvider`（`views.d.ts:442-447`，37.3.3），由 `MainThreadTreeViews` 内部 `TreeViewDataProvider` 实现（`mainThreadTreeViews.js:294-405`）。
- 我们**只消费** `MainThreadTreeViews` 塞进 `viewer.dataProvider` 的实例，禁止自造 RPC/协议。
- `hasResolve`、`ResolvableTreeItem.resolve` 已由官方处理（`mainThreadTreeViews.js:300,383-385`），适配器只需在渲染前调用 `resolve()` 拿 tooltip/command。

### 1.3 CustomEditor 能力分级

| 级别 | 能力 | 本期 |
|---|---|---|
| C1 最小闭环 | `CustomTextEditorProvider` 打开 → iframe 渲染 → 扩展编辑 TextDocument → 脏点 → 保存 → `onDidSaveTextDocument` → 关闭（含脏确认） | ✅ MVP |
| C2 体验完整 | tab 标题/图标来自 webview；切 tab 保活；`Reopen With Text Editor`；多实例策略（`supportsMultipleEditorsPerDocument`） | ⏭ 完整期 |
| C3 全量 | `CustomEditorProvider`（`openCustomDocument` + backup + undo/redo）；diff 编辑器；`saveAs`；hot exit/序列化恢复 | ⏭ 不在本期 |
| — | WebviewView（`registerWebviewViewProvider`） | 由 webview 并行任务负责，本文只复用其容器 |

**`CustomTextEditorProvider` 与 `CustomEditorProvider` 的差异（官方）**

| 维度 | CustomTextEditor | CustomEditor |
|---|---|---|
| 文档模型 | 复用 `TextDocument`（`ExtHostDocuments.getDocument`） | 扩展自定义 `CustomDocument` |
| 主线程模型 | `CustomTextEditorModel`（文本模型引用） | `MainThreadCustomEditorModel`（editable/backup/undo-redo/workingCopy） |
| dirty 来源 | `ITextFileService.isDirty(resource)` | 模型自身 `pushEdit/changeContent/onDidChangeDirty` |
| 保存 | `ITextFileService.save(resource)` | `$onSave` 回扩展 |
| 多实例 | 由 capability `supportsMultipleEditorsPerDocument` 决定 | 同左 + 显式 option |
| 本期结论 | **做** | **不做**（仅保留接口位） |

---

## 2. 架构

### 2.1 现状与缺口（施工前必须知道）

| # | 现状 | 证据 | 影响 | 处理 |
|---|---|---|---|---|
| G1 | `MainThreadTreeViews` 已注册 | extensions-service-override 已编译导入 | 协议存在 | 直接消费 |
| G2 | 视图描述缺失 → `$registerTreeViewDataProvider` 报 "No view is registered with id" | `mainThreadTreeViews.js:56-70` | 扩展 TreeView 永远失败 | 注册官方 ViewsRegistry |
| G3 | `contributes.views` 未解析 | 37.3.3 无 `contrib/views`、无 `viewsExtensionPoint` | 没有视图描述、没有容器 | 自建解析 |
| G4 | `onView:` / `onCustomEditor:` 隐式激活事件不生成 | 官方由 `activationEventsGenerator` 生成（`viewsExtensionPoint.ts:262-271`、`customEditor/extensionPoint.ts:126-133`） | 扩展不激活，provider 永不注册 | 注册前 patch 清单 |
| G5 | `extViewsServiceOverride` 存在但未接线 | `extHostEntry.ts` 无引用 | `$reveal` 的 `openView` 走 missing-stub（`isViewVisible` 恒 false） | 接入 overrides |
| G6 | `ideViewHostBridge` 无宿主注册 | 全仓仅测试调用 `registerIdeViewHostHandlers` | focus/close/visibility 全是内部降级 | 新增宿主注册编排 |
| G7 | `IdeWebviewPanelService.resolveWebview` 空实现 | `webviewPanelService.ts:127-130` | CustomEditorInput 永不 resolve | 补官方 tryRevive/RevivalPool |
| G8 | `IWebviewService.createWebviewOverlay` 返回 `IdeWebviewElement`（无 claim/release/setAnchorElement） | `extWebviewServiceOverride.ts:87-90`、`webviewElement.ts` | `WebviewInput.claim` 运行时报错 | 加 overlay 适配器 |
| G9 | `ICustomEditorService` 为 missing-stub，`models` 直接 unsupported | `missing-services.js:4420-4452` | `CustomEditorInput.resolve()` 断言失败 | 覆盖服务 |
| G10 | `ITextFileService.files` 无 `get`、无 `revert` | `extDocumentSaveBridge.ts:130-188` | `CustomTextEditorModel` 构造 `TypeError` | 补齐桥面 |
| G11 | `installIdeDocumentSaveWriter` 生产未调用 | 全仓仅测试引用 | `ITextFileService.save` 直接 undefined | 宿主装配 |
| G12 | 扩展视图容器与 tab 池无动态挂点 | `editorLeftSidebarOrder.ts:10` 为固定 5 元联合；`PanelId` 固定 4 值（`panelRegistry.ts:27`） | 无法承载扩展容器 | 泛化 id 联合 |

### 2.2 TreeView 总体数据流

```
扩展清单 contributes.viewsContainers/views
        │  (注册阶段，扩展注册前)
        ▼
extViewContributions.ts  ← 纯函数：解析 + 校验 + 容器 id 归一 + 隐式激活事件
        │
        ├──► 官方 Extensions.ViewContainersRegistry.registerViewContainer(...)   // 仅登记，不渲染
        │
        └──► extViewRegistry.ts（模块单例 + 可订阅）
                 │
                 ├─ 为每个 tree 视图创建 IdeTreeViewAdapter（实现官方 ITreeView）
                 ├─ 官方 Extensions.ViewsRegistry.registerViews([{ ..., treeView }], container)
                 └─ registerIdeViewDescriptor({ id, container, title, view: adapter })  // IViewsService
                          │
                          ▼
       MainThreadTreeViews.$registerTreeViewDataProvider
                 │  viewer.dataProvider = TreeViewDataProvider（官方内部类）
                 ▼
       IdeTreeViewAdapter ──(store)──► React ExtViewContainerPanel / ExtTreeView
                 │                          │
                 │◄── 行点击/键盘/checkbox ──┘
                 ▼
      $setExpanded / $setSelectionAndFocus / $changeCheckboxState / $setVisible
```

**关键不变量**

1. 视图实例的生命周期由 `extViewRegistry` 拥有；扩展卸载时 `dispose()` 适配器并注销两级注册表。
2. 适配器在 UI 未挂载时也必须能 `refresh()/reveal()`（`MainThreadTreeViews` 会先调 `refresh` 再渲染），因此数据加载层（store）与 React 解耦。
3. 视图初始 `visible=false`；宿主面板真正显示时调用 `setVisibility(true)`，并触发 `onDidChangeVisibility` → `$setVisible`。
4. **官方 `IViewDescriptor` 必填 `ctorDescriptor`**（`views.d.ts:172-205`）：传入 `new SyncDescriptor(IdeViewPlaceholderPane)` 的占位类（实现 `id/focus/isVisible/isBodyVisible/setExpanded/getProgressIndicator`，全部空实现）。yuna 不挂载官方 `ViewPaneContainer` 部件，占位类不会被实例化；它只用于满足注册表类型与潜在的官方消费者。
5. `dataProvider.getChildrenBatch` 存在时优先批量取（官方 `doGetChildrenOrBatch`，`treeView.ts:1177-1182`）；单节点展开走 `getChildren`。批量结果必须按父索引回填到 store 索引表，避免句柄丢失导致 `reveal/expand` 失效。
6. **注册时序硬约束**：`$registerTreeViewDataProvider` 在 `extensionService.whenInstalledExtensionsRegistered()` 之后才执行（`mainThreadTreeViews.js:42`）。因此贡献解析 + 两级注册必须在 `registerWorkerExtension` / `registerDiskExtension` 内、`registerExtension`/`deltaExtensions` 返回前同步完成；禁止放到 `whenReady()` 或首个 React 渲染之后再注册，否则必然先触发 `No view is registered with id`。

### 2.3 IViewsService 交付路径（已有实现 + 本期补齐）

现有 `extViewsServiceOverride.ts` 已提供 `IdeViewsService`（`openView/closeView/isViewVisible/getViewWithId`）与模块级 `viewDescriptors`，可直接复用。本期只做两件事：

1. **接线**：`extHostEntry.ts` 的 `initialize({ ... })` 中加入 `...createExtViewsServiceOverride()`（服务键 `viewsService`）。
2. **双注册**：`registerIdeViewDescriptor` 同时写官方 `ViewsRegistry`（因 `mainThreadTreeViews.getTreeView` 走官方注册表）。
3. **兜底**：`IdeViewsService.openView` 在宿主未注册时仍记录可见并广播（现状已具备），保证 `$reveal` 的 `await` 不阻塞。

> 注意：不要改 `IdeViewsService.openView` 的返回值类型语义（`Promise<T|undefined>`）。`MainThreadTreeViews.$reveal` 只 `await` 后重新取 viewer，不消费返回值。

### 2.4 CustomEditor 总体数据流

```
扩展激活 onCustomEditor:<viewType>
        │  CustomTextEditorProvider 注册
        ▼
ExtHostCustomEditors ──$registerTextEditorProvider──► MainThreadCustomEditors
        │                                                   │
        │                          registerCustomEditorCapabilities → ICustomEditorService（我们的实现）
        │                          registerResolver(canResolve/resolveWebview) → IWebviewWorkbenchService（我们的包装）
        ▼
用户打开资源（openFileInTab 早期分支）
        │  extCustomEditorRuntime.open(resource, viewType)
        ▼
CustomEditorInput.create(instantiationService, init, group, options)
        │  └─ IWebviewService.createWebviewOverlay → IdeOverlayWebview（webview 并行任务 + 适配器）
        ▼
yuna tab 池插入 { id, filePath, customEditor:{ viewType } } → renderGroupPane 分支
        ▼
ExtCustomEditorPane：input.resolve()
        │  └─ LazilyResolvedWebviewEditorInput.resolve() → IWebviewWorkbenchService.resolveWebview()
        ▼
MainThreadCustomEditors resolver：
        ├─ URL → CustomTextEditorModel.create(ITextModelService，模型出现即进 ExtHostDocuments)
        ├─ models.add(resource, viewType, model)
        ├─ mainThreadWebviewPanels.addWebviewInput(handle, input)
        └─ $resolveCustomEditor → 扩展侧创建 WebviewPanel 并 setHtml
        ▼
iframe 渲染（WebviewHost）；扩展消息 ↔ postMessage；编辑经 workspace.applyEdit 落到文本模型
        ▼
dirty：文本模型内容变化 → extCustomEditorDirtyTracker → ITextFileService.setDirty
保存：Ctrl+S → input.save() → CustomTextEditorModel.saveCustomEditor → ITextFileService.save（桥）
关闭：脏确认 → 保存/丢弃（revert）→ input.dispose() → 注销模型/面板
```

**tab 池接入策略（最小侵入）**

- `EditorTab` 增加可选字段 `customEditor?: { viewType: string }`（仅标记，不存类实例，保证布局持久化可序列化）。
- 新增 `extCustomEditorRuntime.ts`（模块单例）：`tabId → CustomEditorInput` 映射 + 订阅 `onDidChangeDirty/onDidChangeLabel` + `open/save/revert/close`。
- `AppMainWorkspace.renderGroupPane`：命中 `tab.customEditor` 时渲染 `ExtCustomEditorPane`，不进 Monaco 分支。
- `onSaveFile` / `saveAndCloseDirty` / `onCloseTab`：命中 runtime 时走 `input.save()` / `input.revert()`，其余逻辑不变。

### 2.4.1 `IEditorResolverService` / `IEditorPaneService` 的裁剪结论

官方打开自定义编辑器依赖两套服务：`IEditorResolverService.resolveEditor`（按 glob/priority 选出 `CustomEditorInput`）与 `IEditorPaneRegistry`（把 `WebviewEditor` 面板绑定到 `CustomEditorInput`）。37.3.3 中两者均为 missing-stub（`missing-services.js:3051`、`6841`，`resolveEditor` 直接 unsupported），且 yuna 的 tab 池/面板渲染完全自研，**不需要**官方 `IEditorPaneService`。

本期裁剪口径：

1. **不实现 `IEditorResolverService`**：在 `useFileOperations.openFileInTab` 的早期分支直接调用 `resolveDefaultCustomEditor`（§4.3）命中 `priority='default'` 的贡献，然后 `CustomEditorInput.create` 建 input。
2. **不注册 `IEditorPaneRegistry`**：`renderGroupPane` 命中 `tab.customEditor` 时渲染自研 `ExtCustomEditorPane`，不实例化官方 `WebviewEditor`。
3. **`ICustomEditorService` 只实现 `mainThreadCustomEditors` + `CustomEditorInput` 真正用到的面**：`models`（模型管理器）、`registerCustomEditorCapabilities`、`getCustomEditorCapabilities`；`getAllCustomEditors/getContributedCustomEditors` 返回本模块贡献表的裁剪集合，供未来 `Reopen With` 使用。
4. **未来扩展点**：若需 `Reopen With` / 用户编辑器关联（`workbench.editorAssociations`），再引入最小 `IEditorResolverService` 覆盖（只实现 `registerEditor/resolveEditor/getEditors`），不改本期 tab 链路。

### 2.5 dirty / save 数据流（必须按官方顺序）

1. 编辑发生：扩展 `workspace.applyEdit` → `IBulkEditService`（已有 `extWorkspaceEditBridge`）→ 既有文本模型 `pushEditOperations`。
2. 脏判定：`extCustomEditorDirtyTracker` 比较模型值与「最后保存值」→ `ITextFileService.setDirty(resource, bool)`。
3. 脏广播：`files.onDidChangeDirty` → `MainThreadDocuments` → `$acceptDirtyStateChanged`（扩展侧 `document.isDirty`）。
4. 保存：IDE Ctrl+S → `runIdeWillSaveParticipants` → `input.save()` → `ITextFileService.save` → 保存参与者链 → 写盘 → `markSaved`（清脏 + `onDidSave`）。
5. 扩展感知：`files.onDidSave` → `$acceptModelSaved` → `onDidSaveTextDocument`。
6. 关闭丢弃：`input.revert()` → `ITextFileService.revert` → 磁盘内容回灌模型 + 清脏。

> 顺序铁律：脏事件先于 tab 红点更新（tab 只做展示投影，不作为事实源）；`didSave` 必须在写盘成功之后；`onWillSave` 失败/超时不阻断保存（与现有 `SAVE_PARTICIPANT_TIMEOUT_MS` 一致）。

---

## 3. 文件清单（含所有权，支持并行）

> 约定：`[T]` = TreeView 负责人；`[C]` = CustomEditor 负责人；`[W]` = Webview 并行任务；`[S]` = 共享文件（只允许加法/最小改动，改前先在 PR 描述里标注）。

### 3.1 TreeView

| 文件 | 动作 | 职责 | 预估 | 所有权 |
|---|---|---|---|---|
| `features/yuna/extensions/extViewContributions.ts` | 新增 | 纯函数：解析 `contributes.viewsContainers` / `contributes.views`；容器 id 归一；位置映射；排序；隐式激活事件；错误收集 | 220 | [T] |
| `features/yuna/extensions/__tests__/extViewContributions.test.ts` | 新增 | 解析/映射/排序/激活事件单测 | 180 | [T] |
| `features/yuna/extensions/extViewRegistry.ts` | 新增 | 模块单例：注册/注销官方容器与视图；持有适配器；订阅（供 React）；扩展卸载清理 | 260 | [T] |
| `features/yuna/extensions/__tests__/extViewRegistry.test.ts` | 新增 | 双注册、幂等、注销、事件 | 160 | [T] |
| `features/yuna/extensions/extTreeViewAdapter.ts` | 新增 | `IdeTreeViewAdapter implements ITreeView`：官方事件/方法面，桥到 store | 300 | [T] |
| `features/yuna/extensions/__tests__/extTreeViewAdapter.test.ts` | 新增 | refresh/reveal/expand/isCollapsed/selection/checkbox/visible | 220 | [T] |
| `features/yuna/extensions/extTreeStore.ts` | 新增 | 纯逻辑：节点索引、展开集合、根/子加载、可见行展开、就绪/错误态、版本订阅 | 280 | [T] |
| `features/yuna/extensions/__tests__/extTreeStore.test.ts` | 新增 | 展开/刷新/reveal 祖先链/多选/可见行 | 200 | [T] |
| `features/yuna/extensions/extTreeDnd.ts` | 新增 | DnD 纯函数：MIME 计算、drop 类型判定、payload 编解码 | 140 | [T]（L3） |
| `features/yuna/extensions/__tests__/extTreeDnd.test.ts` | 新增 | MIME/接受类型 | 80 | [T]（L3） |
| `features/yuna/extensions/extViewHosts.ts` | 新增 | 多宿主（sidebar/auxbar/panel）注册编排 + 全局 `IdeViewHostHandlers` 注册 + 可见性上报 | 150 | [T] |
| `features/yuna/components/extviews/ExtViewContainerPanel.tsx` | 新增 | 容器面板：视图分节（22px header）、折叠、空态、懒激活 `onView:` | 220 | [T] |
| `features/yuna/components/extviews/ExtTreeView.tsx` | 新增 | 树渲染：行、缩进、twisty、图标、description、checkbox、键盘 | 260 | [T] |
| `features/yuna/components/extviews/ExtTreeRow.tsx` | 新增 | 单行视觉（22px / 16px 图标 / 6px 间距） | 120 | [T] |
| `features/yuna/components/extviews/extTreeViewClasses.ts` | 新增 | 类名拼装与缩进计算（纯函数） | 60 | [T] |
| `features/yuna/components/sidebar/EditorLeftSidebar.tsx` | 修改 | 动态活动栏项 + 扩展容器插槽 + 名称/图标回退 | +90 | [T] |
| `features/yuna/components/sidebar/editorLeftSidebarOrder.ts` | 修改 | `SidebarViewId` 泛化（内置 + `workbench.view.extension.*`）；持久化白名单 | +60 | [T]（共享，需回归既有单测） |
| `features/yuna/components/sidebar/EditorActivityTabButton.tsx` | 修改 | `view/target` 类型由固定联合放宽为 `string` | +10 | [T]（共享） |
| `features/yuna/components/auxbar/auxViewContainerRegistry.ts` | 修改 | 增加订阅/版本号（动态容器可见）+ 修正官方 id 注释 | +30 | [T]（共享） |
| `features/yuna/hooks/useAuxBarContainers.ts` | 修改 | 容器列表改为订阅式读取 | +20 | [T]（共享） |
| `features/yuna/components/editor/panels/panelRegistry.ts` | 修改 | `PanelId` 泛化（内置 + `ext:<containerId>`） | +15 | [T]（共享） |
| `features/yuna/components/editor/debugPanel/EditorBottomPanel.tsx` | 修改 | 合并扩展面板容器 | +40 | [T]（共享，与 F 域协调） |
| `features/yuna/extensions/extHostEntry.ts` | 修改 | 注册贡献 + 接线 `createExtViewsServiceOverride` | +12 | [T]（共享，仅加法） |
| `features/yuna/styles/index.css` | 修改 | `ref-ext-view-*` / `ref-ext-tree-*` 类（`--void-*`） | +130 | [T]（共享，只追加） |

### 3.2 CustomEditor

| 文件 | 动作 | 职责 | 预估 | 所有权 |
|---|---|---|---|---|
| `features/yuna/extensions/extCustomEditorContributions.ts` | 新增 | 解析 `contributes.customEditors`、glob 匹配、priority、隐式激活事件 | 200 | [C] |
| `features/yuna/extensions/__tests__/extCustomEditorContributions.test.ts` | 新增 | 解析/匹配/优先级/激活事件 | 150 | [C] |
| `features/yuna/extensions/extCustomEditorServiceOverride.ts` | 新增 | 最小 `ICustomEditorService`：贡献表 + capabilities + `CustomEditorModelManager` 移植 | 300 | [C] |
| `features/yuna/extensions/__tests__/extCustomEditorServiceOverride.test.ts` | 新增 | 模型引用计数、capabilities、贡献查询 | 180 | [C] |
| `features/yuna/extensions/extCustomEditorWorkbenchServiceOverride.ts` | 新增 | 包装 webview 面板服务：`registerResolver` + `tryRevive` + `RevivalPool` + `resolveWebview` | 220 | [C] |
| `features/yuna/extensions/__tests__/extCustomEditorWorkbenchServiceOverride.test.ts` | 新增 | 立即命中/等待注册/取消/销毁移除 | 160 | [C] |
| `features/yuna/extensions/extCustomEditorWebviewOverlay.ts` | 新增 | `IOverlayWebview` 适配：`claim/release/setAnchorElement/container` + 其余委托 `IdeWebviewElement` | 140 | [C] |
| `features/yuna/extensions/extCustomEditorWebviewServiceOverride.ts` | 新增 | 包装 `IWebviewService`：委托 base + `createWebviewOverlay` 返回适配器 | 80 | [C] |
| `features/yuna/extensions/extCustomEditorRuntime.ts` | 新增 | tab↔input 注册表；open/resolve/save/revert/close；dirty/label 订阅；按 viewType 清理 | 260 | [C] |
| `features/yuna/extensions/__tests__/extCustomEditorRuntime.test.ts` | 新增 | tab id 稳定、幂等打开、dirty 投影、保存/丢弃、卸载清理 | 200 | [C] |
| `features/yuna/extensions/extCustomEditorDirtyTracker.ts` | 新增 | 模型内容 vs 保存基线 → `ITextFileService.setDirty`（订阅 `IModelService`） | 140 | [C] |
| `features/yuna/extensions/__tests__/extCustomEditorDirtyTracker.test.ts` | 新增 | 基线/脏值/保存复位/多资源 | 120 | [C] |
| `features/yuna/components/customEditor/ExtCustomEditorPane.tsx` | 新增 | 挂载 iframe、`input.resolve()`、错误/降级、双击打开失败回退 | 160 | [C] |
| `features/yuna/components/customEditor/extCustomEditor.css` 或并入 `index.css` | 新增/追加 | 面板外壳（`--void-*`） | +50 | [C] |
| `features/yuna/components/editor/EditorTabBar.tsx` | 修改 | `EditorTab` 增 `customEditor?: { viewType: string }` | +5 | [C]（共享，仅类型） |
| `features/yuna/hooks/useFileOperations.ts` | 修改 | 打开早期分支（命中自定义编辑器）；保存/保存并关闭/关闭丢弃分支 | +90 | [C]（共享，需回归编辑器单测） |
| `features/yuna/components/AppMainWorkspace.tsx` | 修改 | `renderGroupPane` 分支；`installIdeDocumentSaveWriter` 装配；扩展贡献注册钩子 | +60 | [C]（共享，大文件，尽量局部） |
| `features/yuna/extensions/extDocumentSaveBridge.ts` | 修改 | `files.get` / `revert` / `markSaved` 清脏事件 / 脏跟踪挂点；writer deps 增 `readFile?` | +70 | [C]+[S]（加法为主） |
| `features/yuna/extensions/extHostEntry.ts` | 修改 | 接线 custom editor 两个 override + 隐式激活事件 | +12 | [C]（与 [T] 同文件，行区间分开） |

### 3.3 Webview 并行任务（只列本文依赖，不归本文改造）

| 文件 | 本文要求 | 所有权 |
|---|---|---|
| `features/yuna/extensions/extWebviewServiceOverride.ts` | 接线到 `initialize`；`createWebviewOverlay` 可被包装 | [W] |
| `features/yuna/components/webview/webviewPanelService.ts` | 提供 `registerResolver(canResolve+resolveWebview)` 语义，或允许 [C] 包装层替代 | [W] |
| `features/yuna/components/webview/webviewElement.ts` | 保持 `setHtml/postMessage/onDidDispose/onMessage/onDidClickLink/onMissingCsp/state/options/container/mountTo/detach` 稳定 | [W] |
| `features/yuna/components/webview/WebviewHost.tsx` | 供 CustomEditor 复用（不改） | [W] |

---

## 4. 接口契约（TypeScript 草案，无 any）

### 4.1 贡献解析（TreeView）

```ts
/** 扩展视图容器落点（官方 ViewContainerLocation 语义） */
export type ExtViewContainerLocation = 'sidebar' | 'panel' | 'auxiliarybar';

/** 扩展视图容器贡献（归一后） */
export interface ExtViewContainerContribution {
  /** 官方容器 id：workbench.view.extension.<contributedId> */
  readonly id: string;
  /** 原始 contributed id（manifest 中的 key） */
  readonly contributedId: string;
  /** 展示标题 */
  readonly title: string;
  /** 图标（codicon 名或扩展内相对路径） */
  readonly icon: string | undefined;
  /** 落点 */
  readonly location: ExtViewContainerLocation;
  /** 排序值（同位置递增值） */
  readonly order: number;
  /** 归属扩展 */
  readonly extensionId: string;
}

/** 扩展视图贡献（归一后） */
export interface ExtViewContribution {
  /** 视图 id（manifest 原值，全局唯一） */
  readonly id: string;
  /** 展示名 */
  readonly name: string;
  /** 归属容器（官方容器 id；内置容器已归一） */
  readonly containerId: string;
  /** 视图类型 */
  readonly type: 'tree' | 'webview';
  /** 图标（可选） */
  readonly icon: string | undefined;
  /** 初始折叠 */
  readonly collapsed: boolean;
  /** 排序（同扩展 = index + 1；否则 undefined） */
  readonly order: number | undefined;
  /** 归属扩展 */
  readonly extensionId: string;
}

/** 解析结果（错误不抛出，交给调用方决定是否告警） */
export interface ExtViewContributionsParseResult {
  readonly containers: readonly ExtViewContainerContribution[];
  readonly views: readonly ExtViewContribution[];
  readonly errors: readonly string[];
  /** 需要补进 manifest.activationEvents 的隐式事件（onView:<id>） */
  readonly activationEvents: readonly string[];
}

/** 解析某扩展清单的视图贡献（纯函数；幂等） */
export function parseExtViewContributions(
  extensionId: string,
  manifest: Readonly<Record<string, unknown>>,
): ExtViewContributionsParseResult;
```

**容器 id 归一（对齐官方 `viewsExtensionPoint.ts:629-637`）**

| `contributes.views` 的 key | 归一容器 id | yuna 落点 |
|---|---|---|
| `explorer` | `workbench.view.explorer` | 左侧栏 `explorer` 视图 |
| `scm` | `workbench.view.scm` | 左侧栏 `git` 视图 |
| `debug` | `workbench.view.debug` | 底部面板 `debug`（Debug Console 之后追加分节） |
| `remote` | `workbench.view.remote` | 暂不承载（记录错误/降级） |
| 其他 | `workbench.view.extension.<key>` | 按 `viewsContainers` 落点动态挂载 |

**容器落点映射（对齐官方 `viewsContainerLocation`）**

| `viewsContainers` key | 官方位置 | yuna 落点 |
|---|---|---|
| `activitybar` | `ViewContainerLocation.Sidebar` | 左侧活动栏新图标 + 侧栏容器面板 |
| `panel` | `ViewContainerLocation.Panel` | 底部面板新 tab（`ext:<containerId>`） |
| `secondarySidebar` | `ViewContainerLocation.AuxiliaryBar` | auxbar 新容器 tab |

### 4.2 TreeView 适配器（官方 `ITreeView` 原样实现）

```ts
import type {
  ITreeItem,
  ITreeView,
  ITreeViewDataProvider,
  ITreeViewDragAndDropController,
  IViewBadge,
} from '@codingame/monaco-vscode-api/vscode/vs/workbench/common/views';
import type { IMarkdownString } from '@codingame/monaco-vscode-api/vscode/vs/base/common/htmlContent';
import type { Event } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';
import type { IDisposable } from '@codingame/monaco-vscode-api/vscode/vs/base/common/lifecycle';

/** 适配器构造依赖（由 extViewRegistry 注入） */
export interface IdeTreeViewAdapterDeps {
  /** 视图 id */
  readonly viewId: string;
  /** 初始标题 */
  readonly title: string;
  /** 数据层（纯逻辑，可测试） */
  readonly store: IdeTreeStore;
  /** 视图是否处于可见宿主 */
  readonly isHostVisible: () => boolean;
  /** 请求宿主聚焦该视图（官方 focus 语义） */
  readonly requestFocus: () => void;
}

/** 官方 ITreeView 的原样实现（事件名/签名必须一致） */
export interface IdeTreeViewAdapter extends ITreeView, IDisposable {
  readonly onDidChangeActions: Event<void>;
  readonly onDidChangeTitle: Event<string>;
  readonly onDidChangeDescription: Event<string | undefined>;
  readonly onDidChangeWelcomeState: Event<void>;
  readonly container: unknown | undefined;
  show(container: unknown): void;
  getOptimalWidth(): number;
  layout(height: number, width: number): void;
}

/** 数据层对外快照（React 用 useSyncExternalStore 订阅） */
export interface IdeTreeSnapshot {
  /** 是否已加载根 */
  readonly loaded: boolean;
  /** 是否加载中 */
  readonly loading: boolean;
  /** 致命错误文案（null 表示无错误） */
  readonly error: string | null;
  /** 可见行（已按展开状态扁平化） */
  readonly rows: readonly IdeTreeRow[];
  /** 选中句柄集合 */
  readonly selected: ReadonlySet<string>;
  /** 焦点句柄 */
  readonly focus: string | null;
  /** 滚动请求句柄（reveal 消费一次） */
  readonly scrollTo: string | null;
}

/** 扁平行 */
export interface IdeTreeRow {
  /** 官方节点 */
  readonly item: ITreeItem;
  /** 深度（根为 0） */
  readonly depth: number;
  /** 是否展开 */
  readonly expanded: boolean;
  /** 是否有子节点 */
  readonly hasChildren: boolean;
}

/** 树数据层（纯逻辑，无 React） */
export interface IdeTreeStore {
  /** 取快照（幂等） */
  getSnapshot(): IdeTreeSnapshot;
  /** 订阅变更（返回退订函数） */
  subscribe(listener: () => void): () => void;
  /** 绑定官方数据源（MainThreadTreeViews 注入） */
  setDataProvider(provider: ITreeViewDataProvider | undefined): void;
  /** 重新加载根（refresh() 无参语义） */
  reloadAll(): Promise<void>;
  /** 定向刷新（refresh(items) 语义：清 children 后重取） */
  reloadItems(items: readonly ITreeItem[]): Promise<void>;
  /** 展开节点（加载子节点） */
  expand(item: ITreeItem): Promise<void>;
  /** 折叠节点（不销毁子节点，保持官方语义） */
  collapse(item: ITreeItem): void;
  /** 展开祖先链并滚动到目标 */
  reveal(item: ITreeItem): Promise<void>;
  /** 更新选择 */
  setSelection(items: readonly ITreeItem[]): void;
  /** 更新焦点 */
  setFocus(item: ITreeItem | undefined): void;
  /** 切换 checkbox（就地改 `item.checkbox.isChecked`） */
  toggleCheckbox(item: ITreeItem, checked: boolean): void;
  /** 释放（取消在途请求） */
  dispose(): void;
}
```

**官方事件桥（由适配器在构造时注册，勿改语义）**

| 适配器事件 | 触发时机 | 官方消费方 |
|---|---|---|
| `onDidExpandItem` | 用户/程序展开成功 | `$setExpanded(true)` |
| `onDidCollapseItem` | 用户/程序折叠 | `$setExpanded(false)` |
| `onDidChangeSelectionAndFocus` | 选择或焦点变化（两者同发） | `$setSelectionAndFocus` |
| `onDidChangeVisibility` | `setVisibility` 状态变化 | `$setVisible` |
| `onDidChangeCheckboxState` | checkbox 点击（先改 `isChecked`） | `$changeCheckboxState` |

**`manuallyManageCheckboxes=false` 的级联**：官方 `setCascadingCheckboxUpdates`（`treeView.ts:395,1009-1012`）在勾选父项时同步子项。MVP 先实现「单节点切换」，L3 补级联；实现前在 store 中保留 `manuallyManage` 开关，避免后续改适配器签名。

### 4.3 CustomEditor 贡献解析与匹配

```ts
/** 自定义编辑器优先级（官方 CustomEditorPriority） */
export type ExtCustomEditorPriority = 'default' | 'option' | 'explicit';

/** 选择器（官方仅 filenamePattern） */
export interface ExtCustomEditorSelector {
  readonly filenamePattern: string;
}

/** 贡献条目（归一后） */
export interface ExtCustomEditorContribution {
  /** 视图类型（registerCustomEditorProvider 的 viewType） */
  readonly viewType: string;
  /** 展示名 */
  readonly displayName: string;
  /** 选择器 */
  readonly selectors: readonly ExtCustomEditorSelector[];
  /** 文本编辑器优先级（缺省 default） */
  readonly priority: ExtCustomEditorPriority;
  /** 归属扩展 */
  readonly extensionId: string;
}

/** 解析结果 */
export interface ExtCustomEditorContributionsParseResult {
  readonly editors: readonly ExtCustomEditorContribution[];
  readonly errors: readonly string[];
  /** 隐式激活事件（onCustomEditor:<viewType>） */
  readonly activationEvents: readonly string[];
}

/** 解析某扩展清单的自定义编辑器贡献（纯函数） */
export function parseExtCustomEditorContributions(
  extensionId: string,
  manifest: Readonly<Record<string, unknown>>,
): ExtCustomEditorContributionsParseResult;

/**
 * 选择器匹配：支持 `*`、`?`、`**`、`{a,b}`（大小写不敏感，路径分隔符统一为 `/`）。
 * 输入为工作区相对路径；外部文件传绝对路径（调用方归一）。
 */
export function matchesFilenamePattern(relativePath: string, pattern: string): boolean;

/** 为资源选出「默认打开」的自定义编辑器（priority=default 优先，其次 option/explicit 不自动接管） */
export function resolveDefaultCustomEditor(
  contributions: readonly ExtCustomEditorContribution[],
  relativePath: string,
): ExtCustomEditorContribution | undefined;
```

**匹配顺序铁律**：只自动接管 `priority='default'` 且扩展处于启用状态；`option`/`explicit` 仅在未来 `Reopen With` 中使用（本期不实现）。

### 4.4 CustomEditor 服务契约

```ts
import type { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import type { IDisposable } from '@codingame/monaco-vscode-api/vscode/vs/base/common/lifecycle';

/** 官方 capability（与 ICustomEditorService 对齐） */
export interface IdeCustomEditorCapabilities {
  readonly supportsMultipleEditorsPerDocument?: boolean;
  readonly isTextEditor?: boolean;
  readonly supportsInlineDiff?: boolean;
  readonly supportsSideBySideDiff?: boolean;
}

/** 官方模型引用（结构面，避免依赖未安装的类型包） */
export interface IdeCustomEditorModelRef {
  readonly object: {
    isDirty(): boolean;
    isReadonly(): boolean;
    saveCustomEditor(options?: IdeSaveOptions): Promise<URI | undefined>;
    revert(options?: { soft?: boolean }): Promise<void>;
    readonly onDidChangeDirty: (listener: () => void) => IDisposable;
    readonly onDidChangeReadonly: (listener: () => void) => IDisposable;
  };
  dispose(): void;
}

/** 模型管理器（移植官方 CustomEditorModelManager，引用计数一致） */
export interface IdeCustomEditorModelManager {
  getAllModels(resource: URI): Promise<readonly unknown[]>;
  get(resource: URI, viewType: string): Promise<unknown | undefined>;
  tryRetain(resource: URI, viewType: string): Promise<IdeCustomEditorModelRef> | undefined;
  add(resource: URI, viewType: string, model: Promise<unknown>): Promise<IdeCustomEditorModelRef>;
  disposeAllModelsForView(viewType: string): void;
}

/** 控制器（自建最小 ICustomEditorService 的对外面） */
export interface IdeCustomEditorService {
  readonly models: IdeCustomEditorModelManager;
  getCustomEditor(viewType: string): ExtCustomEditorContribution | undefined;
  getContributedCustomEditors(relativePath: string): readonly ExtCustomEditorContribution[];
  registerCustomEditorCapabilities(
    viewType: string,
    capabilities: IdeCustomEditorCapabilities,
  ): IDisposable;
  getCustomEditorCapabilities(viewType: string): IdeCustomEditorCapabilities | undefined;
}

/** 保存选项（只取本仓使用面） */
export interface IdeSaveOptions {
  readonly reason?: number;
  readonly source?: string;
}
```

**`IWebviewWorkbenchService` 包装（供 `MainThreadCustomEditors` 消费）**

```ts
import type { CancellationToken } from '@codingame/monaco-vscode-api/vscode/vs/base/common/cancellation';

/** 官方 WebviewInput 的最小结构面（`CustomEditorInput` 满足） */
export interface IdeWebviewInputLike {
  readonly webview: {
    readonly onDidDispose: (listener: () => void) => { dispose(): void };
  };
}

/** 官方 WebviewResolver 的结构面 */
export interface IdeWebviewResolverLike {
  canResolve(webview: IdeWebviewInputLike): boolean;
  resolveWebview(webview: IdeWebviewInputLike, token: CancellationToken): Promise<void>;
}

/** 包装层对外面（委托底层 webview 面板服务） */
export interface IdeCustomEditorWorkbenchService {
  registerResolver(resolver: IdeWebviewResolverLike): { dispose(): void };
  resolveWebview(webview: IdeWebviewInputLike, token: CancellationToken): Promise<void>;
}
```

**`IOverlayWebview` 适配（CustomEditorInput 必需）**

| 成员 | 实现要求 |
|---|---|
| `container` | 返回 iframe 外层容器（可被 React 挂载） |
| `claim(claimant, targetWindow, ctx)` | 记录 claimant，触发一次 `onDidFocus`（不重挂 iframe） |
| `release(claimant)` | 仅当 claimant 匹配时清空（不销毁 iframe） |
| `setAnchorElement(el, clip)` | 记录定位锚点（MVP 可空实现，由 React 容器定位） |
| `options` / `origin` | 可读写转发到底层 |
| 其余 `IWebview` 面 | 全量委托 `IdeWebviewElement` |

### 4.5 错误与降级路径

| 场景 | 行为 | 用户可见结果 |
|---|---|---|
| `$registerTreeViewDataProvider` 找不到视图 | 官方 `notificationService.error`（`mainThreadTreeViews.js:69`） | 右上错误提示；**不应发生**（本设计已注册） |
| 扩展贡献非法（容器/视图字段缺失） | 解析结果 `errors`，跳过该条；控制台告警一次 | 视图不出现 |
| 树数据加载失败 | store `error`，渲染官方空态文案 + 重试按钮 | 视图内错误态 |
| 数据源未注册（激活中） | 显示官方文案 `There is no data provider registered that can provide view data.`，等待 2000ms 后显示 | 与 VS Code 一致 |
| 自定义编辑器扩展未激活/注册失败 | `resolveWebview` 超时（默认 8000ms）→ tab 渲染降级面板「自定义编辑器不可用」+「用文本编辑器打开」 | 不白屏、不崩 |
| `CustomEditorInput.resolve()` 抛错 | 捕获 → `webview.setHtml(mainThreadWebviews.getWebviewResolvedFailedContent(viewType))`（官方行为）+ 降级按钮 | 错误页 + 回退 |
| 保存失败 | tab 保持脏；错误 toast（只读命中给明确文案） | 与现有编辑器一致 |
| 扩展卸载/禁用 | 关闭该 viewType 的自定义编辑器 tab（先 `revert` 脏内容或走确认）；注销视图/容器 | 无幽灵 tab |

---

## 5. 官方参数原值（vscode-main 1.136.0 锚点）

| 项 | 原值 | 锚点 |
|---|---|---|
| Tree 行高 | `22`（delegate 返回 + CSS 双处） | `src/vs/workbench/browser/parts/views/treeView.ts:1246`（`TreeRenderer.ITEM_HEIGHT`）、`media/views.css:154-156`（`height/line-height:22px`） |
| 行右内边距 | `12px`；左 `0` | `media/views.css:149-151` |
| 每级缩进 | 默认 `8px`（配置范围 4–40） | `src/vs/base/browser/ui/tree/abstractTree.ts:345,350-351`；`src/vs/platform/list/browser/listService.ts:1418-1424` |
| 缩进计算 | `defaultIndent + (depth - 1) * indent` | `abstractTree.ts:389,440,488` |
| 图标 | `16×16` + `padding-right:6px`，高 22 居中 | `media/views.css:205-215` |
| Checkbox 视觉 | `16×16`（toggle size `15`），`margin:3px 6px 3px 0` | `media/views.css:169-177`；`browser/parts/views/checkbox.ts:57` |
| Checkbox 选中态 | `checkbox-selectBackground` / `checkbox-selectBorder` | `media/views.css:164-167` |
| Tree DnD MIME | ``application/vnd.code.tree.${treeId.toLowerCase()}`` | `treeView.ts:1930` |
| URI list MIME | `text/uri-list` | `src/vs/base/common/mime.ts:14` |
| 拖拽清空 text 载荷 | `clearData(Mimes.text)` | `treeView.ts:1964` |
| 拖到树上的接受反应 | `{ accept: true, bubble: Down, autoExpand: true }` | `treeView.ts:2044-2049` |
| 视图分节头高 | `22px`（`--pane-header-size`），`font-size:11px`，`font-weight:bold` | `src/vs/base/browser/ui/splitview/paneview.css:10,25-30` |
| 视图容器 id | `workbench.view.extension.<contributedId>` | `viewsExtensionPoint.ts:383` |
| 视图 order（同扩展） | `index + 1`；跨扩展走 `viewOrderDelegate` 或 `undefined` | `viewsExtensionPoint.ts:483-487` |
| 视图 `canMoveView` | 非 `remote` 容器为 true | `viewsExtensionPoint.ts:528` |
| 初始折叠 | explorer / scm / debug 为 true | `viewsExtensionPoint.ts:639-645` |
| 无 provider 空态等待 | `2000ms` 后展示 | `treeView.ts:1892-1896` |
| 无 provider 文案 | `There is no data provider registered that can provide view data.` | `treeView.ts:204` |
| Checkbox 级联 | `manuallyManageCheckboxes=false` 时父勾选同步子孙 | `treeView.ts:395,1009-1012` |
| CustomEditor 激活事件 | `onCustomEditor:<viewType>` | `contrib/customEditor/common/extensionPoint.ts:126-133` |
| CustomEditorInput typeId | `workbench.editors.webviewEditor` | `contrib/customEditor/browser/customEditorInput.js:64` |
| CustomEditor 默认优先级 | 文本 `default`，diff `explicit` | `customEditor/extensionPoint.ts:88-96` |
| Resolver 等待语义 | 先 `tryRevive`，未命中入 `RevivalPool` 等待注册 | `contrib/webviewPanel/browser/webviewWorkbenchService.ts:369-385` |

---

## 6. 验收

### 6.1 jest 单测（纯函数优先）

**TreeView**

1. `extViewContributions.test.ts`
   - `activitybar/panel/secondarySidebar` → 位置枚举正确；容器 id 精确为 `workbench.view.extension.<id>`。
   - `explorer/scm/debug/remote` key 归一；未知 key 走 `workbench.view.extension.*`。
   - 同扩展视图 `order = index + 1`；非法条目进 `errors` 且不产出视图。
   - `activationEvents` 精确等于 `onView:<id>` 列表（去重、保序）。
2. `extViewRegistry.test.ts`
   - 注册后官方 `ViewsRegistry.getView(id).treeView` 为适配器实例；`registerIdeViewDescriptor` 同步可查。
   - 重复注册幂等；`dispose()` 后两级注册表均删除。
   - 扩展卸载 → 容器/视图/适配器全清，且 `onDidChangeExtensionViews` 触发。
3. `extTreeStore.test.ts`
   - 根加载 → 展开 → 扁平行顺序/深度正确；折叠保留子缓存。
   - `refresh()` 无参清空全树；`refresh(items)` 只重取指定节点子树。
   - `reveal(child)` 自动展开祖先链并产生一次 `scrollTo`。
   - `canSelectMany=false` 时选择单值；true 时累加；空点击清空。
   - checkbox 就地修改 `item.checkbox.isChecked`（供官方 `$changeCheckboxState` 读取）。
4. `extTreeViewAdapter.test.ts`
   - `dataProvider` setter 触发根加载；`visible` 变化发 `onDidChangeVisibility`。
   - `expand/isCollapsed/setSelection/getSelection/setFocus/reveal` 与官方签名一致。
   - `dispose()` 后不再发事件、在途请求被取消。
5. `extTreeDnd.test.ts`（L3）
   - MIME 大小写归一；`dropMimeTypes` 命中判定；`uri-list` 与 tree MIME 同时可接受；不支持的 drag 类型返回 false。

**CustomEditor**

6. `extCustomEditorContributions.test.ts`
   - 解析 `viewType/displayName/selector/priority`；priority 字符串与对象形态均支持，缺省 `default`。
   - glob：`*.md`、`**/*.foo`、`{a,b}.txt`、大小写、路径分隔符归一。
   - `activationEvents` 精确等于 `onCustomEditor:<viewType>`。
   - 默认解析只返回 `priority='default'` 的命中项。
7. `extCustomEditorServiceOverride.test.ts`
   - capability 注册/查询/幂等；`models.add` 已存在抛错。
   - `tryRetain` 引用计数：两次 retain 一次 dispose 不销毁；全部释放后注销。
   - `disposeAllModelsForView` 只清理目标 viewType。
8. `extCustomEditorWorkbenchServiceOverride.test.ts`
   - resolver 未注册时入队；注册后立即消费并 resolve。
   - `input.webview.onDidDispose` 触发队列移除；token 取消移除。
   - 命中 `canResolve` 后不会再调用其他 resolver。
9. `extCustomEditorRuntime.test.ts`
   - tabId = `customEditor:<viewType>:<uri>` 稳定；重复 open 返回同一 input。
   - `onDidChangeDirty` → tab dirty 投影；`onDidChangeLabel` → 标题投影（可选）。
   - `save()` 调用 `input.save`；失败保持脏；`revert()` 清脏。
   - `close(viewType)` 时仅清理该 viewType 的 tab。
10. `extCustomEditorDirtyTracker.test.ts`
    - 模型内容变化 → `setDirty(true)`；回到基线 → `setDirty(false)`；保存后基线更新。
    - 一个资源一条订阅，重复 track 幂等。
11. `extDocumentSaveBridge` 新增用例
    - `files.get(resource)` 存在且不抛错（允许返回 `undefined` 语义）。
    - `markSaved` 同时广播 `onDidChangeDirty(false)` + `onDidSave`。
    - `revert` 读盘回灌模型并清脏；读盘失败保持原值且返回失败。
    - `ITextFileService.save` 在未装配 writer 时返回 `undefined`（不抛）。

### 6.2 CDP 断言（动态测试扩展）

> 建议放在 `scripts/cdp-e2e/fixtures/` 下，通过现有 `pnpm run test:cdp:e2e` 驱动；扩展以本地 VSIX/目录方式安装（免市场）。

**TreeView（`yuna.parity.tree`）**

1. 清单：`contributes.viewsContainers.activitybar = [{ id: 'parityTree', title: 'Parity Tree', icon: '$(list-tree)' }]`；`contributes.views.parityTree = [{ id: 'yuna.parity.tree.items', name: 'Items' }]`；扩展 `activate` 中 `createTreeView`。
2. 断言：
   - 活动栏出现新图标；点击后侧栏出现 `Parity Tree` 容器且含 `Items` 分节。
   - 根节点 `Alpha/Beta` 可见，行高 22px（`getBoundingClientRect().height === 22`）。
   - 点击 twisty → `$setExpanded` 生效（扩展侧记录 `onDidExpandElement` 数）。
   - 触发扩展命令 `parityTree.refresh` → DOM 节点数变化（`$refresh` 生效）。
   - 触发 `parityTree.reveal` → 祖先展开 + 目标行滚动到视口（`scrollIntoView` 断言）。
   - `toggleCheckbox` → 扩展 `onDidChangeCheckboxState` 收到 `{handle,newState}`。
   - 隐藏/切换容器 → 扩展 `TreeView.onDidChangeVisibility` 先 true 后 false。
3. 失败断言：未注册视图时不应出现 `No view is registered with id` 错误通知（回归 G2）。

**CustomEditor（`yuna.parity.customeditor`）**

1. 清单：`contributes.customEditors = [{ viewType: 'yuna.parity.editor', displayName: 'Parity Editor', selector: [{ filenamePattern: '*.parity.md' }] }]`；`activate` 中 `registerCustomTextEditorProvider`，WebviewPanel 内渲染 `<h1 id="parity">OK</h1>` 并响应 `ping`。
2. 断言：
   - 资源管理器中打开 `demo.parity.md` → 编辑器区出现 iframe tab（`iframe.ide-webview-iframe`），无 Monaco 文本编辑器接管。
   - iframe 内 `#parity` 文本为 `OK`（扩展消息链路通）。
   - webview 发 `edit` 消息 → 扩展 `applyEdit` → tab 出现脏点（`input.isDirty() === true`）。
   - 扩展侧 `onDidChangeTextDocument` 收到变更；`vscode.window.activeTextEditor` 资源一致（可选）。
   - `Ctrl+S` → 磁盘内容更新；tab 脏点消失；扩展 `onDidSaveTextDocument` 触发一次。
   - webview 发 `edit` 后再关闭 tab → 弹脏确认；选「不保存」后磁盘内容不变（`revert` 生效）。
   - 停用扩展 → tab 关闭/降级，无残留 iframe。

### 6.3 明暗双主题检查

- 新增类全部使用 `--void-*`：背景 `--void-bg-1`、悬停 `--void-bg-3`、选中 `--void-accent-soft`、主文字 `--void-fg-1`、次要文字 `--void-fg-2`、边框 `--void-border-soft`。
- 禁用硬编码颜色（`#`/`rgb`/`rgba`）；如需新色，先在 `styles/index.css` 根选择器补 `--void-*` 令牌并在 light/dark 各赋值。
- 实机核对清单：
  1. 暗色：树行悬停/选中对比度、checkbox 边框可见、空态文案不刺眼。
  2. 亮色：选中态 `--void-accent-soft` 不糊、图标描边清晰、分割线不消失。
  3. 字距/行距：22px 行内 13px 字号不粘连；section header 11px/600 不截断。
  4. 缩放 125%/150% 下 22px 行不抖动（`box-sizing: border-box`）。

---

## 7. 风险与工作量

### 7.1 阶段拆分与依赖顺序

```
P0 基础接线（0.5d）
  ├─ extHostEntry: 接 createExtViewsServiceOverride / createExtWebviewServiceOverride
  ├─ AppMainWorkspace: installIdeDocumentSaveWriter（fs 读写复用 workspace-edit deps）
  └─ ideViewHostBridge 宿主注册编排（sidebar/auxbar/panel）

P1 TreeView MVP（3.5d）
  ├─ extViewContributions（纯函数 + 测试）
  ├─ extViewRegistry（双注册）+ 隐式激活事件
  ├─ extTreeStore + extTreeViewAdapter（含 reveal/refresh）
  ├─ ExtViewContainerPanel + ExtTreeView（侧栏容器 + 底部面板 + auxbar）
  └─ CDP 树链路

P2 TreeView 完整（2d）
  ├─ checkbox 级联 / 多选 / 键盘 / collapse all
  ├─ DnD（MIME/uri-list/autoExpand）
  └─ 动态容器订阅（auxbar/panel/活动栏顺序持久化）

P3 CustomEditor MVP（5d）
  ├─ extCustomEditorContributions + 打开路由（priority=default）
  ├─ extCustomEditorServiceOverride（模型管理器）
  ├─ Workbench 服务包装（tryRevive/RevivalPool）+ Overlay 适配
  ├─ 文本文件桥补齐（files.get/revert/脏跟踪）+ writer 装配
  ├─ tab 池接入（EditorTab 标记 + runtime + Pane）
  └─ CDP 打开/编辑/脏/保存

P4 CustomEditor 完整（4d，可选）
  ├─ Reopen With（option/explicit）
  ├─ 多实例策略 / tab 标题图标
  └─ 错误与恢复完善
```

**依赖顺序（硬约束）**

1. TreeView 依赖：P0 的 `IViewsService` 接线 → 官方 `ViewsRegistry` 注册 → 适配器；P1 若缺 P0，`$reveal` 只能记录可见但不聚焦。
2. CustomEditor 依赖：P0 的 webview 覆盖接线 + save writer → 自定义编辑器 open/resolve → dirty/save。
3. `CustomEditor` 的 `resolveWebview` 若由 [W] 在主服务内实现，[C] 可去掉包装层（保留接口不变）。
4. `extHostEntry.ts` 是两个并行任务的共同修改点：约定行区间不重叠（[T] 改 import 区 + overrides 前列；[C] 改 overrides 后列 + `registerSingleExtension` 前 patch），合并顺序 [W] → [T] → [C]。

### 7.2 工作量汇总

| 阶段 | 人日 |
|---|---|
| P0 接线 | 0.5 |
| P1 TreeView MVP | 3.5 |
| P2 TreeView 完整 | 2 |
| P3 CustomEditor MVP | 5 |
| P4 CustomEditor 完整 | 4（可选） |
| **本期（P0–P3）** | **≈ 11 人日** |

### 7.3 明确不在本期

- `CustomEditorProvider`（自定义文档 + backup + undo/redo + hot exit）。
- 自定义编辑器 diff（inline / side-by-side）。
- `saveAs`（`IFileDialogService` 为 unsupported 桩）。
- `viewsWelcome`、树 welcome 按钮、`TreeView.message` 的 command 链接。
- 树虚拟滚动 / 超大树性能优化。
- 扩展视图容器拖动重排/跨侧栏移动（与 F 域 drag 能力联动）。
- 跨窗口 TreeView 拖拽。

### 7.4 主要风险

| 风控点 | 影响 | 缓解 |
|---|---|---|
| `webviewPanelService` 由并行任务持续修改 | [C] 的包装层接口漂移 | 包装层只依赖 `openWebview/revealWebview/shouldPersist/onDidChangeActiveWebviewEditor` 四个稳定面；加集成测试 |
| `IdeWebviewElement` 缺 `IOverlayWebview` 成员 | `CustomEditorInput.claim` 运行时报错 | overlay 适配器全量委托，缺失成员给安全空实现 |
| 文本模型与 IDE tab 双轨 | dirty 漂移 | 事实源固定为 `ITextFileService`；tab 只做投影；保存后统一 `markSaved` |
| 扩展激活延迟 | 打开自定义编辑器时 provider 未注册 | `resolveWebview` 入队等待 + 8s 超时降级；打开前主动 `activateByEvent('onCustomEditor:*')` |
| 动态容器与持久化 | 旧存储被 normalize 丢弃 | 持久化白名单扩为「内置 + `workbench.view.extension.*`」，未知 id 仍剔除 |
| `editorLeftSidebarOrder` 既有测试 | 类型泛化破坏单测 | 先扩类型与 normalize，再改 UI；单测全量回归 |
| 双任务同改 `extHostEntry.ts` | 合并冲突 | 行区间约定 + 合并顺序 + 每次改动后跑 `typecheck:changed` |

---

## 8. 与现有 ID 对齐（视图/容器映射表）

### 8.1 官方 id → yuna 宿主

| 官方 id | 含义 | yuna 宿主 | 现有常量/实现 |
|---|---|---|---|
| `workbench.view.explorer` | 资源管理器 | 左侧栏 `explorer` 槽 | `IDE_VIEW_ID_EXPLORER`、`EditorExplorerSidebarSection` |
| `workbench.view.search` | 搜索 | 左侧栏 `search` 槽 | `EditorSearchSidebarSection` |
| `workbench.view.scm` | 源代码管理 | 左侧栏 `git` 槽 | `EditorScmSidebarSection` |
| `workbench.view.extensions` | 扩展 | 左侧栏 `extensions` 槽 | `IDE_VIEW_ID_EXTENSIONS`、`EditorExtensionsSidebarSection` |
| `workbench.view.debug` | 运行与调试 | 底部面板 `debug` | `panelRegistry.PanelId='debug'` |
| `workbench.panel.markers` | 问题 | 左侧栏 `problems` + 底部 `problems` | `IDE_VIEW_ID_PROBLEMS`、`EditorProblemsSidebarSection` |
| `workbench.panel.output` | 输出 | 底部面板 `output` | `IDE_VIEW_ID_OUTPUT`、`extOutputServiceOverride` |
| `workbench.panel.terminal` | 终端 | 底部面板 `terminal` | `IDE_VIEW_ID_TERMINAL` |
| `workbench.panel.debug` | 调试控制台 | 底部面板 `debug` | `IDE_VIEW_ID_DEBUG` |
| `workbench.view.agent` | （yuna 自研）Agent 容器 | auxbar 首个容器 | `auxBuiltinContainers.ts:55-60` |
| `workbench.view.problems` | （yuna 自研）Problems 容器 | auxbar 第二容器 | `auxBuiltinContainers.ts:61-66` |
| `workbench.view.extension.<id>` | 扩展视图容器（官方统一 id） | 按 `viewsContainers` 位置：活动栏 / 底部 / auxbar | 本期新增 |

> 修正：`auxViewContainerRegistry.ts:5` 注释中的 `extension.<extId>.<containerId>` 与官方不符，官方为 `workbench.view.extension.<contributedContainerId>`（`viewsExtensionPoint.ts:383`）。本期以官方为准，注释同步修正。

### 8.2 yuna 视图 id → 官方 id（`ideViewHostBridge`）

| `SidebarViewId` | 官方 view id | 说明 |
|---|---|---|
| `explorer` | `workbench.view.explorer` | 既有 |
| `search` | `workbench.view.search` | 既有 |
| `git` | `workbench.view.scm` | 命名差异（yuna 用 git） |
| `extensions` | `workbench.view.extensions` | 既有 |
| `problems` | `workbench.panel.markers` | 侧栏/面板双入口 |
| `workbench.view.extension.<id>` | 同名 | 扩展容器（本期新增；直接以官方 id 作为 `SidebarViewId`） |
| `ext:<containerId>` | 底部面板容器 | 仅 `PanelId` 使用（避免与侧栏联合冲突） |

### 8.3 容器位置映射（贡献 → yuna 落点）

| `viewsContainers` | 官方 `ViewContainerLocation` | yuna 宿主组件 | 注册动作 |
|---|---|---|---|
| `activitybar` | `Sidebar` | `EditorLeftSidebar` + `ExtViewContainerPanel` | 活动栏项 + 侧栏容器插槽 |
| `panel` | `Panel` | `EditorBottomPanel` | 新 tab（`ext:<containerId>`） |
| `secondarySidebar` | `AuxiliaryBar` | `AuxBarHost` | 新容器 tab（`registerAuxViewContainer`） |

---

## 附录 A：施工前置检查（逐项打勾）

- [ ] `extHostEntry.ts` 已接 `...createExtViewsServiceOverride()`（缺则 `$reveal` 不可用）。
- [ ] `extHostEntry.ts` 已接 `...createExtWebviewServiceOverride()`（[W]）。
- [ ] `registerIdeViewHostHandlers` 已在宿主装配处注册（sidebar/auxbar/panel 任一可见即上报）。
- [ ] `installIdeDocumentSaveWriter` 已在 `AppMainWorkspace` 装配（`fs:readFile/fs:writeFile`）。
- [ ] `IdeWebviewPanelService.resolveWebview` 已具备 resolver 匹配（或 [C] 包装层接管 `webviewEditorService` 键）。
- [ ] `IWebviewService.createWebviewOverlay` 返回值具备 `claim/release/setAnchorElement`（或 [C] 包装层接管 `webviewService` 键）。
- [ ] `contributes.views` / `contributes.customEditors` 隐式激活事件 patch 已生效（扩展注册前）。
- [ ] `typecheck:changed` / 定向 `lint` / `jest` / `rules:check` 全绿。

## 附录 B：提交与验收记录

- 分支：`feat/ide-ext-treeview-customeditor`（基于 `vite`）。
- 行为对照记录：`feat-ide-ext-treeview-customeditor-behavior-report.md`（同目录），逐条记录「官方锚点 → yuna 操作序列 → 结果 → 是否一致」。
- UI 完整性：交付说明中列明核对页面（活动栏扩展容器、树展开/选择、底部扩展面板、auxbar 扩展容器、自定义编辑器 tab、明暗双主题）。
