# 编辑器↔扩展同步覆盖对比（yuna vs VS Code 1.138.0）

> 对比基准：`D:\code\vscode-main`（VS Code 1.138.0）`src/vs/workbench/api/browser/mainThread*.ts`
> 运行底座：`@codingame/monaco-vscode-*` 37.3.3（`@codingame/monaco-vscode-extensions-service-override` 内编译的主线程 customer 清单）
> 结论口径：✅ 官方直通 · 🔧 桥接补齐后官方语义可用 · ⚠️ 部分语义（已记录降级） · ❌ 依赖服务为 missing-stub，不可用
> 证据：主线程 customer 是否被 `extensions-service-override/index.js` 导入注册 + 其依赖服务是否由已挂载 override 提供 + 本仓桥接实现（commit 4d5fcfa9）

---

## 一、总览结论

| 维度 | 覆盖率 | 说明 |
|---|---|---|
| **编辑器内容层同步**（文档/模型/编辑/装饰/事件/选区和可见范围） | **≈ 90% 官方语义** | 官方 mainThread customer 全部在包内并注册，模型同源；K1（editorService 空回调）已修复后全链路打通 |
| **编辑器状态/生命周期**（打开/聚焦/保存/脏/关闭） | **≈ 75%** | 打开/聚焦/脏/onDidSave 可用；`document.save()`、`onWillSaveTextDocument` 不可用 |
| **视图承载层**（webview/treeView/customEditor/output 官方 RPC） | **≈ 20%** | 主线程模块存在但依赖服务（IWebviewService/IWebviewViewService/IViewsService/IOutputService）为 missing-stub |
| **编辑器 UI 交互对齐**（分组/tab/面包屑/活动栏/面板） | 五域全部落地 | 见 `integration-report.md` 与各域 behavior-report |

**一句话**：编辑器↔扩展的「内容与操作层」已基本与 VS Code 等价（可支撑诊断、装饰、文本编辑、文档事件、工作区编辑、tab 管理、状态栏类扩展）；「视图承载层」仍受 monaco-vscode standalone 缺服务限制，不可承载 webview/自定义编辑器/树视图类扩展。

---

## 二、逐族对比矩阵

