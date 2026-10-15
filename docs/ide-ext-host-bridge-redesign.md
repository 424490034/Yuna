# IDE 扩展宿主与语言服务桥接补齐 · 技术设计

> 状态：**已废弃（superseded）** — 本稿为「补丁式桥接」方向，已被 `docs/ide-language-extension-native-port.md`（VS Code 原生完整搬运方向）取代。本稿第二节的现状调查与根因结论仍然有效，可继续引用。
> 范围：`src/main/utils/aiRuntime/ide/extensions/**`、`src/main/utils/aiRuntime/ide/lsp/**`、`src/renderer/packages/ide/src/features/yuna/extensions/**`、`src/renderer/packages/ide/src/features/yuna/components/extensions/**`、`scripts/ext-host-node/**`
> 关联既有文档：`openspec/changes/archive/2026-10-11-feat-ide-extensions/`、`openspec/changes/archive/2026-10-07-feat-ide-lsp-language-support/`、`docs/superpowers/reports/2026-10-07-ext-spike-b2.md`

---

## 一、背景与问题

当前 IDE 已把「扩展宿主 + 语言服务」以整块运行时接入的方式落地：扩展宿主为独立 Node 子进程，语言智能由内置的 `typescript-language-features`（真 tsserver）驱动。实际使用中，**AI 执行期间频繁出现被判定为「LSP 误报」的错误**，且用户确认三条链路（编辑器波浪线 / agent 编辑后的自修复提示 / agent 的 `lsp_diagnostics` 工具）**全部命中**。

用户已确认后续方向为 **A：继续深挖并补齐桥接**——保留现有宿主与编辑器运行时路线，把缺失的「工作区 / 文档 / 文件系统 / 诊断 / 兼容」桥接补齐，使语言服务成为单一权威，并逐步退役手写的 TypeScript 语言服务。

---

## 二、现状调查（结论 + 证据）

### 2.1 运行时形态

```
渲染进程 (Electron Renderer)
  monaco-editor  ──alias──▶  @codingame/monaco-vscode-editor-api
  'vscode' 模块  ──alias──▶  @codingame/monaco-vscode-extension-api
  自研 IDE Shell（编辑器标签/资源管理器/搜索/Git/扩展面板）
  initialize([...service-override])  ← 拼装 codingame workbench 服务集
        │  MessagePort（preload）         │  自研 Monaco model（IDE 侧独立持有）
        ▼                                 ▼
主进程 (Electron Main)
  fork utility 子进程 → dist-electron/ext-host-node/extHostNodeMain.mjs
        （官方 Node 扩展宿主，源 commit 7debcd0 / 1.138.0）
  内置扩展：typescript-language-features@10.0.0 + tsserver 5.9.3
  手写 TS 语言服务 worker：aiRuntime/ide/lsp/lspWorkerSource.ts
  通用 LSP 客户端：basedpyright / typescript-language-server / gopls / JDT LS
```

### 2.2 根因清单

