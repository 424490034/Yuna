# IDE 语言与扩展子系统 · VS Code 原生完整搬运设计

> 状态：设计草案（待用户确认关键决策点后进入 implementation）
> 定位：**取代** `docs/ide-ext-host-bridge-redesign.md`（旧稿为「补丁式桥接」方向，本稿为「原生完整搬运」方向）
> 范围：`src/main/utils/aiRuntime/ide/extensions/**`、`src/main/utils/aiRuntime/ide/lsp/**`、`src/renderer/packages/ide/src/features/yuna/extensions/**`、`src/renderer/packages/ide/src/features/yuna/components/{editor,extensions,sidebar}/**`、`scripts/ext-host-node/**`

---

## 一、方向与口径声明

用户已确认三条边界：

1. **只搬「语言 + 扩展子系统」**，其余自研资产（AI/Agent 全链路 `aiRuntime` / `nodeServer` / `dsh-bridge`、IDE 自研外壳）保留。
2. **编辑器内核沿用 Monaco**（即 `@codingame/monaco-vscode-editor-api`，VS Code 编辑器代码的 MIT 发行，不更换）。
3. **不得触碰版权红线**（详见第九节）。

由此确定目标形态为「**内核原生**」：

- 编辑器内核：沿用 Monaco（不换）。
- **工作台服务层：完整采用 VS Code 原生服务**（workspace / documents / files / languageFeatures / markers / extensions / configuration），替换全部自研桥接代码。
- IDE 自研外壳与 AI/Agent：保留，但一律**经 VS Code 原生服务接口**互联，不再写私桥。

> 关键事实（本设计的立足点）：VS Code 的语言与扩展子系统源码**已经在依赖树里**——`@codingame/monaco-vscode-*`（MIT）就是把 `src/vs` 对应模块重打包后的产物，Node 扩展宿主更是直接从官方源码构建。**缺口不是「缺文件」，而是「没走原生服务入口」**（文档/工作区/文件系统/markers 被绕过）。因此本轮搬运的主体是**接线与模型统一**，而非新增依赖或大规模复制源码。

---

## 二、现状 vs VS Code 原生：逐组件对照

| VS Code 组件（`src/vs`，MIT） | 职责 | 现状 | 完整搬运动作 |
|---|---|---|---|
| `platform/workspace` + `workbench/services/workspaces` | 工作区文件夹上下文 | ❌ 未接入（`IWorkspaceContextService` 全仓只读不写，恒 `EMPTY`） | 注入真实工作区文件夹（含多根）+ `onDidChangeWorkspaceFolders` |
| `editor/common/services/model` + `workbench/services/textfile` + `textmodelResolver` | 文档模型 / 文本文件服务 | ⚠️ 仅 `model-service-override`；编辑器经 `@monaco-editor/react` 直建 model，`editor-service-override` 回落 `undefined`，未进 workbench 编辑器服务 | 让文档经 workbench `ITextModelService` / `ITextFileService` 打开，使 `vscode.workspace.textDocuments` 与编辑器一致 |
| `platform/files` + `files-service-override` | 文件系统服务 | ⚠️ 仅扩展文件 provider（`extension-file://` + 扩展目录回落），无 `file://` 工作区 provider | 注册 `file://` 工作区文件系统 provider（经 nodeServer 转发真实磁盘） |
| `editor/common/languages` + `workbench/services/languageFeatures` | 语言特性注册表 | ✅ `languages-service-override` | 保持；文档模型接入后 provider 自然命中，删除 languageId 反向归一私桥 |
| `platform/markers` + `editor markerDecorations` | 诊断 / markers 服务 | ⚠️ 自研 markers（owner `ide-lsp`）+ 主进程推送 + 宿主诊断桥 | 统一收敛到 `IMarkerService`；编辑器与扩展宿主共享同一 markers 源 |
| `workbench/contrib/markers` | 问题面板 UI | ❌ 不存在 | 搬该贡献点 UI 或自研面板读 `IMarkerService`（决策点 D3） |
| `workbench/services/extensions` + `workbench/api` | 扩展服务 / 宿主 RPC | ✅ 已搬（Node 宿主 + codingame mainThread 全量） | 补齐 API 面：`workspace.workspaceFolders`、`workspace.textDocuments`、proposed API |
| `platform/configuration` + `workbench/services/configuration` | 配置 | ✅ `configuration-service-override` | 保持；扩展 `contributes.configuration` 继续可读写 |
| 内置默认语言扩展（json/css/html/js/ts-basics） | 语言声明 / 语法 / 片段 | ✅ 已装载 | 保持 |
| `typescript-language-features` + tsserver（Node 版） | TS/JS 语言服务 | ✅ 内置扩展已构建 | 工作区/文档接入后成为 TS/JS 唯一权威 |
| 扩展来源 | 市场 / 本地 / 本机目录 | ✅ Open VSX + `.vsix` + 本机 VS Code 目录 | 保持（**禁用** Microsoft Marketplace） |

