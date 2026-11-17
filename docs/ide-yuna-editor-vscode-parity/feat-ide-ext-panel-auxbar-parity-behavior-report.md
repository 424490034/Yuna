# 域 F 行为对照报告：通用底部面板 + 辅助侧栏 + 拖出窗口

> 分支：`feat/ide-ext-panel-auxbar-parity`（域 F）
> 基准：VS Code 1.138.0（`d:\code\vscode-main`）
> 验收基线：docs/ide-yuna-editor-vscode-parity/00-overview.md §4.2（交互一致五要素 §1.3）
> 状态：代码实现完成；「待集成实机核验」项见 §6。

## 1. 官方行为锚点与 yuna 实现

| # | 官方行为锚点（vscode-main 1.138.0） | 官方行为 | yuna 实现 | 一致性 |
|---|---|---|---|---|
| F-1 | `browser/parts/panel/panelPart.ts:36-227`（PanelPart：tab 化复合面板 + activepanelid 持久化 + 右键菜单） | 面板 tab 化；活动面板 id 存 storage；右键菜单含显示视图/隐藏面板 | `components/editor/debugPanel/EditorBottomPanel.tsx` 重构为通用 tab 宿主 + `panels/panelRegistry.ts` 注册表；活动面板持久化键 `yuna:editor-panel-tab-v1`（沿用既有键，terminal/debug 原值兼容）；内置序：问题/输出/终端/调试 | 结构一致（详见 §2.1） |
| F-2 | `contrib/markers/browser/*` Problems 视图 | markers 聚合树 + 严重度过滤 + 行跳转；侧栏/面板双入口同源 | `panels/ProblemsPanel.tsx` 复用 `useWorkspaceProblems` 数据链路（与侧栏 `EditorProblemsSidebarSection` 完全同源）；分组树 + 严重度徽标 + 行跳转 | 数据同源一致 |
| F-3 | `contrib/output/browser/outputServices.ts:356-369`（注册表监听建通道）+ `api/browser/mainThreadOutputService.ts:56-65`（扩展通道命名） | 通道注册表幂等注册 + `extension-output-<extId>-#<n>-<label>` 命名 + 内容缓冲 | `utils/outputChannelRegistry.ts`（TDD：注册/命名/缓冲上限/事件）+ `panels/OutputPanel.tsx`（通道下拉 + 内容 + 自动滚动）+ `extensions/extOutputChannels.ts`（内置通道 + consoleForward 双写 + override 片段） | 命名/幂等语义一致；官方 override 复用不可达（见 §5 协调请求 CR-1） |
| F-4 | `panelActions.ts:280-315`（toggleMaximizedPanel）+ `panelPart.ts:187-193`（Hide Panel 菜单） | 最大化 toggle；双击分隔条；右键隐藏面板 | `EditorBottomPanel`：双击分隔条 toggle 最大化（持久化 `yuna:editor-panel-maximized-v1`）+ `.is-maximized` 充满布局；关闭按钮（Hide Panel 语义）保留；tab 右键菜单本期占位（见 §6 实测项） | 最大化/关闭一致 |
| F-5 | `browser/parts/auxiliarybar/auxiliaryBarPart.ts:45-301`（AuxiliaryBarPart：容器 tab + 宽度 + activepanelid） | auxbar 停靠视图容器；顶部 tab 列表；宽度拖拽持久化 | `components/auxbar/auxViewContainerRegistry.ts`（容器注册表，官方描述符结构）+ `AuxBarHost.tsx`（tab 列表/把手/宽度）+ `hooks/useAuxBarContainers.ts`（活动/宽度/显隐持久化，最小宽 170px 官方原值） | 结构一致 |
| F-6 | `auxiliaryBarPart.ts:233-261`（Move To 辅助侧栏联动 + Hide Secondary Side Bar） | 活动栏容器可 Move 到 auxbar；显隐 toggle | `useAuxBarContainers.openContainer`（显示 + 激活，活动栏联动入口）；显隐把手 `ref-auxbar-close`；活动栏 Move To 菜单接线属域 E 菜单体系（协调请求 CR-3） | 入口语义一致；活动栏侧待域 E 接线 |
| F-7 | `editorTabsControl.ts:522-550`（maybeCreateAuxiliaryEditorPartAt）+ `editorActions.ts:2604-2674`（Move/Copy into New Window） | 光标未出窗口不开窗（防误触）；开窗位置 = 释放点 - 影像偏移（标题栏 30px 补偿）钳显示器左/上；move 旧窗关、copy 旧窗留 | `utils/dragOutWindow.ts`（TDD：`isDragOutToNewWindow` 闭区间判定 + `resolveDragOutBounds` 30px 补偿 + 钳左/上）+ `hooks/useEditorDragOutWindow.ts`（判定 + IPC + move/copy 语义）+ 主进程 `routerWin/ide/editorWindow.ts`（新窗创建，query 携带文档/move 标记，最小 900×600 官方 IDE 常量） | 判定/定位/语义一致 |
| F-8 | 验收清单（06 §4） | — | 门禁全过（§4）；实测项 §6 | — |