| 编号 | 根因 | 证据 | 直接后果 |
|---|---|---|---|
| **R1** | **工作区从未注入 workbench**：全仓只有 `extNodeProcessHost.ts:255/283/316` 读 `IWorkspaceContextService`，没有任何写入点，也未装载工作区服务覆盖 | grep 全渲染层仅此一处；`package.json` 无 workspace-service 类依赖 | 宿主 initData 的 `workspace` 恒为 `undefined`；tsserver 无工程上下文 → 推断工程/假报错 |
| **R2** | **双文档模型**：宿主与自研编辑器各自持有文档，互不感知 | `extensions/extActivation.ts:4` 原文：「扩展宿主与 IDE 自研编辑器各自管理文档模型，宿主不会自动感知 IDE 打开了某语言的文件」；全仓无 `openTextDocument` 桥接 | provider/诊断基于错误或空文档；`typescriptreact ↔ typescript` 反复归一（`extLanguageSelectorBridge`） |
| **R3** | **无工作区文件系统桥**：仅有扩展文件 provider（`extension-file://` + 扩展目录磁盘回落），无 `file://` 工作区桥 | `extensions/extHostFileProvider.ts` 只处理扩展目录；无 `registerFileSystemProvider('file', ...)` | 宿主侧 `workspace.fs` 读不到用户工作区；扩展能力受限 |
| **R4** | **TS 智能三套并存，AI 用的是最弱一套**：手写 `lspService` 只服务 agent；tsserver 只服务编辑器；通用 LSP 为第三条 | `ideChatService.ts:3750/5601/5806` 明确 agent 工具与编辑后提示均走 `lspService` | agent 看到的「误报」来自手写 LS；编辑器看到的来自 tsserver；两者结论不一致 |
| **R5** | **手写 TS 语言服务工程模型不完整** | `lspWorkerSource.ts:260` `getScriptFileNames()` 仅返回内存快照；`:264` `getScriptVersion()` 全局单版本；`:298` `readDirectory()` 忽略扩展名过滤；`:45` 仅读根 `tsconfig.json`；`:29` 多根 last-win | 大项目/多根/别名解析下产出假 TS 诊断（TS2307 等） |
| **R6** | **扩展兼容缺口：proposed API / 引擎版本** | `output-debug-ide.txt:4540` 实测 `Extension 'GitHub.copilot-chat' CANNOT use API proposal: inlineCompletionsAdditions`；`extVscodeSync.ts:28` 引擎版本为手写常量 `1.138.0` | 搬运的扩展静默失效或被宿主拒绝；用户误以为「扩展有问题」 |
| **R7** | **诊断出口不统一** | 编辑器 markers 来自主进程推送（`lspDiagnosticsPush`）或宿主诊断桥（`extDiagnosticsBridge`）；无统一问题面板 | 同一文件可能出现「编辑器无错、AI 报错」或反之 |

### 2.3 对「LSP 误报」的解释

- **编辑器波浪线误报** → 主要来自 R1（tsserver 无工作区/tsconfig）+ R2（文档未同步）+ R3（读不到工作区）。
- **agent 编辑后自修复提示 / `lsp_diagnostics` 误报** → 主要来自 R4 + R5（手写 LS 工程模型不完整），与编辑器权威来源分叉。
- **「搬运的扩展有问题」的观感** → R6 的兼容缺口被放大（扩展失败原因不可见 → 归因于「搬运得不对」）。

---

## 三、设计目标与非目标

### 3.1 目标

1. **单一工作区真源**：IDE 的工作区（含多根、参考项目）成为 workbench 与宿主唯一权威，宿主侧 `workspace.workspaceFolders` 与之实时一致。
2. **单一文档模型**：IDE 编辑器打开/编辑/关闭的文档，作为唯一真源同步进宿主（`textDocument/didOpen|didChange|didClose`），禁止双模型分叉。
3. **单一文件系统桥**：宿主侧对 `file://` 工作区的读写经主进程桥接到真实磁盘，权限与工作区边界一致。
4. **单一语言服务权威**：TypeScript/JavaScript 以宿主 tsserver 为唯一权威；agent 的 `lsp`/`lsp_diagnostics` 与编辑器复用同一权威语义；手写 `lspWorkerSource` 退役。
5. **诊断可信度门禁**：权威来源未就绪（无工作区、tsserver 未完成首次工程加载等）时**不下发诊断**，从机制上消除误报。
6. **统一诊断出口与问题面板**：编辑器与 AI 读同一诊断源；提供统一「问题」面板。
7. **扩展兼容可见化**：proposed API、引擎不兼容、宿主不可用等状态在面板可见、可操作。

### 3.2 非目标

- 不接管官方 Marketplace（沿用 Open VSX + 自定义源 + 本地 `.vsix` + 本机 VS Code 目录导入）。
- 不实现 webview / debug adapter / tasks / tree view 等重贡献点的完整面（沿用既有分阶段边界）。
- 不改变既有 nodeServer 优先、IPC 例外的通信铁律。
- 首期不引入对 Windows / macOS / Linux 之外的平台适配。

---

## 四、目标架构

### 4.1 单一工作区真源与桥接（解 R1）

新增 **工作区上下文桥**，在 `initialize` 之前定型，把 IDE 的工作区状态投射到 workbench：

