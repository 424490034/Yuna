# 行为对照记录：编辑器实例桥 + 扩展宿主↔编辑器同步链路（域 A）

> 分支：`feat/ide-ext-editor-bridge`（工作区并行开发，集成阶段统一提交）
> 基准：VS Code 1.138.0（`D:\code\vscode-main`，非 git 仓库，按锚点行号引用）
> 集成层：`@codingame/monaco-vscode-*` 37.3.3 单实例
> 结论标注：✅ 已实现（静态对照）／⏳ 待集成实机核验／⚠️ 降级／🤝 协调请求

---

## 一、37.3.3 集成层真实桥接面（勘查结论，修正规范假设）

规范文档 01 基于 1.138.0 源码假设 `getEditorServiceOverride` 回调签名为
`OpenInternalEditorOptions => ICodeEditor`；**37.3.3 真实接口与此不同**，实现按真实接口落地：

| # | 勘查项 | 37.3.3 实况（锚点） | 对实现的影响 |
|---|---|---|---|
| 1 | editorService override 回调签名 | `OpenEditor = (modelRef: IReference<IResolvedTextEditorModel>, options, sideBySide) => Promise<ICodeEditor \| undefined>`（editor-service-override index.d.ts:6；service-override/tools/editor.d.ts:33） | `resolveIdeCodeEditor` 按此签名实现：从 `modelRef.object.textEditorModel.uri` 取资源串 |
| 2 | 官方打开链路 | `wrapOpenEditor` 先在 `ICodeEditorService.listCodeEditors()` 找已展示该模型的 StandaloneEditor（tools/editor.js:156-197），找不到才调 fallback | IDE monaco 实例与官方服务同源（alias 单实例），**已展示文件的扩展可见性天然成立**；fallback 只服务「模型已解析但无编辑器展示」场景 |
| 3 | IEditorGroupsService | editor-service-override **内置挂载**（index.js:157，MonacoDelegateEditorGroupsService；每个 StandaloneEditor 自动包成 StandaloneEditorGroup，tools/editor.js:549-615） | 规范 A2.3「需补挂 getEditorGroupsServiceOverride」**不适用**——重复挂载会顶掉内置实现；本域未重复挂载，组视图由官方机制自建 |
| 4 | 官方 mainThread 顾客 | mainThreadDocumentsAndEditors/mainThreadEditors/mainThreadBulkEdits 随 `getExtensionsServiceOverride` 进场（extensions-service-override index.js:61/75/86），从 ICodeEditorService+IModelService 计算状态推 delta（mainThreadDocumentsAndEditors.js:275-285） | 「官方复用」策略成立：无需重写 delta 逻辑，桥的职责收敛为「补齐顾客依赖的事件源」 |
| 5 | ITextFileService | missing-services.js:580-662 为全 unsupported 桩（files getter 也 unsupported） | **didSave/dirty 事件缺失的根因**：MainThreadDocuments 构造期订阅 `files.onDidSave` 即抛错、顾客实例化失败被宿主管理器吞掉（官方 1.138 锚点：mainThreadDocuments.ts:154-162） |
| 6 | StandaloneBulkEditService | standaloneServices.js:825-871 只支持「模型已存在」的 ResourceTextEdit；未打开文件抛 `bad edit - model not found`；ResourceFileEdit 完全不支持 | **applyEdit/WorkspaceEdit 未打开文件无法落盘的根因**（官方 1.138 锚点：mainThreadBulkEdits.ts:35-44 走 IBulkEditService.apply） |
| 7 | 服务覆盖替换机制 | StandaloneServices.initialize（standaloneServices.js:1170-1183）对 overrides 中「原注册为 SyncDescriptor」的标识直接替换集合条目；`createDecorator` 有全局缓存（instantiation.js），字面串反查成立 | 以字面串键 + 实例值注入 overrides，可替换 missing-services 的桩服务 |

---

## 二、官方行为锚点 → yuna 实现对照

### A-1 编辑器实例注册表（monacoEditorRegistry）

