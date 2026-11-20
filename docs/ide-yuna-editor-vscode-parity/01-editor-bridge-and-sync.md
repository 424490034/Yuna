# 域 A：编辑器实例桥 + 文档同步契约

> 目标：`vscode.window` 编辑器 API 全家可用——扩展能拿到 activeTextEditor/visibleTextEditors、收发 selection/options/visibleRanges 事件、`showTextDocument`/`revealRange`、`createTextEditorDecorationType`、applyEdit 回流与未打开文件落盘；文档 open/close/save/dirty 三方一致。
> VS Code 基准：`src/vs/workbench/api/browser/mainThreadDocumentsAndEditors.ts`、`mainThreadDocuments.ts`、`mainThreadEditors.ts`、`mainThreadEditor.ts`、`mainThreadBulkEdits.ts`、`common/extHostTextEditors.ts`、`extHostDocuments.ts`。

## A0. 搬运映射表（官方 → yuna）

> 搬运策略定义见 00 §1.3；本域以「官方复用 + 桥接」为主——同步逻辑一律用官方实现，yuna 只写投影。

| # | 官方源（vscode-main，1.138.0） | 官方职责 | yuna 落点 | 策略 |
|---|---|---|---|---|
| 1 | `api/browser/mainThreadDocumentsAndEditors.ts:114-274` 状态计算机 + `_onDelta`（L315-375） | 编辑器/文档增删 + active 切换收敛为单 delta，先推 ext 后挂本地 | **官方复用**：由 A1 注册表 + A2.2 挂载的官方服务驱动；yuna 不重写 delta 逻辑 | 官方复用 |
| 2 | `api/browser/mainThreadDocuments.ts:86-124` ModelTracker + 追平判定 | 模型内容事件→ext 推送、乱序保护 | **官方复用**：模型同源后自动生效 | 官方复用 |
| 3 | `api/browser/mainThreadEditor.ts:31-157` Properties 快照差分 + `updateProperties` 乱序保护 | selections/options/visibleRanges 差分推送 | **官方复用**：实例桥后自动生效 | 官方复用 |
| 4 | `api/browser/mainThreadEditors.ts:242-356` `$try*` 全套（edits/selections/options/reveal/show） | 扩展写路径 + 乐观锁 | **官方复用** | 官方复用 |
| 5 | `api/browser/mainThreadBulkEdits.ts:31-92` bulkEdit apply + DTO revive | WorkspaceEdit 应用 | **桥接**：官方 bulkEdit service 保留，未打开文件的资源操作投影到 yuna 写通道（A3.3） | 桥接 |
| 6 | `api/common/extHostDocumentData.ts` MirrorTextModel 镜像 | ext 侧只读快照 + version 推进 | **官方复用**（monaco-vscode 内置） | 官方复用 |
| 7 | `api/common/extHostDocumentSaveParticipant.ts:51-176` | onWillSave 参与链（1500ms 熔断） | **桥接**：IDE 保存动作前调官方 participant 链（A3.2）；不可达则降级并记录 | 桥接 |
| 8 | `api/browser/mainThreadDocumentContentProviders.ts` | 虚拟文档内容提供 | **官方复用**（挂载官方服务即通，虚拟文档 readonly 语义保持） | 官方复用 |
| 9 | `api/browser/mainThreadDecorations.ts:16-110` 装饰注册与微批队列 | TextEditorDecorationType 渲染 | **官方复用**：codeEditorService 同源后 `$trySetDecorations` 自动生效 | 官方复用 |
| 10 | `api/common/extHostTextEditor.ts:624-676` `_applyEdit` 区间校验 | 扩展编辑收集与序列化 | **官方复用** | 官方复用 |
| 11 | IDE 侧编辑器实例集合/焦点组语义 | — | `monacoEditorRegistry` + `activeEditorProjection`（A1/A1.3，纯函数移植语义） | 移植+桥接 |

## A1. 编辑器实例注册表

### A1.1 现状