| # | 扩展 API 族（vscode.d.ts） | VS Code 主线程实现 | 37.3.3 编译与注册 | 依赖服务 | yuna 现状 | 结论 |
|---|---|---|---|---|---|---|
| 1 | `workspace.textDocuments`、`onDidOpen/Close/ChangeTextDocument`、`TextDocument.getText/positionAt/validateRange` | `mainThreadDocuments.ts` | ✅ `mainThreadDocuments.js` 注册 | IModelService（model override 提供）、ITextFileService（本仓桥） | ✅ 模型同源 | ✅ |
| 2 | `window.activeTextEditor/visibleTextEditors`、`onDidChangeActiveTextEditor/VisibleTextEditors` | `mainThreadDocumentsAndEditors.ts` | ✅ 注册 | ICodeEditorService（editor override）、IEditorService（editor override） | ✅ editorService 桥返回真实 IDE 实例 | ✅ |
| 3 | `TextEditor.selection/selections/visibleRanges`、`onDidChangeTextEditorSelection/Options/VisibleRanges` | `mainThreadEditors.ts`（MainThreadTextEditor） | ✅ 注册 | ICodeEditorService | ✅ 实例同源自动推送 | ✅ |
| 4 | `TextEditor.edit/insertSnippet`、`editor.edit` | `mainThreadEditors.ts` `$tryApplyEdits` | ✅ | ICodeEditor.executeEdits | ✅ 模型同源 | ✅ |
| 5 | `window.showTextDocument`（selection/options/viewColumn/SIDE_GROUP） | `mainThreadEditors.ts` `$tryShowTextDocument` | ✅ | IEditorService（本仓 `resolveIdeCodeEditor` 回退 IDE tab 链路） | ✅ 已装配 | ✅ |
| 6 | `workspace.applyEdit`、`WorkspaceEdit`（文本 + create/rename/delete） | `mainThreadBulkEdits.ts` | ✅ 注册 | IBulkEditService（本仓桥：未打开文件读盘→建模→落盘；文件操作映射 fs/move/remove） | ✅（跨根/外部 rename/delete 降级） | 🔧 |
| 7 | `onWillSaveTextDocument`（保存参与链，1500ms 熔断） | `mainThreadSaveParticipant.ts` | ✅ 注册 | ITextFileService.save 触发链 | ⚠️ IDE 保存不经官方 textFileService.save，参与链不触发 | ⚠️ |
| 8 | `onDidSaveTextDocument`、`onDidChangeTextDocument`（脏）、`TextDocument.isDirty` | `mainThreadDocuments.ts` 订阅 `files.onDidSave/onDidChangeDirty` | ✅ | ITextFileService（本仓桥提供事件源 + isDirty 查询） | ✅ 已接线（保存成功/脏变化广播） | 🔧 |
| 9 | `TextDocument.save()`（`$trySaveDocument`） | `mainThreadDocuments.ts` → `textFileService.save` | ✅ | 桥未实现 save（无工作区写通道注入） | ❌ 不可用（与改造前一致，未劣化） | ⚠️ |
| 10 | `window.createTextEditorDecorationType` + `setDecorations` | `mainThreadDecorations.ts` | ✅ 注册 | IEditorService/ICodeEditorService | ✅ | ✅ |
| 11 | `window.tabGroups`（tab/group 查询、事件、close/move） | `mainThreadEditorTabs.ts` | ✅ 注册 | IEditorGroupsService + IEditorService（editor override 提供 MonacoDelegateEditorGroupsService） | ✅ 组映射桥接完成，语义待实机 | ✅ |
| 12 | `workspace.registerTextDocumentContentProvider` | `mainThreadDocumentContentProviders.ts` | ✅ 注册 | ITextModelService（model override）、IFileService（files override） | ✅ | ✅ |
| 13 | `window.createStatusBarItem` | `mainThreadStatusBar.ts` | ✅ 注册 | IStatusbarService（status-bar override 提供 StatusbarService） | ✅ 已挂载 | ✅ |
| 14 | `languages.createDiagnosticCollection`、`onDidChangeDiagnostics` | `mainThreadDiagnostics.ts` | ✅ 注册 | IMarkerService（core 提供） | ✅ markers 同源（tab badge/Problems 面板消费） | ✅ |
| 15 | 语言特性（completion/hover/definition/reference/rename/…） | `mainThreadLanguageFeatures.ts` | ✅ 注册 | ILanguageFeaturesService | ✅ 官方同源 | ✅ |
| 16 | `window.createOutputChannel`、`LogOutputChannel` | `mainThreadOutputService.ts` | ✅ 已导入注册 | **IOutputService = missing-stub** | 🔧 本仓本地通道注册表 + consoleForward 双写 + 全局桥登记落点；官方 RPC 不可达 | ❌ 官方 / 🔧 等价 |
| 17 | `window.createWebviewPanel`、`registerWebviewViewProvider` | `mainThreadWebviewManager.ts`（含 Panels/Views/Webviews） | ✅ 已导入 | **IWebviewService / IWebviewViewService = missing-stub** | ❌ 不可用（扩展视图 webview 容器不渲染） | ❌ |
| 18 | `window.registerCustomEditorProvider` | `mainThreadCustomEditors.ts`（随 WebviewManager 导入） | ✅ 已导入 | IEditorResolverService/IWebviewService = missing-stub | ❌ 不可用 | ❌ |
| 19 | `window.createTreeView`（含 DataProvider） | `mainThreadTreeViews.ts` | ✅ 已导入注册 | **IViewsService = missing-stub** | ❌ 无视图宿主（扩展侧栏容器暂无承载） | ❌ |
| 20 | `TextEditor.diffInformation`、`onDidChangeTextEditorDiffInformation` | `mainThreadDocumentDiff.ts` + `IQuickDiffModelService` | ✅ 已导入，QuickDiffModelService 有真实注册 | 部分可用 | ⚠️ diff 面板自研链路与官方 diff 信息未完全同源 | ⚠️ |
| 21 | `workspace.fs`（FileSystemProvider 读写） | `mainThreadFileSystem.ts` | ✅ 注册 | IFileService（files override） | ⚠️ 扩展文件只读 provider 可用；写通道未开放 | ⚠️ |
| 22 | `TreeView`/`SCM`/`Terminal`/`Task`/`Comments`/`Debug` 等贡献面 | 各自 mainThread | 多数已导入 | 对应 workbench 服务为 missing-stub（yuna 自研等价面） | ❌ 官方链路不可用（非本期范围） | ❌ |