## 2. 交互一致五要素逐要素确认（00 §1.3）

### 2.1 事件顺序一致
- Output 通道：注册先于内容（registry.registerChannel → buffer append）；面板激活时先订阅后渲染，append 事件驱动刷新（非轮询）。✅
- 面板切换：activeTab 状态先更新、持久化后写（与官方 setActiveChannel → storage.store 同序）。✅
- 拖出窗口：先判定（防误触）→ 后开窗 → 再 move/copy（官方 onGroupDragEnd → maybeCreateAuxiliaryEditorPartAt → mergeGroup 同序）。✅

### 2.2 焦点与激活语义一致
- 新窗创建后 `show + focus`（官方 createAuxiliaryEditorPart 后 `targetGroup.focus()` 同语义）。✅
- 面板活动 tab 全局唯一且持久化（官方 activepanelid）。✅

### 2.3 边界行为一致
- 拖出防误触：聚焦窗口内释放不开窗；未聚焦窗口一律放行；窗口矩形闭区间判定（含四边缘点不开窗）。官方原语义复现（editorTabsControl.ts:525-528）。✅
- 缓冲上限截断：超限从头丢弃旧内容（保守截断语义，官方按文件承载本地版取固定上限）。✅

### 2.4 参数值一致
- auxbar 最小宽度 170px（auxiliaryBarPart.ts:53 minimumWidth）。✅
- 拖出新窗标题栏补偿 30px（editorTabsControl.ts:532 原值）。✅
- 新窗最小 900×600（既有 IdeWindow 常量，官方辅助编辑器窗无更小约束）。✅
- 面板高度既有 120px 最小 / 0.65 比例上限（沿用既有 IDE 常量）。✅

### 2.5 输入语义一致
- 双击分隔条 = 最大化 toggle（官方 toggleMaximizedPanel + 双击 sash 同语义）。✅
- move/copy：Ctrl 拖复制语义（Win/Linux）在 tab 拖拽层由域 C 交互承载，本域 openEditorInNewWindow 以 `move` 显式参数表达。✅

## 3. yuna 实测操作序列（已实机验证项标注）

代码级验证已过；涉及渲染实机的项见 §6。

## 4. 门禁结果

| 门禁 | 结果 |
|---|---|
| jest（outputChannelRegistry + dragOutWindow） | 16 passed / 16 total ✅ |
| typecheck | 本域全部文件零报错 ✅（仓库现存其他域并行中的文件报错与本域无关） |
| 定向 eslint（14 个本域文件） | 零报错 ✅ |
| rules:check | 本域文件零违规 ✅（现存 6 处违规均在其他域文件：EditorTabContextMenu/extDocumentSaveBridge/extWorkspaceEditBridge/breadcrumbReveal/tabInsertEdge） |

## 5. 协调请求（集成阶段处理）