**结论**：完整搬运清单中，**大部分已就位**；真正要补的是 **工作区（R1）、文档模型（R2）、文件系统（R3）、markers 统一（R7）** 四项原生接线，以及由此自然消除的私桥（languageId 反向归一、诊断双出口、手写 TS 语言服务）。

---

## 三、根因（沿用调查结论，简述）

| 编号 | 根因 | 证据 |
|---|---|---|
| R1 | 工作区从未注入 workbench | `extNodeProcessHost.ts:255/283/316` 只读不写；无 workspace service override |
| R2 | 双文档模型 | `extensions/extActivation.ts:4` 自述「宿主与自研编辑器各自管理文档模型」；全仓无向宿主的 `openTextDocument` 桥 |
| R3 | 无工作区文件系统桥 | 仅有扩展文件 provider |
| R4 | TS 智能三套并存，AI 用最弱一套 | `ideChatService.ts:3750/5601/5806` agent 全走手写 `lspService` |
| R5 | 手写 TS 工程模型不完整 | `lspWorkerSource.ts:260/264/298/45/29`（快照单文件、全局单版本、readDirectory 忽略扩展名、仅根 tsconfig、多根 last-win） |
| R6 | 扩展兼容缺口（proposed API / 引擎版本） | `output-debug-ide.txt:4540` `copilot-chat CANNOT use API proposal`；`extVscodeSync.ts:28` 手写引擎常量 |
| R7 | 诊断出口不统一 | 编辑器 markers 双源、无统一问题面板 |

---

## 四、原生目标架构

### 4.1 数据流（全原生，无双模型）

```
┌─ 自研 IDE 外壳（explorer / 搜索 / Git / 扩展面板 / AI 面板）───────────────┐
│  打开文件 → ITextFileService / ITextModelService（原生）                  │
│  打开工作区 → IWorkspaceContextService.updateWorkspaceFolders（原生）      │
└───────────────┬───────────────────────────────────────────────────────────┘
                │ 原生服务（同一进程内 codingame 服务集合）
┌───────────────▼───────────────────────────────────────────────────────────┐
│ VS Code 工作台服务层（Monaco 编辑器 = editor-api）                          │
│  files：file:// provider（→ nodeServer → 真实磁盘）                        │
│  textmodel/textfile：唯一文档真源 → vscode.workspace.textDocuments          │
│  workspace：唯一工作区真源 → vscode.workspace.workspaceFolders             │
│  languageFeatures：provider 注册表（扩展提供者在此命中）                     │
│  markers：唯一诊断真源 → 编辑器装饰 + 问题面板 + agent 读取                  │
│  extensions：扩展服务 + Node/WebWorker 宿主（既有）                          │
└───────────────┬───────────────────────────────────────────────────────────┘
                │ 宿主 RPC（MessagePort）
        Node 扩展宿主：typescript-language-features(tsserver) / eslint / …
```