- **服务覆盖**：引入/实现 workspace 服务覆盖，通过 `IWorkspaceContextService` 注入工作区文件夹（`file://` URI 数组），并支持 `onDidChangeWorkspaceFolders` 事件。
- **状态投射规则**：
  - 单根工作区 → `WorkbenchState.FOLDER`，`workspaceFolders = [root]`；`workspace.configuration` 指向 `<root>/.yuna/workspace.json` 或等价物（若需要）。
  - 多根（主根 + 参考项目） → `WorkbenchState.WORKSPACE`，文件夹数组 = 各根。
  - 无工作区 → `WorkbenchState.EMPTY`（宿主收到 `workspace: undefined`，此时**诊断门禁必须关闭**）。
- **时序**：工作区切换（打开/关闭/新增参考根/移除参考根）→ 桥层派发 `onDidChangeWorkspaceFolders` → 宿主侧 `ExtHostWorkspace` 感知 → tsserver 重新加载工程。
- **与既有 IDE 侧工作区状态的关系**：IDE 侧 `useWorkspaceManager` 的状态为**唯一真源**，桥层只做「读 IDE 状态 → 投射 workbench」，不允许反向写回。

**需确认决策点 D1**：工作区投射是否包含「参考项目根」（当前 IDE 支持 ReferencesEditable 门禁）以及投射时是否因参考根写权限差异做区分。

### 4.2 单一文档模型（解 R2）

明确 **IDE 编辑器持有的 Monaco model 为唯一真源**，宿主侧为投影：

- **打开**：IDE 打开文件 → 主进程/渲染层桥 → 宿主 `workspace.openTextDocument(uri)`（若宿主尚未持有）→ tsserver `didOpen`（携带完整文本与 languageId）。
- **编辑**：IDE model 变更（含用户手打、agent write/edit、diff 应用）→ 防抖合并 → `didChange`（单调递增 version）。
- **关闭**：IDE 关闭 tab → `didClose`。
- **languageId 口径归一**：以 IDE/Monaco 口径为唯一权威（`typescript` / `javascript` / `typescriptreact` 等），**在投射时一次性映射为 VS Code 原始 languageId**；禁止在 provider 命中侧反复反向归一（现 `extLanguageSelectorBridge` 的临时补丁可在本阶段收口）。
- **落盘一致性**：宿主文件系统桥（4.3）保证 `didOpen` 前若文件在磁盘存在，宿主读到与 IDE 一致的内容；改盘后以 mtime 失效重读（沿用既有 mtime 失效思路）。

### 4.3 工作区文件系统桥（解 R3）

在渲染层为 `file` scheme 扩展/注册文件系统 provider（复用扩展文件 provider 的既有实现范式，`registerExtFileProvider` / `registerExtDiskFileProvider` 的形态），把宿主侧对工作区路径的 `stat / readFile / readDirectory` 经 nodeServer 转发到主进程真实磁盘：

- **边界**：仅放行已注册工作区根（含参考根）内的路径；越界返回 `FILE_NOT_FOUND`（与既有 LSP 沙箱口径一致，见 `lspRpcCore` 的 `resolveInRoot`）。
- **只读 vs 可写**：默认只读；写操作按 IDE 现有 ReferencesEditable / 主根门禁决定是否放行（与 `edit_file` 的 `writableExtraRoots` 同源）。
- **性能**：读目录走既有持久工作区文件索引（`feat-ide-workspace-file-index`），避免宿主侧遍历触发全量扫描。

### 4.4 单一语言服务权威（解 R4 + R5）

**权威收敛**：TypeScript/JavaScript 的语义权威 = 宿主 tsserver。落地方式：

- **agent 侧**：`lsp` 工具的 `definition / references / implementation / hover / documentSymbol / symbols` 与 `lsp_diagnostics`、编辑后诊断提示，全部改经**权威来源**：
  - 首选：经既有宿主通道执行 `vscode.executeDefinitionProvider` 等命令（`executeCommand` 已在宿主可用），返回后由主进程换算为 agent 形状；或
  - 备选：主进程复用同一权威 tsserver（若宿主命令通道不能满足延迟/批量需求）。
- **手写 LS 退役路径**：
  1. 阶段 2 起，`lspWorkerSource` 仅保留「tsserver 不可用时的兜底」，并在诊断输出上标注 `source: 'fallback'`；
  2. 阶段 3 完全移除 `lspWorkerSource` 与 `LspService` 的 TS 分支（`workspace:lsp:hover|definition|diagnostics` 改指权威来源）。