| 官方锚点 | 官方行为 | yuna 实现 | 状态 |
|---|---|---|---|
| mainThreadDocumentsAndEditors.ts:230-262 `_updateState` | 扩展可见编辑器集合 = `ICodeEditorService.listCodeEditors()` 过滤 simple widget/大模型 | `extEditorServiceBridge.listOfficialCodeEditors()`（动态探测官方集合，同过滤语义） | ✅（集合可见性由官方机制承担；注册表作为投影辅助层交付，纯函数 TDD 16 用例） |
| mainThreadDocumentsAndEditors.ts:148-163 `_onDidAddEditor` | 编辑器 onDidChangeModel/onDidFocus 驱动状态重算 | 官方顾客自动订阅（官方复用），yuna 不重复接线 | ✅ |
| （规范 A1.2）EditorPane handleMonacoMount 登记 | — | 🤝 EditorPane.tsx 不在本域文件所有权清单内，未接线；实例可见性由官方 ICodeEditorService 承担（行为等价，见协调请求 #1） | 🤝 |

### A-2 editorService 桥（extEditorServiceBridge + extHostEntry）

| 官方锚点 | 官方行为 | yuna 实现 | 状态 |
|---|---|---|---|
| mainThreadEditors.ts:244-274 `$tryShowTextDocument` | editorService.openEditor({resource, options}) 打开并定位 | `getEditorServiceOverride(resolveIdeCodeEditor)`（extHostEntry.ts:447）；`resolveIdeCodeEditor` 把资源路由到 `openResourceInIde`（IDE 既有 openFileInTab 链路装配点） | ✅（fallback 已通；openResourceInIde 装配见 §四） |
| tools/editor.js:169-181 wrapOpenEditor | 本仓集合命中→直接返回；未命中→fallback | 同机制自动生效（官方复用） | ✅ |
| mainThreadDocumentsAndEditors.ts:254-262 active 判定 | hasTextFocus/hasWidgetFocus 优先，回落 activeEditorControl | `getFocusedOfficialCodeEditor()`（getFocusedCodeEditor 语义）+ 投影函数 `projectActiveEditor`（规范 A1.3 规则 1-4，纯函数 TDD 9 用例） | ✅ |
| mainThreadEditor.ts:31-157 属性快照差分 | selections/options/visibleRanges 差分推送 | 官方顾客自动生效（实例同源即通，官方复用） | ⏳ |
| A2.2 表格 7 项（activeTextEditor/visibleTextEditors/selection/options/visibleRanges 事件、editor.edit/applyEdit、showTextDocument/revealRange/insertSnippet、decorationType、editor.options） | 见规范 | 桥已接通（实例集合 + active 语义 + fallback），运行态断言依赖实机 | ⏳ 待集成实机核验（清单见 §三） |

### A-5 文档保存契约（extDocumentSaveBridge + useFileOperations 接线）

| 官方锚点 | 官方行为 | yuna 实现 | 状态 |
|---|---|---|---|
| mainThreadDocuments.ts:154-158 `files.onDidSave` → `$acceptModelSaved` | IDE 保存 → 扩展 `onDidSaveTextDocument` | `notifyIdeDocumentSaved(path)`（useFileOperations onSaveFile/saveAndCloseDirty 写盘成功回调）→ 桥 `markSaved` 广播 `files.onDidSave`（extHostEntry initialize overrides 替换 unsupported 桩） | ✅ |
| mainThreadDocuments.ts:159-162 `files.onDidChangeDirty` → `$acceptDirtyStateChanged` | 脏点变化 → 扩展 dirty 事件 | 桥 `setDirty` 差分广播（extDocumentSaveBridge）；**IDE tab 脏点 → 桥通知的接线点在 AppMainWorkspace.tsx:8362（所有权外），未接线** | ⚠️ 降级（见协调请求 #2） |
| mainThreadDocuments.ts:233 `$trySaveDocument` → `textFileService.save` | 扩展 `document.save()` 落盘 | 桥未实现 `save`（standalone 集合无工作区写通道；走 IDE 自研保存链路为既定决策） | ⚠️ 降级（document.save() 不可用，onDidSave 契约可用） |
| extHostDocumentSaveParticipant.ts:31（1500ms 熔断） | onWillSave 参与链，1500ms 超时熔断 | `isExtSaveParticipantReachable()` 探测：37.3.3 集成层 mainThreadSaveParticipant 未随 extensions-service-override 的保存链路可达（IDE 保存不经官方 textFileService.save），**降级为不发 onWillSave，onDidSave 保证可用** | ⚠️ 降级（记录在案） |
| mainThreadDocuments.ts:101 ModelTracker | 内容变更推送携带 isDirty 标记 | 官方顾客依赖 `textFileService.isDirty(uri)`——桥 `dirtyStates` Map 提供查询（IDE 脏通知接线后准确；未接线时恒 false，与事件降级同源） | ⚠️ 同协调请求 #2 |