要点：**文档与工作区只有一份真源**；扩展宿主通过原生 `workspace` / `documents` API 看到的就是编辑器里的同一份内容；诊断只走 `IMarkerService`。

### 4.2 关键接线

1. **工作区（R1）**：引入/实现 workspace 服务覆盖，`initialize` 之前定型；IDE `useWorkspaceManager` 状态为唯一真源，只做「读 → 投射」，禁止反写。投射 `file://` 文件夹数组与 `WorkbenchState`。
2. **文档模型（R2）**：把编辑器打开路径从 `monaco.editor.createModel` 直建，改为经 workbench `ITextModelService` / `ITextFileService`（codingame `model-service-override` 已就绪）；由原生服务把 `vscode.workspace.textDocuments` 喂给扩展宿主，**删除** `extLanguageSelectorBridge` 等归一私桥。
3. **文件系统（R3）**：为 `file` scheme 注册 provider（复用扩展文件 provider 的实现范式），越界返回 `FILE_NOT_FOUND`，写权限复用 ReferencesEditable / 主根门禁。
4. **诊断统一（R4/R5/R7）**：TS/JS 权威 = 宿主 tsserver；agent 的 `lsp` / `lsp_diagnostics` / 编辑后提示改读 `IMarkerService`（或经宿主命令通道），与编辑器同源；手写 `lspWorkerSource` 退役。
5. **扩展兼容（R6）**：`enabledApiProposals` 放行策略 + 引擎版本构建期生成 + 面板可见化。

---

## 五、分阶段实施

### 阶段 0 · 止血（独立小改动）
- 诊断可信度门禁：无工作区 / 权威来源未就绪时不下发诊断、不回注 agent。
- 手写 LS 加「工程完整性」判定：无法解析 `tsconfig` 或 program 仅单文件时降级为语法-only 并标注。
- 验收：`.tsx` 编辑不再出现与编辑器矛盾的自修复误报。

### 阶段 1 · 工作区 + 文档 + 文件系统原生接线（核心）
- workspace 服务覆盖 + 投射 + 变更事件。
- 文档经工作台 textmodel/textfile 打开；扩展宿主原生感知 `textDocuments`。
- `file://` 工作区 provider。
- 删除 languageId 反向归一私桥。
- 验收：`vscode.workspace.workspaceFolders` 与 IDE 一致；宿主 tsserver 加载真实 `tsconfig`；`textDocuments` 与编辑器一致。

### 阶段 2 · 诊断与语言服务权威收敛
- agent 语言工具改读原生 markers / 宿主语义；手写 TS LS 退役。
- 单一诊断出口。
- 验收：编辑器与 agent 诊断一致；无分叉。

### 阶段 3 · 扩展兼容与体验 + 问题面板
- proposed API 策略、引擎版本构建期生成、扩展兼容状态可视化。
- 问题面板（原生贡献点或自研读 `IMarkerService`）。
- 验收：proposed API 失败可见可按设置放行；问题面板与编辑器 markers 同源。

---

## 六、UI 设计

> 现状：扩展视图为活动栏第 4 视图（`EditorLeftSidebar.tsx:1021`），`ExtensionsPane`（组装）+ Chrome/Sections/Parts；设置页 `SettingsExtensionsCard` / `SettingsExtensionConfigurationCard` / `SettingsExtensionsSyncSection`；语言服务设置 `SettingsLanguageServersPanel`。缺口：无扩展兼容状态、无语言服务统一状态、无问题面板。

### 6.1 问题面板（新增，原生优先）
- 入口：活动栏新增「问题」视图（与 explorer/search/git/extensions 平级）。
- 数据源：`IMarkerService`（唯一诊断真源），与编辑器装饰同源。
- 内容：按文件分组（严重级别 / 消息 / `source` / 行列），点击跳转；空态区分「无问题」与「诊断来源未就绪（含原因）」。
- **AI 与面板同源**：agent 读同一 markers。
- 决策点 **D3**：直接搬 `workbench/contrib/markers` 贡献点 UI，还是自研面板读 `IMarkerService`（推荐自研，避免引入完整 workbench UI）。