- **诊断口径统一**：权威来源的 diagnostics 与编辑器 markers 同源；通用 LSP（Python/Go/Java 等）仍走主进程 `lspSessionManager`，与 TS 权威互不覆盖（按 `RESERVED_LANGUAGES` 隔离，保留既有口径）。

**需确认决策点 D2**：agent 语义查询走「宿主命令通道」还是「主进程复用同一 tsserver 会话」。

### 4.5 诊断可信度门禁（解 R4 + R6 的体验面）

在**下发诊断**与**回注 agent 提示**前，统一过一道门禁：

```
可下发诊断 = 工作区已就绪(非 EMPTY)
          且 权威语言服务已就绪(完成首次工程加载 / 已收到至少一次根级诊断批次)
          且 文档已在权威来源打开(文档桥已 didOpen)
          且 该文件未被标记为“推断工程降级模式”
```

未满足时不报错、不下发（`formatLspDiagnosticsNotice` 返回 `null`），并在 IDE 日志埋点记录「因 X 抑制诊断」以便观测。

### 4.6 扩展兼容（解 R6）

- **proposed API**：宿主 initData 的扩展清单 honoring `enabledApiProposals`（宿主侧 `checkProposedApiEnabled` 依赖扩展描述里的 `enabledApiProposals`）。设计上：
  - 默认**不**为普通扩展放行 proposed API；
  - 提供显式设置 `editor.extensions.apiProposals`（`off` / `manifest` / `all`），默认 `off`；`manifest` 表示仅放行扩展自身声明且用户在面板勾选的提案。
  - 兼容失败在面板如实展示原因（不静默）。
- **引擎版本**：把 `HOST_VSCODE_ENGINE_VERSION` 从手写常量改为**构建期从 `@codingame/monaco-vscode-api` 的 product 版本生成**，避免依赖升级后常量漂移。
- **宿主选择**：保持 main-only → LocalProcess、browser-only → LocalWebWorker 的分派；对「既无 main 也无 browser」的声明式扩展明确其能力边界并在面板标注。

### 4.7 生命周期与时序

```
IDE 启动
  └─ 读取 IDE 工作区状态
  └─ 工作区桥定型（initialize 之前）        ← R1
  └─ installNodeProcessExtHost()（既有）
  └─ initialize([...overrides, workspaceOverride])
  └─ 注册默认扩展（既有）
  └─ 打开文档桥订阅 + 文件系统桥注册          ← R2 / R3
  └─ 宿主就绪后启动诊断门禁                   ← R4
工作区切换（打开/新增参考根/移除）
  └─ 桥层派发 onDidChangeWorkspaceFolders
  └─ 宿主重载 tsserver 工程 → 门禁复位 → 重新下发诊断
```

---

## 五、接口与契约（草案）

```ts
// 工作区投射（渲染层 → workbench）
interface WorkbenchWorkspaceProjection {
  state: 'empty' | 'folder' | 'workspace';
  folders: Array<{ uri: string; name: string; writable: boolean }>;
  configurationUri?: string;
}

// 文档同步（IDE 编辑器 → 宿主）
interface DocumentSyncMessage {
  uri: string;              // file:// 绝对路径
  languageId: string;       // VS Code 原始口径
  version: number;          // 单调递增
  text?: string;            // didOpen / 全量 didChange
  changes?: TextDocumentContentChangeEvent[]; // 增量（可选优化）
}

// 权威诊断查询（agent 侧）
interface AuthoritativeDiagnosticsQuery {
  relPath: string;
  rootKey?: string;
  source: 'authoritative';  // 门禁通过时才有；未就绪返回 { suppressed: true, reason }
}

// 扩展兼容状态（主进程 → 面板）
interface ExtCompatStatus {
  id: string;
  engineCompatible: boolean;
  proposedApisRequired: string[];   // 清单声明
  proposedApisGranted: string[];    // 实际放行
  hostKind: 'local-process' | 'web-worker' | 'unavailable';
  lastError?: { phase: 'register' | 'activate'; message: string };
}
```

---

## 六、分阶段实施计划

> 每阶段独立可验证、独立可回滚；遵循 `AGENTS.md` TDD（主进程逻辑先写 jest）、250 行/文件上限、styled-components 与主题令牌约束。

### 阶段 0 · 止血（消除误报体验，不依赖架构改造）