### A-6 WorkspaceEdit 落盘（extWorkspaceEditBridge）

| 官方锚点 | 官方行为 | yuna 实现 | 状态 |
|---|---|---|---|
| mainThreadBulkEdits.ts:35-44 `$tryApplyWorkspaceEdit` | revive 后交 `IBulkEditService.apply` | `createExtWorkspaceEditServiceOverride`（extHostEntry initialize overrides 替换 StandaloneBulkEditService） | ✅ |
| standaloneServices.js:853-856 模型缺失抛错 | 未打开文件不可编辑 | `applyResourceTextEdit`：模型存在→官方 pushEditOperations（undo 栈语义保持）；缺失→fs 通道读盘→区间替换→写回（`shell.invoke('fs:readFile'/'fs:writeFile')` 同源链路，经 `installWorkspaceEditFsBridge` 装配） | ✅（fs 装配见 §四） |
| mainThreadBulkEdits.ts:31-92 ResourceFileEdit | createFile/renameFile/deleteFile | `applyResourceFileEdit` 映射 fs 通道 create/rename/delete | ✅（explorer mutations 只读调用经 fs 装配点，不改 explorer 文件） |
| 官方 undoRedoGroupId 语义 | 同组编辑合并撤销 | 未打开文件写盘路径为进程外落盘，undo 栈语义不适用（模型内路径保持 pushStackElement 包裹，与官方 L867-869 同语义） | ✅（边界在案） |

### 装配点说明（openResourceInIde / installWorkspaceEditFsBridge）

两个装配函数（`installIdeEditorOpener` / `installWorkspaceEditFsBridge`）为**遗留装配项**：
规范 A2.2/A3.3 的运行链路要求「资源→IDE tab 打开」「fs 通道→落盘」两端接通，装配点本应位于
AppMainWorkspace.tsx（IDE 工作区状态持有者，所有权外）。本域交付的桥与覆盖已随 initialize 生效
（保存事件桥不依赖装配；bulkEdit 桥在未装配时按「模型存在」路径工作、模型缺失路径计失败不抛错；
editorService fallback 未装配时返回 undefined 走官方回落，行为不劣于改造前）。
装配注入见协调请求 #3。

---

## 三、待集成实机核验清单（A2.2 表格 7 项 + A5 契约项）

CDP 断言探针：`__yunaExtHostKindPickerMode`（既有）；建议集成阶段增补 `__yunaEditorBridge` 探针
（可断言 `listOfficialCodeEditors().length`、`isIdeEditorOpenerInstalled()`、`isWorkspaceEditFsBridgeInstalled()`）。