### 6.2 扩展面板增强
1. 行级兼容徽标：`proposed-api` / `engine-incompatible` / `host-unavailable` / `load-failed`（数据来自 `ExtCompatStatus`）。
2. 详情视图新增「状态与诊断」：激活状态、语言贡献清单、最近错误、兼容操作（按扩展放行 API 提案）。
3. 视觉规范：`--void-*` 令牌、`FontSize.ts` / `FontWeight.ts`、禁硬编码颜色与内联样式、`Modal` 挂 `containerId`、请求按钮强制 `loading`。

### 6.3 语言服务统一状态视图
把「下载型 LSP」与「内置 tsserver / 扩展语言能力」合并为一个列表（语言 / 来源 / 状态 / 权威 / 操作），操作沿用既有 loading 与二次确认。

### 6.4 新增设置项
| 键 | 默认 | 说明 |
|---|---|---|
| `editor.extensions.apiProposals` | `off` | proposed API 放行策略（off / manifest / all） |
| `editor.languageService.authoritativeSource` | `auto` | TS/JS 权威来源（auto / host / generic） |
| `editor.diagnostics.trust` | `strict` | 诊断门禁级别（strict / relaxed / off） |

i18n 双语与持久化沿用既有 `settingsRpc`。

---

## 七、接口契约（草案）

```ts
// 工作区投射（IDE → workbench）
interface WorkbenchWorkspaceProjection {
  state: 'empty' | 'folder' | 'workspace';
  folders: Array<{ uri: string; name: string; writable: boolean }>;
}

// 文件系统桥（workbench → nodeServer → 磁盘）
interface WorkspaceFsBridge {
  stat(uri: string): Promise<{ type: 'file' | 'directory'; mtimeMs: number; size: number }>;
  readFile(uri: string): Promise<Uint8Array>;
  readDirectory(uri: string): Promise<Array<[string, 'file' | 'directory']>>;
  writeFile?(uri: string, data: Uint8Array): Promise<void>; // 受 ReferencesEditable / 主根门禁约束
}

// 扩展兼容状态（主进程 → 面板）
interface ExtCompatStatus {
  id: string;
  engineCompatible: boolean;
  proposedApisRequired: string[];
  proposedApisGranted: string[];
  hostKind: 'local-process' | 'web-worker' | 'unavailable';
  lastError?: { phase: 'register' | 'activate'; message: string };
}
```

---

## 八、风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| workspace 覆盖与 codingame 服务构造时序冲突 | 宿主拿不到工作区 | 覆盖须在 `initialize` 前定型；幂等守卫；运行态探针断言 |
| 文档改走原生 textmodel 后与自研编辑器标签/分屏冲突 | 编辑体验回归 | 分阶段切换 + 保留回退开关；先接文档注册再切打开路径 |
| `file://` provider 越界 / 写权限 | 安全 | 仅放行注册工作区根；越界 `FILE_NOT_FOUND`；写复用 ReferencesEditable |
| markers 统一后与既有 `ide-lsp` owner 冲突 | 诊断消失/重复 | 迁移期双 owner 并存并断言一致性，再收敛为单一 owner |
| proposed API 放行后扩展崩溃 | 宿主不稳定 | 默认 `off`；按扩展粒度放行；沿用 `extCrashBreaker` 熔断 |
| 上游版本升级 | 常量漂移 / RPC 不一致 | 引擎版本构建期生成；宿主与 workbench 版本一致性纳入构建门禁 |

---

## 九、版权与合规红线（用户硬约束）

**允许（MIT / Apache-2.0，需保留声明）**
- `microsoft/vscode` 仓库 `src/vs` 与 `extensions/`（MIT）——Node 宿主源码、`typescript-language-features`、默认语言扩展、codicon 图标字体均出于此。
- `@codingame/monaco-vscode-*`（MIT）。
- tsserver（`typescript`，Apache-2.0）。