- 诊断门禁最小版：无工作区 / 权威来源未就绪时，`formatLspDiagnosticsNotice` 与 `lsp_diagnostics` 返回空/明确「未就绪」而非假报错。
- 对手写 LS 输出加工程完整性判定：无法解析 `tsconfig` 或 program 仅含单文件时，降级为「仅语法诊断」并在消息中标注 `syntax-only`。
- 验收：编辑任一 `.tsx` 不再出现与编辑器不一致的 `[lsp diagnostics detected after edit …]` 误报。

### 阶段 1 · 工作区与文档桥接（核心）

- 工作区服务覆盖 + 投射（R1）；工作区变更事件联动。
- 文档同步桥（R2）；languageId 归一收口。
- 工作区文件系统桥（R3）；越界与权限边界。
- 验收：宿主侧 `workspace.workspaceFolders` 与 IDE 一致；宿主 tsserver 能加载工程 `tsconfig`，同一文件编辑器诊断与「无工程上下文」相比误报显著下降。

### 阶段 2 · 语言服务权威收敛（R4 + R5）

- agent 的 `lsp` / `lsp_diagnostics` / 编辑后提示改指权威来源。
- 手写 `lspWorkerSource` 降级为兜底并打标。
- 统一诊断出口（编辑器与 agent 同源）。
- 验收：同一文件编辑器与 agent 诊断一致；agent 编辑后提示不再出现与编辑器矛盾的错误。

### 阶段 3 · 兼容与体验（R6 + R7 + UI）

- proposed API 设置与放行；引擎版本构建期生成。
- 扩展兼容状态可视化；语言服务统一状态视图；问题面板。
- 手写 LS 完全退役。
- 验收：`GitHub.copilot-chat` 等扩展的失败原因可见且可按设置放行；问题面板与编辑器标记一致。

---

## 七、UI 设计

### 7.1 现状

- **扩展视图**：活动栏第 4 视图（`EditorLeftSidebar.tsx:1021`），`ExtensionsPane` 组装 + `ExtensionsPaneChrome` / `ExtensionsPaneSections` / `ExtensionsPaneParts`；含「已安装 / 市场」分段、详情视图、行内进度。
- **设置页**：`SettingsExtensionsCard`（扩展区块）、`SettingsExtensionConfigurationCard`（`contributes.configuration` 读写）、`SettingsExtensionsSyncSection`（本机 VS Code 目录导入）。
- **语言服务设置**：`SettingsLanguageServersPanel`（下载型 LSP 列表）。
- **缺口**：无扩展兼容状态、无语言服务统一状态、无 Problems 面板、诊断来源不可见。

### 7.2 扩展面板改造

1. **行级兼容状态徽标**（`ExtensionsPaneParts` 扩展）：`proposed-api` / `engine-incompatible` / `host-unavailable` / `load-failed`；悬停显示原因（来自 `ExtCompatStatus`）。
2. **详情视图新增「状态与诊断」区**（`ExtensionsPaneChrome`）：
   - 激活状态（未激活 / 已激活 / 激活失败 + 阶段）
   - 语言贡献清单（`contributes.languages` / `grammars` / `typescriptServerPlugins`）
   - 最近错误摘要 + 「查看日志」入口
   - 兼容操作：若因 proposed API 失败 → 提供「为该扩展放行指定的 API 提案」勾选（写 `editor.extensions.apiProposals` 覆盖）。
3. **视觉与规范**：全部走 `--void-*` 主题令牌；字号/字重走 `FontSize.ts` / `FontWeight.ts`；禁止硬编码颜色与内联样式；`Modal` 挂 `containerId`；请求类按钮强制 `loading`。

### 7.3 语言服务统一状态视图

把「下载型 LSP」与「内置/扩展提供的语言能力」合并为一个列表（在现有语言服务设置页内新增「内置语言能力」分组，或独立页签）：

| 列 | 说明 |
|---|---|
| 语言 | python / go / java / typescript(内置) / … |
| 来源 | 内置 tsserver / 扩展 / 下载型 LSP |
| 状态 | 就绪 / 未就绪 / 加载中 / 失败（含原因） |
| 权威 | 该语言当前诊断权威来源 |
| 操作 | 启用 / 停用 / 下载 / 删除（沿用既有 loading 与二次确认） |