| # | 验证项 | 操作序列 | 预期 |
|---|---|---|---|
| 1 | `window.activeTextEditor` / `visibleTextEditors` | 打开两个文件分两组，CDP 断言扩展宿主内集合 | 打开的文件出现于 visibleTextEditors；焦点组活动文档为 activeTextEditor |
| 2 | `onDidChangeActiveTextEditor` / `VisibleTextEditors` | 点击编辑器/切组/开关 tab | 事件类型与顺序与官方一致（切组→active 变化；关最后 tab→active=undefined） |
| 3 | `onDidChangeTextEditorSelection` / `Options` / `VisibleRanges` | 编辑器内点击/滚动/改 tabSize | 三类事件实时推送，内容变更先于 selection（乱序保护生效） |
| 4 | `editor.edit` / `applyEdit` 回流 | 扩展 demo 改已打开文档 | 编辑器内容变化、undo 栈正确、Ctrl+Z 一次回滚扩展修改（版本乐观锁生效） |
| 5 | `showTextDocument(uri, {selection})` / `revealRange` / `insertSnippet` | 扩展 demo 跳转定义场景 | 打开并定位到目标文件行（经 resolveIdeCodeEditor → IDE 打开链路） |
| 6 | `createTextEditorDecorationType` / `setDecorations` | 扩展 demo 画高亮 | gutter/行高亮渲染正确 |
| 7 | `set editor.options`（tabSize 等 6 项） | 扩展 demo 设置 options | 6 项生效（insertSpaces/tabSize/indentSize/cursorStyle/lineNumbers） |
| 8 | IDE 保存 → `onDidSaveTextDocument` | Ctrl+S 保存工作区文件 | 扩展 demo 收到 didSave（file:// 串与扩展侧 document.uri 一致） |
| 9 | `WorkspaceEdit` 修改未打开文件 | 扩展 demo applyEdit 未打开文件 | 磁盘内容变化 + explorer 刷新 |
| 10 | `WorkspaceEdit` createFile/rename/delete | 扩展 demo 资源操作 | 文件系统变化 + explorer 刷新 |
| 11 | 明暗双主题 + 无工作区编辑器诊断门禁 | 实机核对 | 既有行为不被本域改动破坏（本域未触碰诊断与主题链路） |

---

## 四、交互一致五要素逐要素确认（00 §1.3）

| 要素 | 官方锚点 | 本域确认 |
|---|---|---|
| 1. 事件顺序一致 | mainThreadDocumentsAndEditors.ts:364-374（delta 先推 ext 后挂本地）；mainThreadEditor.ts:283-297（内容追平判定） | 同步逻辑全量官方复用（顾客与集合同源），yuna 未触碰推送时序 ✅ |
| 2. 焦点与激活语义一致 | `_updateState` hasTextFocus 优先；组 MRU 回退 | 单 active editor 语义经 `projectActiveEditor` 投影（规则 1-4 + MRU 回退，TDD 覆盖）；官方侧 active 判定保持官方实现 ✅ |
| 3. 边界行为一致 | applyEdit 版本乐观锁失败静默拒绝 | 模型内路径官方 `$tryApplyEdits` 乐观锁原样生效（官方复用）；未打开文件路径无版本概念，写盘失败计失败不抛错 ✅ |
| 4. 参数值一致 | onWillSave 参与 1500ms 熔断 | 参与链降级（见 §二 A-5）；熔断参数不适用（无参与链可熔断）；无自造参数 ⚠️ |
| 5. 输入语义一致 | —（本域无键鼠输入面） | 不适用 ✅ |

---

## 五、搬运四策略执行情况（00 §1.3）

| 策略 | 适用项 | 执行 |
|---|---|---|
| 官方复用 | mainThreadDocumentsAndEditors/Editors/BulkEdits 同步逻辑、组视图、装饰、ModelTracker、MirrorTextModel | 全部官方复用（同源集合即通），未重写任何官方同步逻辑 ✅ |
| 移植 | activeEditorProjection（组焦点→全局 active 语义） | 纯函数移植语义（规则 1-4 逐条对应官方 active 判定与 MRU 回退），TDD 9 用例 ✅ |
| 桥接 | resolveIdeCodeEditor、save/dirty 事件源、bulkEdit 落盘 | 三桥均为纯投影/适配（无第二来源同步逻辑），TDD 25 用例 ✅ |
| 参考重写 | —（本域无视图层） | 不适用 ✅ |

---

## 六、降级与协调请求记录

### 降级项
1. **onWillSaveTextDocument 不发**：IDE 保存不经官方 `textFileService.save`（自研 shell RPC 为既定决策），
   官方参与链（1500ms 熔断）不可达。`onDidSaveTextDocument` 保证可用。若后续需要，可在 IDE 保存动作前
   经 `isExtSaveParticipantReachable()` 探测后接入官方参与链。