- IDE 编辑器实例（@monaco-editor/react 的 ref）仅存于各 EditorPane 局部 `editorRef.current`，无全局注册表。
- 已有注册表均为模型/视图态/ diff 态：
  - `utils/monacoLiveModelRegistry.ts`：path → ITextModel（模型层已可支撑扩展读写模型）
  - `utils/monacoModelRegistry.ts`：(groupId,tabId) → viewState
  - `components/editor/diffEditorRegistry.ts`：groupId → IStandaloneDiffEditor

### A1.2 方案：新增 `utils/monacoEditorRegistry.ts`

```ts
/** 普通编辑器实例登记（groupId → IStandaloneCodeEditor） */
export interface MonacoEditorRegistryEntry {
  /** 所属编辑器组 id */
  groupId: string;
  /** 当前展示的 monacoDocumentPath（file:// 绝对路径串）；diff 态为 modified 侧 */
  path: string | null;
  /** Monaco 编辑器实例 */
  editor: monaco.editor.IStandaloneCodeEditor;
}

/** 登记/更新（EditorPane handleMonacoMount 时调用） */
export function registerMonacoEditor(entry: MonacoEditorRegistryEntry): void;

/** 注销（EditorPane 卸载 effect 调用） */
export function unregisterMonacoEditor(groupId: string): void;

/** 更新实例当前展示的文档路径 */
export function updateMonacoEditorPath(groupId: string, path: string | null): void;

/** 按 groupId 查询 */
export function getMonacoEditor(groupId: string): monaco.editor.IStandaloneCodeEditor | null;

/** 全量快照（含 path），供活动编辑器投影使用 */
export function getMonacoEditorSnapshot(): MonacoEditorRegistryEntry[];
```

登记时机：`EditorPane.tsx` 的 `handleMonacoMount`（普通态）与 `handleMonacoDiffMount`（diff 态，取 getModifiedEditor）；卸载 effect 注销；`useEditorCenterDerived` 的 path 切换 effect 同步 `updateMonacoEditorPath`。

### A1.3 活动编辑器投影（纯函数，TDD）

新增 `utils/activeEditorProjection.ts`：

```ts
/** 活动编辑器投影输入 */
export interface ActiveEditorProjectionInput {
  /** 焦点组 id（groupsApi.activeGroupId） */
  activeGroupId: string | null;
  /** 各组活动 tab 的 monacoDocumentPath（tabId → path 由调用方解析） */
  activeGroupTabs: Map<string, string | null>;
  /** 组是否锁定/只读态（锁定组不投影为活动编辑器） */
  lockedGroupIds: ReadonlySet<string>;
}

/** 活动编辑器投影输出 */
export interface ActiveEditorProjection {
  /** 活动组 id；空组/锁定组回落规则见下 */
  groupId: string | null;
  /** 活动文档路径；null 表示活动编辑器不是文本文档 */
  path: string | null;
}

/** 投影规则：
 * 1. activeGroupId 为空 → {null, null}
 * 2. 焦点组锁定 → 回落到 groupMruRef 栈中下一个非锁定且非空组
 * 3. 焦点组空（无 tab）→ {activeGroupId, null}（VS Code 语义：activeTextEditor === undefined）
 * 4. 其余 → {activeGroupId, activeTabPath}
 */
export function projectActiveEditor(input: ActiveEditorProjectionInput): ActiveEditorProjection;
```

语义决策（已定）：
- **单 active editor 语义**：VS Code 全局只有 1 个 activeTextEditor；yuna 是 N 组常驻，桥接层把「焦点组的活动 tab」投影成唯一 active editor。
- diff 态编辑器：投影为 modified 侧文档；`getDiffInformation` 走 `diffEditorRegistry`。
- 只读虚拟文档（Git 错误页等）：投影为其 path，selection 事件正常收发，`document.uri` 正常。

## A2. editorService 桥（extHostEntry.ts）

### A2.1 替换点

`extHostEntry.ts:439`：

```ts
// info 编辑器定位回调：官方 mainThreadEditors 用它把「编辑器组 id」解析为 ICodeEditor 实例
...getEditorServiceOverride(resolveIdeCodeEditor),
```

`resolveIdeCodeEditor`（新文件 `extensions/extEditorServiceBridge.ts`）：

```ts
/** editorService 定位回调：按官方 OpenInternalEditorOptions 解析出 IDE 内的 ICodeEditor */
async function resolveIdeCodeEditor(
  options: OpenInternalEditorOptions
): Promise<ICodeEditor | undefined>;
```