### 7.4 问题面板（新增）

- 入口：活动栏新增「问题」视图（与 explorer/search/git/extensions 平级）或底部面板；初版建议活动栏平级，交互与现有侧栏一致。
- 内容：按文件分组展示 markers；每项显示 严重级别 / 消息 / `source`（权威来源标识）；点击跳转对应位置。
- **AI 与面板同源**：agent 的 `lsp_diagnostics` 读取与面板相同的权威诊断；面板提供「复制为 AI 上下文」等便捷操作（可选）。
- 空态：显示「诊断来源未就绪」或「无问题」，并在未就绪时给出原因（对应 4.5 门禁）。

### 7.5 设置项汇总（新增）

| 键 | 默认 | 说明 |
|---|---|---|
| `editor.extensions.apiProposals` | `off` | proposed API 放行策略（off / manifest / all） |
| `editor.languageService.authoritativeSource` | `auto` | TS/JS 权威来源（auto / host / generic） |
| `editor.diagnostics.trust` | `strict` | 诊断门禁级别（strict / relaxed / off） |

> i18n 双语（`features/yuna/i18n/messages.zh-CN.ts` / `messages.en.ts`）与设置持久化沿用既有 `settingsRpc`。

---

## 八、风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 工作区服务覆盖与 codingame 服务构造时序冲突 | 宿主拿不到工作区 | 覆盖须在 `initialize` 之前定型；以幂等守卫包裹；运行态可断言（沿用 `__yunaExtHost*` 探针范式） |
| 文档同步量过大 | 编辑卡顿 | 增量 `didChange` + 防抖；大文件阈值降级为全量节流；禁止渲染路径耗时 |
| 权威来源切换导致 TS 能力回归 | 编辑器无智能 | 分阶段切换 + 保留兜底；`RESERVED_LANGUAGES` 隔离通用 LSP；切换期可一键回退 |
| 文件系统桥越界 / 写权限问题 | 安全 | 仅放行注册工作区根；越界返回 FILE_NOT_FOUND；写操作复用 ReferencesEditable 门禁 |
| proposed API 放行后扩展崩溃 | 宿主不稳定 | 默认 `off`；按扩展粒度放行；宿主崩溃隔离与熔断（既有 `extCrashBreaker`） |
| 宿主/tsserver 版本升级 | 常量漂移、RPC 不一致 | 引擎版本构建期生成；宿主与 workbench 版本一致性校验纳入构建门禁 |
| 多根 + 参考根语义 | 诊断归属错乱 | 工作区投射显式表达多根；host 侧按 folder 归属；主进程路由按 `rootKey` |

---

## 九、验收基准（拟）

1. 宿主侧 `workspace.workspaceFolders` 与 IDE 工作区（含多根）实时一致；工作区切换后 tsserver 重新加载工程（可观测）。
2. 在含 `tsconfig` + 路径别名 + 多根的真实工程中，编辑器与 agent 对同一文件的诊断一致，且不再出现「编辑器无错、agent 报错」。
3. agent 编辑 `.tsx` 后，`[lsp diagnostics detected after edit …]` 仅在权威来源确认真实错误时出现。
4. 无工作区状态下，编辑器与 agent 均不下发诊断（门禁生效，日志可观测）。
5. `GitHub.copilot-chat` 等声明 proposed API 的扩展：失败原因在扩展面板可见，且可通过设置按扩展放行。
6. 问题面板与编辑器 markers 同源且数量/位置一致。
7. 静态门禁全绿：`pnpm run lint`（改动文件）、`pnpm run typecheck`、`pnpm run rules:check`、扩展域与 LSP 域 jest 全绿。

---

## 十、未决问题（需用户确认）

- **D1** 工作区投射是否包含参考项目根（及写权限区分）？
- **D2** agent 语义查询走「宿主命令通道」还是「主进程复用同一 tsserver 会话」？
- **D3** 问题面板入口选「活动栏平级视图」还是「底部面板」？
- **D4** proposed API 默认策略是否确为 `off`（即默认不放行任何提案）？
- **D5** 阶段 0 是否作为独立小改动先行交付（不经完整 Idea 流程）？

> 确认以上决策点后，可据此生成 openspec change（proposal/design/tasks）并进入 `idea-build`。