| # | 需求 | 原因 | 承接方 |
|---|---|---|---|
| CR-1 | `extensions/extHostEntry.ts` 挂载 `getOutputServiceOverride()` 配置片段（展开进 initialize 服务集合），并把 `extOutputChannels.registerExtensionOutputChannel` 接为扩展 `createOutputChannel` 落点 | extHostEntry.ts 归域 A 独占 | 域 A / 集成阶段 |
| CR-2 | `src/main/consts/index.ts` 的 `IpcMainKey` 枚举新增 `IdeEditorWindowCreate = 'ide-editor-window-create'`；`src/main/ipcRenderer/index.tsx`（或 main.ts 装配处）调用 `registerEditorWindowIpc()`（自 `routerWin/ide/editorWindow` 导入） | 两者均为既有共享文件，本域只新增不改旧；本模块现以本地通道名常量自注册，枚举迁移时同步改 `IDE_EDITOR_WINDOW_CREATE_CHANNEL` 引用即可 | 集成阶段 |
| CR-3 | 活动栏容器右键「Move To 辅助侧栏」菜单项接线：调用 `useAuxBarContainers().openContainer(id)`（域 E 活动栏菜单体系） | 活动栏归域 E | 域 E |
| CR-4 | tab 右键「Move/Copy Editor into New Window」菜单接线：调用 `useEditorDragOutWindow().openEditorInNewWindow`（域 C tab 菜单体系，承接 C2.7 占位） | tab 菜单归域 C | 域 C |
| CR-5 | `EditorMainPanel.tsx`（既有文件）向 `EditorBottomPanel` 传入 `folders/workspace/onOpenProblem` 使 Problems 面板激活（新增 props 均可选，不传则 Problems tab 显示空态不报错） | EditorMainPanel 归编辑器装配层（域 B 相关），本域不改旧 | 集成阶段 |
| CR-6 | i18n `messages.zh-CN.ts` / `messages.en.ts` 补充文案键：`app.panelProblems`（问题）/ `app.panelOutput`（输出）/ `app.outputChannelSelect` / `app.outputNoChannels` / `app.outputEmpty` / `app.auxBarAria` / `app.auxBarTabsAria` / `app.auxBarHide` / `app.auxBarResizeAria`（缺键时 t() 回落键名，不阻断） | i18n 文件共享 | 集成阶段 |

## 6. 待集成实机核验项

- [ ] 面板四 tab（问题/输出/终端/调试）切换 + 会话 PTY 存活（切 tab 不销毁）。
- [ ] 双击分隔条最大化生效 + 重开面板保持最大化态（持久化键生效）。
- [ ] Problems 面板与侧栏数据一致 + 行跳转（依赖 CR-5 接线）。
- [ ] 扩展 `createOutputChannel` 输出现在 Output 面板通道下拉（依赖 CR-1 接线）。
- [ ] auxbar 显隐把手/宽度拖拽/持久化；Agent 容器渲染（依赖宿主装配 `installAgentAuxPropsProvider` + AuxBarHost 挂载点接线）。
- [ ] 扩展声明 auxiliarybar 视图容器：webviewView 可达性验证（37.3.3 官方包含 `contrib/webviewView` 目录但缺 output contribution 同型装配面，占位降级策略已预留——容器不注册即不显示，无报错）。
- [ ] tab 拖出窗口外释放 → 新窗打开文档（move 旧窗关闭、copy 旧窗保留）；窗口内释放不开窗（依赖 CR-2 IPC 注册 + CR-4 菜单/拖拽接线）。
- [ ] 新窗编辑保存/脏状态/关闭无残留（依赖 editorWindow query → 渲染层 `editorWindow=1` 模式解析接线——渲染层新窗文档装载入口属域 A 编辑器装配，记录为遗留问题 §7）。
- [ ] 明暗双主题走查（样式全部 `--void-*` 令牌 + 浅色覆盖已备）。

## 7. 遗留问题

| # | 问题 | 处置建议 |
|---|---|---|
| L-1 | 新窗 `editorWindow=1` query 的渲染层文档装载（读取 editorDocs/editorMove 并挂载编辑器区）未接线——涉及编辑器装配主链路（域 A/B 所有权） | 集成阶段由域 A 在 IDE 入口按 query 参数装载；IPC 窗口创建链路已备齐 |
| L-2 | `getOutputServiceOverride` 官方复用不可达：monaco-vscode-api 37.3.3 未打包 output contribution（无 MainThreadOutputService 实现），扩展通道桥以本地注册表等价承接（命名/幂等/缓冲语义对齐官方） | 后续升级 monaco-vscode-api 含 output 贡献包时可切官方 override；本域接口已按官方 IOutputChannel/IOutputService 形状设计 |
| L-3 | tab 右键菜单（显示视图/隐藏/移动到辅助侧栏）本期占位 | 官方 PanelTitle 菜单语义，待面板菜单体系（域 C/E 菜单框架）接线 |
| L-4 | 面板 position（bottom/left/right）仅 bottom（对齐默认），菜单项占位 | 官方默认即 bottom，低优先 |
| L-5 | jest .bin 未链接（`pnpm test` 报 jest not recognized，仓库环境问题非本域引入） | 集成阶段重装依赖修复；测试经 jest bin 直跑验证 |