实现要点：
- `options.resource` → 以 `monacoDocumentPath` 规则（`useEditorCenterDerived.ts:94` 同款 `file://` 绝对路径串）换算目标路径 → `monacoLiveModelRegistry` 查模型 → 官方 `openEditor` 语义要求返回的编辑器**已展示该模型**：先经 editorGroups 既有打开链路（`openEditorInGroup(groupId, tabId, { preview })` 等价 API）打开/激活对应 tab，再从 `monacoEditorRegistry` 取实例返回。
- 无 `resource`（仅 group 定位）→ 返回焦点组实例。
- 打开失败/路径不在工作区 → `undefined`（官方回落逻辑接管）。

### A2.2 官方链路恢复清单（桥完成后自动生效，需逐项验证）

| 官方能力 | 依赖文件 | 验证方式 |
|---|---|---|
| `window.activeTextEditor` / `visibleTextEditors` | mainThreadDocumentsAndEditors `_computeState`（codeEditorService.onCodeEditorAdd 驱动） | CDP 断言 `__yunaExtHost*` 探针 + 扩展 demo |
| `onDidChangeActiveTextEditor` / `VisibleTextEditors` | 同上 delta | 同上 |
| `onDidChangeTextEditorSelection` / `Options` / `VisibleRanges` | mainThreadEditor 属性推送 | 扩展 demo 订阅 + 编辑器内点击/滚动 |
| `editor.edit` / `applyEdit` 回流 | `$tryApplyEdits` → executeEdits（versionId 乐观锁） | 扩展 demo 改文档 |
| `showTextDocument` / `revealRange` / `insertSnippet` | `$tryShowTextDocument` → resolveIdeCodeEditor | 扩展 demo 跳转定义场景 |
| `createTextEditorDecorationType` / `setDecorations` | `$registerTextEditorDecorationType` → codeEditorService | 扩展 demo 画高亮 |
| `set editor.options`（tabSize 等 6 项） | `$trySetOptions` | 扩展 demo |

### A2.3 注意事项

- `getLayoutServiceOverride` 已挂载；官方 mainThreadEditors 需要 `IEditorGroupsService`（`getEditorGroupsServiceOverride`）——**当前未挂载**，`$tryShowTextDocument`/`showEditor` 等按组操作需要它。本域补充挂载 `getEditorGroupsServiceOverride` 并实现组解析（把官方 groupViewId 映射到 yuna groupId）。
- 官方 editorService 与 yuna 组视图的双向同步是本域最大工作量：官方侧的「编辑器增删」事件（mainThreadDocumentsAndEditors 的 codeEditorService 监听）以 `monacoEditorRegistry` 登记/注销为源；active 切换以 `projectActiveEditor` 输出为源。

## A3. 文档生命周期契约

### A3.1 现状问题

1. 模型常驻（keepCurrentModel）：切走 tab 不销毁模型 → 宿主文档集合 ≠ 用户感知的「打开编辑器」。**决策：保持模型常驻**（性能与未保存内容真相源），契约层不做 open/close 强同步，改为**保存/脏状态契约补齐**。
2. 保存走自研 shell RPC 写盘 → `onDidSaveTextDocument`/`onWillSaveTextDocument` 不触发。
3. 脏状态：Monaco 模型 `isDirty`（versionId 差异）存在，但不接官方 `ITextFileService.files`。

### A3.2 方案：保存链路接入官方事件（轻量桥，已定）

新增 `extensions/extDocumentSaveBridge.ts`：

```ts
/** IDE 保存链路 → 官方模型事件桥 */
export function notifyIdeDocumentSaved(path: string, options?: { eol?: string }): void;

/** IDE 脏状态变化（tab 层主动通知；模型自动 dirty 判定为主源） */
export function notifyIdeDocumentDirtyChanged(path: string, isDirty: boolean): void;
```