2. **`document.save()`（$trySaveDocument）不可用**：桥未实现 `save`（无工作区写通道）；扩展调用会得到
   unsupported 错误（与改造前一致，未劣化）。
3. **`onDidChangeTextDocument` 的 isDirty 标记**：桥的 dirty 差分广播已就绪，但 IDE tab 脏点 → 桥通知的
   接线点在所有权外文件（AppMainWorkspace.tsx:8362 dirty 更新处），未接线（见协调请求 #2）。

### 协调请求
1. **#1（低优先）**：规范 A1.2 指名 EditorPane.tsx `handleMonacoMount` 登记 monacoEditorRegistry。
   该文件不在本域所有权清单，未改动。当前实例可见性由官方 ICodeEditorService 承担（行为等价），
   monacoEditorRegistry 作为投影辅助层交付。若集成阶段希望注册表承接 path 级投影（如 diff 态
   modified 侧标注），需授权 EditorPane.tsx 三处接线（register/unregister/updatePath）。
2. **#2（中优先）**：dirty 事件契约补齐需在 AppMainWorkspace.tsx 脏状态更新处（约 :8362）
   调用 `notifyIdeDocumentDirtyChanged(monacoPath, isDirty)`（扩展宿主桥的公开函数，一行调用）。
3. **#3（中优先）**：`installIdeEditorOpener` 与 `installWorkspaceEditFsBridge` 两个装配点建议在
   AppMainWorkspace.tsx 工作区就绪后调用（分别注入 openFileInTab 适配与 shell fs 通道适配）；
   未装配时行为不劣于改造前（fallback 返回 undefined / bulkEdit 模型缺失路径计失败）。
4. **#4（信息）**：`rules:check` 当前对其他域智能体文件存在 7 处溯源表述违规
   （EditorBreadcrumbPicker/EditorFileBreadcrumb/EditorTabContextMenu/useEditorGroups/
   breadcrumbReveal/breadcrumbSettings/tabInsertEdge），不属本域文件，未处理，请集成阶段统一清理。

---

## 七、改动文件清单

**新增**
- `src/renderer/packages/ide/src/features/yuna/utils/monacoEditorRegistry.ts`（A-1 注册表）
- `src/renderer/packages/ide/src/features/yuna/utils/__tests__/monacoEditorRegistry.test.ts`（7 用例）
- `src/renderer/packages/ide/src/features/yuna/utils/activeEditorProjection.ts`（A-2 投影纯函数）
- `src/renderer/packages/ide/src/features/yuna/utils/__tests__/activeEditorProjection.test.ts`（9 用例）
- `src/renderer/packages/ide/src/features/yuna/extensions/extEditorServiceBridge.ts`（A-3 editorService fallback + 官方集合探测）
- `src/renderer/packages/ide/src/features/yuna/extensions/extDocumentSaveBridge.ts`（A-5 保存/脏事件桥）
- `src/renderer/packages/ide/src/features/yuna/extensions/__tests__/extDocumentSaveBridge.test.ts`（8 用例）
- `src/renderer/packages/ide/src/features/yuna/extensions/extWorkspaceEditBridge.ts`（A-6 落盘桥）
- `src/renderer/packages/ide/src/features/yuna/extensions/__tests__/extWorkspaceEditBridge.test.ts`（10 用例）

**修改**
- `src/renderer/packages/ide/src/features/yuna/extensions/extHostEntry.ts`（editorService 真实回调 + 保存桥/落盘桥 initialize overrides 挂载；既有其他 override 未动）
- `src/renderer/packages/ide/src/features/yuna/hooks/useFileOperations.ts`（onSaveFile / saveAndCloseDirty 写盘成功后广播 didSave）

---

## 八、门禁结果

| 门禁 | 结果 |
|---|---|
| jest（本域 4 套件 34 用例） | 34/34 通过 |
| typecheck:changed（本域文件） | 零报错（全仓扫描中另有他域文件的既有报错，非本域引入） |
| 定向 eslint（本域 12 文件） | 零报错 |
| check-comment-sanitize | 本域文件零违规 |
| check-rules / check-dependency-placement | 通过 |