**禁止（红线）**
- **不得使用 Microsoft 商标 / 品牌**：不出现 "Visual Studio Code" 名称、VS Code 官方 logo/图标标识、官方产品名；一律使用自有品牌。
- **不得沿用官方 `product.json` 的专有内容**（官方 URL、密钥、branding、遥测配置）；改为自有 `productService` 覆盖产物。
- **不得接入 Microsoft Marketplace**（其使用条款限定 VS Code 家族产品）；继续只用 Open VSX + 自建源 + 本地 `.vsix` + 本机 VS Code 目录导入。
- **不得捆绑 Microsoft 专有扩展/二进制**（如经 Marketplace 分发的 C/C++、Copilot 官方包等）。
- 不得把上游源码中的公司标识/内部约定/版权头原样搬运进本仓库注释与命名（遵循 `AGENTS.md` 开源脱敏与注释溯源禁令）。

**工程保障**
- 维护 `THIRD_PARTY_NOTICES.md`：逐一登记 MIT / Apache-2.0 归属与版本。
- 构建脚本只从 MIT 源拉取（GitHub 源码 tarball / npm registry），禁止从 Marketplace 拉取。
- `product.json` 由本仓库生成并纳入构建门禁校验（禁止出现 MS 专有字段）。
- 锁定上游 commit，记录「上游 → 本仓库」差异清单。

> 以上为**工程合规口径**，非法律意见；正式对外分发前建议由法务复核。

---

## 十、验收基准（拟）

1. `vscode.workspace.workspaceFolders` 与 IDE 工作区（含多根）实时一致；工作区切换后 tsserver 重载工程。
2. `vscode.workspace.textDocuments` 与 IDE 编辑器打开的文档集合、内容、languageId 一致（无双模型）。
3. 含 `tsconfig` + 路径别名 + 多根的真实工程中，编辑器与 agent 对同一文件诊断一致。
4. 无工作区状态下编辑器与 agent 均不下发诊断（门禁生效，日志可观测）。
5. 问题面板与编辑器 markers 同源且数量/位置一致。
6. proposed API 失败在扩展面板可见且可按设置放行。
7. 构建产物无 MS 商标/专有 `product.json` 字段；`THIRD_PARTY_NOTICES.md` 覆盖全部第三方。
8. 静态门禁全绿：改动文件 `lint` + `typecheck` + `rules:check`；扩展域与 LSP 域 jest 全绿。

---

## 十一、决策锁定（已确认，2026-10-15）

用户口径：**按推荐推进，整体偏向 VS Code 原生；只搬语言与扩展子系统；编辑器沿用 Monaco；不得触碰版权红线。**

| 编号 | 决策 | 取向 |
|---|---|---|
| D1 | 工作区投射**包含参考项目根**；参考根默认可读，写权限沿用 ReferencesEditable / 主根门禁 | 原生 |
| D2 | agent 语言查询走「**原生 `IMarkerService`（诊断）+ 宿主命令通道（语义查询）**」；主进程手写 TS 语言服务退役 | 原生 |
| D3 | 问题面板**自研 UI、数据源为原生 `IMarkerService`**；不引入完整 workbench UI | 数据原生 / UI 自研 |
| D4 | `proposed API` 默认 `off`，按扩展粒度显式放行 | 保守 |
| D5 | **服务层全部原生**（workspace/files/textmodel/languageFeatures/markers/extensions）；explorer/search/git/AI 等自研外壳**保留**，但一律经原生服务接口互联。**不整体替换为完整 workbench UI**（版权与成本约束，见第九节） | 服务原生 / 外壳保留 |
| D6 | **阶段 0 先行**，作为独立小改动交付并验证 | 止血优先 |

> 本变更据此进入 `idea-build`；由此派生的 openspec change 见 `openspec/changes/feat-ide-lang-ext-native-port/`。