实现：
- 保存 RPC 成功回调处（`hooks/useFileOperations.ts` 保存动作 → shell invoke 成功后）调用 `notifyIdeDocumentSaved(path)`。
- 桥内部：查 `monacoLiveModelRegistry` 拿模型 → 触发官方 `ITextFileService` 等价事件（monaco-vscode 环境下通过 `getModelServiceOverride` 同源的官方服务补链，具体落点在实现期按 37.3.3 源码锚点确认；若官方 textFileService 在 standalone 集合不可达，则在 `extDiagnosticsBridge.ts` 同范式下补一个「save event emitter 服务」override，供官方 mainThreadDocuments 消费）。
- **onWillSaveTextDocument**：本域实现「保存前参与」：IDE 保存动作前先调官方 save participant 链（有扩展注册则收集 TextEdit 应用后再写盘；1500ms 超时熔断对齐官方）。若 37.3.3 的 save participant 在 standalone 集合不可达，降级为不发 onWillSave（onDidSave 保证可用），并在文档中记录。

### A3.3 applyEdit 落盘

- 已打开模型：官方 `$tryApplyEdits`/`$tryApplyWorkspaceEdit` 直接走 executeEdits（A2.2 自动生效）。
- **未打开文件**：`mainThreadBulkEdits` 依赖 `ITextFileService`/工作区写通道。方案：实现 `extensions/extWorkspaceEditBridge.ts`——官方 bulkEdit service override（`getBulkEditServiceOverride`，需新增挂载）的 `apply` 中，对不存在模型的资源走既有 shell fs 通道（`shell.invoke('fs:readFile'/'fs:writeFile')`，与 `useFileOperations.ts` 保存链路同源；若 bulkEdit 需走 nodeServer POST 路由则以实现期路由声明为准）后 `createModel → applyEdits → dispose`；`createFile/renameFile/deleteFile` 资源操作映射到既有 explorer mutations（`useExplorerMutations` 同通道）。

## A4. 数据结构与通道总表

| 通道/服务 | 方向 | yuna 落点 |
|---|---|---|
| ICodeEditorService 实例登记 | IDE→官方 | `monacoEditorRegistry` + `registerMonacoEditor` |
| active editor 投影 | IDE→官方 | `activeEditorProjection.ts` 纯函数 |
| editorService override | 官方→IDE | `extEditorServiceBridge.ts` resolveIdeCodeEditor |
| editor groups service override | 官方→IDE | 新挂载 + groupViewId 映射 |
| bulkEdit service override | 官方→IDE | `extWorkspaceEditBridge.ts` + nodeServer 写通道 |
| save/dirty 事件桥 | IDE→官方→ext | `extDocumentSaveBridge.ts` |

## A5. 验收清单（全部要求附行为对照记录，见 00 §4.2）

- [ ] **行为对照**：官方 VS Code 中装一个 `window.onDidChangeActiveTextEditor`/selection 订阅扩展观察事件序列；yuna 装 demo 扩展执行相同操作序列（点击/切组/滚动/编辑），事件类型与顺序一致（内容变更先于 selection 的乱序保护生效）。
- [ ] 扩展 demo（vscode.window.onDidChangeActiveTextEditor + selection 订阅）随 IDE 编辑器点击/切组实时打印，明暗双主题下控制台无报错。
- [ ] 扩展 demo `showTextDocument(uri, {selection})` 打开并定位到目标文件行——与官方同操作结果一致。
- [ ] 扩展 demo `editor.edit` 修改文档 → 编辑器内容变化、undo 栈正确、Ctrl+Z 一次回滚扩展的修改（乐观锁/undoStopBefore/After 语义与官方一致）。
- [ ] 扩展 demo `WorkspaceEdit` 修改未打开文件 → 磁盘内容变化 + explorer 刷新。
- [ ] IDE 保存 → 扩展 `onDidSaveTextDocument` 触发；模型脏点消失与 tab 脏点一致；onWillSave 参与链按官方 1500ms 熔断语义（或记录降级）。
- [ ] 扩展 demo `createTextEditorDecorationType` + setDecorations → gutter/行高亮渲染正确。
- [ ] 无工作区打开时编辑器诊断门禁（既有行为）不被本域改动破坏。
- [ ] `pnpm run typecheck` / 定向 lint / `rules:check` / 同域 jest 全绿；行为对照记录归档到 `feat-ide-ext-editor-bridge-behavior-report.md`。