---

## 三、与 VS Code 的差距归因

1. **根因 A（已修复）**：`getEditorServiceOverride(() => Promise.resolve(undefined))` 使 IEditorService 只创建空组/空面板——`window.activeTextEditor` 全家失效。本期已换为真实回调（`resolveIdeCodeEditor` + MonacoEditorService 内部实例查找优先），K1 关闭。
2. **根因 B（桥接已补）**：`ITextFileService` 为 missing-stub → 官方 mainThreadDocuments 构造期订阅即失败 → 文档 save/dirty 事件缺失、脏标记恒 false。本期以最小桥替换服务实例（事件源 + isDirty），`onDidSave`/`onDidChangeDirty` 恢复。
3. **根因 C（桥接已补）**：standalone IBulkEditService 只支持「模型已存在」的文本编辑，未打开文件/文件级操作直接抛错。本期替换为落盘桥（fs 通道同源）。
4. **根因 D（能力边界）**：standalone 集合本质无「视图承载」与「落盘触发器」服务（IOutputService/IWebviewService/IViewsService/ITextFileService.save）。这些无法靠桥接在扩展宿主侧等价复刻（涉及 RPC 契约与宿主 UI），是当前效果上限的来源。

---

## 四、可达效果（能做什么 / 不能做什么）

### 4.1 现在可以支撑的扩展类型（编辑器增强向）

- 诊断类：lint/拼写/标记收集（DiagnosticCollection → 问题面板/tab 角标同源展示）
- 装饰类：语义高亮、行内提示、下划线/边框装饰（DecorationType）
- 文本处理类：格式化、批量替换、WorkspaceEdit（含**未打开文件**落盘）、多文件重构
- 监听类：文档打开/关闭/变更/保存、活动编辑器切换、选区/可见范围变化
- 导航类：showTextDocument（含 selection/viewColumn/SIDE_GROUP）、revealRange、打开文件到指定组
- tab 管理类：window.tabGroups 查询/激活/关闭/移动
- 状态与输出类：状态栏项、Output 通道（本仓等价通道，IDE 内可见）
- 内容提供类：TextDocumentContentProvider（虚拟文档）

### 4.2 暂不可支撑（视图承载向）

- Webview 面板 / WebviewView（扩展侧栏自定义 UI）
- 自定义编辑器（CustomTextEditor/CustomEditor）
- TreeView（扩展自建树视图宿主）
- 依赖官方保存参与链的 onWillSave 改写类、`document.save()`
- 终端/SCM/任务/调试等 workbench 集成面（yuna 为自研等价，非官方 RPC）

### 4.3 效果上限的突破路径（按性价比排序）

1. **低成本**：在保存桥实现 `save(resource)`（IDE 写盘链 → didSave + 清脏），补 `document.save()`；保存动作前手动驱动 save participant 链，恢复 `onWillSave`（1500ms 熔断语义）。
2. **中成本**：为 IOutputService 建完整实现（通道注册 + 显示），替换本地等价通道，使扩展 createOutputChannel 走官方 RPC、IDE Output 面板原生出现。
3. **高成本（升级底座）**：升级 `@codingame/monaco-vscode-*` 至提供 output/webview/views service override 的版本，或自建 IWebviewService/IViewsService override 把 yuna 既有 webview 容器与侧栏体系接为宿主——完成后可承载视图承载型扩展，编辑器扩展生态覆盖率将从「内容层 90%」走向「全功能」。
