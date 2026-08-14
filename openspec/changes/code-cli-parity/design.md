# code-cli-parity — 技术方案（design）

> 对齐 cherry-studio 原版 CodeCliPage 整体架构，适配 yuan-platform（features/ai + aiRuntime）约束。
> 决策基线（用户确认）：① 保留 openclaw store/service 作为模型供应商数据源（共用模型选择器通道）；② 无 i18n（中文硬编码）；③ 三平台全补；④ 不补 OpenClaw CLI 条目（9 工具）；⑤ 安装机制采用 npm 全局安装 + 真实版本检测；⑥ Qoder/Copilot 无模型选择，引导 CLI 内手动登录。

## 一、架构总览

```
┌─ 前端（features/ai/pages/TraceSettings/components/CodeCli/）──────────┐
│ CodeCliPanel（组装根）                                                 │
│  ├─ CodeCliSidebar       工具列表（9）＋安装状态＋当前选中              │
│  ├─ CodeCliContentPanel  版本状态卡 + Provider 配置列表（搜索/排序/切换）│
│  │    └─ VersionStatusCard / ConfigList                                │
│  ├─ ConfigEditPanel      模型选择器（共用数据源）+ 工具参数 + raw 编辑   │
│  └─ LaunchDialog         工作目录(dialog:open) + 终端选择 + 启动        │
│ hooks: useCodeCli / useCliToolInstall / useCliVersionStatuses /         │
│        useSortedSupportedProviders / useConfigPanelController /        │
│        useLaunchDialogController                                        │
└───────────────┬──────────────────────────────────────────────────────┘
                │ nodeServer (NodeIPCServerUrl.CodeCli*)
┌───────────────▼──────────────────────────────────────────────────────┐
│ 后端（nodeServer/server/ai/codeCli.ts）                               │
│  getConfig/saveConfig（写队列）/install/upgrade/remove（真实成败+版本）│
│  checkVersion / getLatestVersion / getAvailableTerminals（三平台+缓存）│
│  writeConfigFiles（9 工具 builders + 事务写入 0600+回滚）/read/clear   │
│  launchTool（三平台终端唤起 + shell 防护 + 环境变量注入）               │
│  resolveProvider（→ openclaw providerService/getApiKey 解析连接）      │
└───────────────┬──────────────────────────────────────────────────────┘
                │ CodeCliStore（SQLite 单行，扩展为 per-tool 状态）
```

## 二、方案选型（含备选方案对比）

### D1. 工具安装/版本管理机制

| 方案 | 说明 | 评价 |
|------|------|------|
| **A. npm 全局安装 + 真实版本检测（选型）** | 用内置 node.exe + npm-cli.js `install -g --save-exact --prefix ~/.code-cli <pkg>`；成功后执行 `<exec> --version` 读真实版本；`npm view <pkg> version` 读最新版；失败返回明确错误且状态保持 not-installed | 与 yuan 现有基础设施一致（内置 node 已随包分发且附带完整 npm）；跨平台可行；无新增系统依赖 |
| B. mise 工具管理（原版） | 原版 BinaryManager + mise 下载预编译包 | yuan 的 BinaryManager 仅支持 rg 解包，无 mise 集成，需新增大量基础设施，成本高 |
| C. npx 一次性执行 | 不落地安装，每次 npx 拉取 | 启动慢、依赖网络、不符合"安装"语义 |

**决策：方案 A。** 安装位置采用**用户目录 prefix（`~/.code-cli`）**，理由：打包模式下应用安装在 Program Files 等系统目录时，`npm install -g` 默认写入内置 node 所在的应用安装目录可能无写权限；用户目录可避免权限问题、与 app 目录隔离、卸载干净。`--prefix ~/.code-cli` 后：包落在 `~/.code-cli/lib/node_modules/`，可执行 bin 落在 `~/.code-cli/bin/`，启动/版本检测时将该 bin 注入 PATH。
升级动作 = 重新 `npm install -g --save-exact --prefix ~/.code-cli <pkg>`（npm 幂等覆盖），移除 = `npm uninstall -g --prefix ~/.code-cli <pkg>`。

### D2. 模型供应商数据源

| 方案 | 说明 | 评价 |
|------|------|------|
| **A. 保留 openclaw store/service（选型，用户确认）** | 前端经共用模型选择器 hook（`useModelsCatalog`/`useProviderList`，components/ai 共用层）；后端保留 `getProviderService`/`getApiKey` 解析 apiKey/baseUrl | 与现有代码一致，零重构；模型数据本就由 openclaw 体系管理，作为"共用模型供应商"合理 |
| B. nodeServer 公共路由转发 | 后端不 import openclaw，走 HTTP 转发 | 已被用户否决（保留直接 import） |
| C. 自建凭据管理 | CodeCli 自带 apiKey/baseUrl 存储 | 已被用户否决（数据源用共用模型选择器） |

**决策：方案 A。** 删除 `getProviderApiKeyFromOpenClaw`（openclaw-auth 兜底逻辑与网关凭据强耦合，改用 providerService + secure-storage 单一路径）。

### D3. own-login / API 网关虚拟 provider

| 方案 | 说明 | 评价 |
|------|------|------|
| **A. 裁剪（选型）** | 不引入 `CLI_OWN_LOGIN_PROVIDER_ID` / `cherry:api-gateway` 虚拟项；Qoder/Copilot 无模型选择，配置面板显示"请在该 CLI 内手动登录"引导；其余 7 工具纯 provider 模式 | 无 OAuth/网关基础设施，裁剪最小化风险 |
| B. 完整 OAuth（原版） | 5 工具自有登录 + 网关 | yuan 无对应 OAuth/网关体系，工作量巨大且跨体系 |
| C. 自建网关 | 复用 ai 侧 Gateway（ApiGatewayService） | 超出本变更范围（可作后续变更） |

**决策：方案 A。**

### D4. 前端整体结构

| 方案 | 说明 | 评价 |
|------|------|------|
| **A. 对齐原版组件树（选型）** | Sidebar + ContentPanel(VersionStatusCard/ConfigList) + ConfigEditPanel + LaunchDialog，hooks 分层（useCodeCli 状态核心 + 各控制器） | 与原版一致，易对照移植；组件职责清晰 |
| B. 现有单卡片改造 | 在 CodeCliSettings 上增量 | 无法承载 per-tool 多 provider/版本管理/编辑面板，推倒重来更干净 |

**决策：方案 A。**

### D5. 存储结构

| 方案 | 说明 | 评价 |
|------|------|------|
| **A. CodeCliStore 扩展（选型）** | 单行 SQLite，config 字段升级为 `CodeCliConfigs = Partial<Record<CodeCliId, CodeCliToolState>>`（providers map + current + terminal + directory）；写队列在主进程 handler 内串行化 | 沿用现有持久层；升级时兼容迁移旧结构 |
| B. preference（原版） | feature.code_cli.configs | yuan 的 preference 属 openclaw 体系，跨体系不可用 |

**决策：方案 A。** 旧 `CodeCliStoreConfig{tools[], globalProvider}` → 新结构迁移函数（读取旧行若为 tools[] 则转换为 per-tool map）。

## 三、数据模型（共享类型扩展 `src/shared/types/codeCli.ts`）

```ts
// 工具 ID（9 个，不含 OpenClaw）
export enum CodeCli {
  CLAUDE_CODE = 'claude-code',
  OPENAI_CODEX = 'openai-codex',   // 现有枚举为 'codex-cli'，统一
  OPEN_CODE = 'opencode',
  GEMINI_CLI = 'gemini-cli',
  QWEN_CODE = 'qwen-code',
  KIMI_CODE = 'kimi-code',
  QODER_CLI = 'qoder-cli',
  GITHUB_COPILOT_CLI = 'github-copilot-cli',
  PI = 'pi',
}
export type CodeCliId = CodeCli

// 工具 preset（对齐原版 CODE_CLI_TOOL_PRESETS，9 项）
export interface CodeCliToolPreset {
  id: CodeCliId
  name: string            // 显示名（中文）
  description: string     // 一句话说明（中文）
  executable: string      // CLI 可执行名：claude / codex / opencode / gemini / qwen / kimi / qoderclicn / copilot / pi
  packageName: string     // npm 包名
  modelProtocol: 'anthropic-messages' | 'openai-responses' | 'chat' | 'gemini' | null
                           // null = provider-less（qoder/copilot）
  loginHint?: string      // provider-less 工具的手动登录引导文案
}

// per-provider 配置（对齐原版 CliProviderConfig）
export interface CliProviderConfig {
  modelId: string | null          // 选择器选中的模型 id（provider 账户级）
  config?: Record<string, unknown> // 用户编辑的工具参数（raw）
  sortIndex?: number
}

// per-tool 状态（对齐原版 CodeCliToolState）
export interface CodeCliToolState {
  providers: Record<string, CliProviderConfig>  // key = openclaw providerId
  current: string | null                        // 当前生效 providerId
  terminal?: string                             // 终端 id（getAvailableTerminals 返回）
  directory?: string                            // 工作目录
  version?: string                              // 当前真实版本
  latestVersion?: string                        // 最新版本（npm view）
  installStatus: 'not-installed' | 'installing' | 'installed' | 'updating' | 'error'
}

// 存储值
export type CodeCliConfigs = Partial<Record<CodeCliId, CodeCliToolState>>

// 启动输入（扩展）
export interface LaunchToolInput {
  toolId: string
  directory: string
  terminal: string
  parameters?: string
}

// 终端信息（扩展）
export interface TerminalInfo { id: string; name: string; }
```

## 四、后端接口（server/ai/codeCli.ts + store/ai/codeCli.ts）

### 4.1 接口清单（NodeIPCServerUrl.CodeCli* 全部保留，语义升级）

| 接口 | 现状 | 升级后 |
|------|------|--------|
| `getConfig` | 返回 tools[] | 返回 `CodeCliConfigs`（per-tool map）+ 工具 preset 元信息 |
| `saveConfig` | 全量覆盖 | 全量覆盖，主进程写队列串行化 |
| `installTool` | 假安装 | `npm install -g --save-exact --prefix ~/.code-cli <pkg>` 真实执行；成功 → `--version` 回读真实版本；失败 → 返回 `{ ok:false, message }`，状态 error |
| `removeTool` | 假卸载 | `npm uninstall -g --prefix ~/.code-cli <pkg>` + 清状态 |
| `upgradeTool`（新增） | 无 | 重新 `npm install -g --save-exact --prefix ~/.code-cli` + 版本回读 |
| `checkVersion` | 有未接入 | 读真实 `--version`；`getLatestVersion` 走 `npm view` |
| `getAvailableTerminals` | 仅 Windows | 三平台探测 + 5 分钟缓存 |
| `writeConfigFiles` | 3 工具、无事务、含脱敏硬编码 | 9 工具 builders + 事务写入（临时文件+rename 原子替换+快照回滚+0600）+ 移除脱敏 |
| `readConfigFiles`（新增） | 无 | 读取磁盘上工具已生成配置（供 raw 编辑回显） |
| `clearConfig`（新增） | 无 | 清除/还原某工具生成的配置片段 |
| `launchTool` | 仅 Windows bat | 三平台终端唤起 + 环境变量注入 + shell 防护 + bat 0600 + 60s 清理 |
| `resolveProvider` | 有 | 保留，删除 openclaw-auth 兜底 |

### 4.2 9 工具配置生成（builders）

| 工具 | 配置文件 | 格式 | 关键内容 |
|------|---------|------|---------|
| Claude Code | `~/.claude/settings.json` | JSON | env: ANTHROPIC_API_KEY / ANTHROPIC_BASE_URL / ANTHROPIC_MODEL；permissions.fullAccess |
| Codex | `~/.codex/config.toml` + `auth.json` | TOML/JSON | model_providers（base_url/wire_api=responses）；model_provider 指向；OPENAI_API_KEY |
| OpenCode | `~/.config/opencode/opencode.json` | JSON | provider options（apiKey/baseURL）+ model |
| Gemini CLI | `~/.gemini/settings.json` + `~/.gemini/.env` | JSON/ENV | GEMINI_API_KEY / GEMINI_BASE_URL（gemini 协议）；启动带 `--model` |
| Qwen Code | `~/.qwen/` 或 qwen 约定 | JSON | OpenAI 兼容 base_url/apiKey |
| Kimi Code | `~/.kimi/` 或 kimi 约定 | JSON | OpenAI 兼容 base_url/apiKey |
| Qoder CLI | 无（provider-less） | — | 仅登录引导 |
| Copilot CLI | 无（provider-less） | — | 仅登录引导 |
| Pi | `~/.pi/` 或 pi 约定 | JSON | anthropic/chat 协议 base_url/apiKey |

> 具体路径与结构以原版 `cliConfig/builders.ts` 为蓝本，逐个验证该工具文档后实现；provider 名称段用工具语义 id（如 `claude`/`codex`/`opencode`），**严禁出现 yuan-platform 等脱敏字眼**。

### 4.3 事务写入（configWriter 对齐）

1. 对目标文件读取旧内容 → 快照（内存 + 临时文件）
2. 写 `<file>.<pid>.<ts>.tmp`（模式 0600）→ 校验 JSON 可解析 → `rename` 原子替换
3. 任一文件失败 → 回滚已写入文件（快照还原），返回错误
4. `clearConfig`：仅清除本工具生成的键/片段，保留用户手工内容（按工具支持合并语义）

### 4.4 三平台启动（对齐原版 CodeCliService）

- **安装位置（全平台）**：`~/.code-cli`（`--prefix` 用户目录）。`getCliPrefixDir()` = `join(homedir(), '.code-cli')`；`getCliBinDir()` = `join(prefixDir, 'bin')`（Windows 下为 `npm.cmd` 生成的 `.cmd` shim 所在目录）。版本检测/启动/卸载的 PATH 注入统一指向该 bin 目录（Windows 还需含内置 node 目录尾部，macOS/Linux 需含内置 node bin 尾部），不再指向应用安装目录。
- **终端检测**：macOS 用 LaunchServices 枚举 iTerm/Terminal/kitty/Alacritty/WezTerm/Ghostty/Tabby；Windows cmd/powershell/pwsh/wt/wsl；Linux which 探测 gnome-terminal/konsole/kitty/xterm。结果 5 分钟内存缓存，进程退出清理。
- **启动命令**：`posixQuote`/`escapeBatchText` 防注入；参数中的 model id 白名单校验（仅允许 `[A-Za-z0-9._:-]`）。
- **Windows**：生成 bat（0600 权限），chcp 65001 防中文乱码，`set PATH` 注入 `~/.code-cli/bin` + 内置 node 目录 + MinGit 尾部，60s 后与进程退出时双保险清理。
- **macOS/Linux**：`spawn` 终端应用 `--` 执行 `cd <dir> && <exec> [params]`；注入 MISE_* 清理与网关/密钥环境变量（本变更仅 PATH + 工具所需变量）。
- **环境变量注入**：移除 `getProviderApiKeyFromOpenClaw` 网关耦合，仅注入已解析 provider 的 apiKey/baseUrl（通过 env 而非命令行，避免泄露进程列表）。

## 五、前端设计（对齐原版组件树，中文）

### 5.1 hooks 分层

| hook | 职责 | 对齐原版 |
|------|------|---------|
| `useCodeCli` | 核心状态：configs + selectedTool + currentToolState + providers map + current/terminal/directory + 写队列 + upsert/delete/setCurrent/reorder/setTerminal/setDirectory/selectFolder | useCodeCli.ts |
| `useCliToolInstall` | 安装/升级/移除 + 状态（installing/updating/error） | useBinaryActions + useCliVersionStatuses |
| `useCliVersionStatuses` | 当前版本/最新版本/可升级标记 | useCliVersionStatuses.ts |
| `useSortedSupportedProviders` | 按模型协议兼容性过滤 + 排序（provider-less 工具返回空列表） | useSortedSupportedProviders.ts |
| `useConfigMetadata` | provider 的模型列表/默认模型解析 | useConfigMetadata.ts |
| `useConfigPanelController` | 编辑面板开合/回显/保存 | useConfigPanelController.ts |
| `useLaunchDialogController` | 启动对话框状态/目录/终端/启动 | useLaunchDialogController.ts |

> 移除原版 useOpenClawGatewayController / useCurrentCliConfigConnection（OpenClaw 与网关裁剪）。

### 5.2 组件

| 组件 | 内容 |
|------|------|
| `CodeCliPanel` | 根组件：hooks 组装 + 布局（Sidebar 左 + ContentPanel 右 + 弹窗） |
| `CodeCliSidebar` | 9 工具列表：图标（内置或首字母）、名称、安装状态点、版本、选中态 |
| `CodeCliContentPanel` | 版本状态卡（当前/最新/升级按钮）+ Provider 列表（ConfigList：搜索/拖拽排序/当前标记/删除/编辑） |
| `VersionStatusCard` | 展示当前版本、最新版本、可升级 badge |
| `ConfigList` | provider 条目：模型摘要、当前生效标记、编辑/删除/设为当前；空态引导"添加配置" |
| `ConfigEditPanel` | 模型选择器（共用数据源 useModelsCatalog/useProviderList 构建 provider+model 级联）+ 工具参数编辑（raw JSON）+ 保存/删除；provider-less 工具显示登录引导 |
| `LaunchDialog` | 工作目录（真实 `dialog:open` IPC）+ 终端下拉（三平台）+ 启动按钮（loading） |

### 5.3 模型选择器（共用数据源，用户指定）

- 数据：`useModelsCatalog()`（features/openclaw/apis/model → ModelCatalogItem[]，含 provider/model id）与 `useProviderList()`（ProviderWithKeyInfo[]）→ 前端组装 `{ providerId, providerName, modelId, modelName }[]`
- 过滤：按工具的 `modelProtocol` 匹配 provider 的 `apiProtocol`（anthropic-messages / openai-responses / chat / gemini），不匹配的不展示
- 选中保存：`upsertProviderConfig(providerId, { modelId })` → 写队列持久化

## 六、脱敏要求

- 删除 `buildCodexConfig`/`buildOpenCodeConfig` 中的 `yuan-platform`、bat `title/echo` 中的 `Yuan Platform` 字样
- provider 名称段统一使用工具语义 id（`claude`/`codex`/`opencode`/`gemini`/`qwen`/`kimi`/`pi`）
- 注释不得出现"同步自/移植自/对齐"原版表述

## 七、兼容性与迁移

- `CodeCliStore.getConfig()`：读旧 `CodeCliStoreConfig{tools[]}` → 迁移为 `CodeCliConfigs` map（tools 中 status/version 汇入对应 tool state），首读后写回新结构
- 删除旧 `CliToolConfig`/`CodeCliStoreConfig` 业务类型或保留为迁移中间态（内部使用，不导出 UI）
- 现有 `LaunchDialog.tsx`/`CodeCliSettings.tsx` 由新 `CodeCliPanel` 体系替代，文件删除或转为重导出（决定：删除，避免死代码）

## 八、风险与对策

| 风险 | 对策 |
|------|------|
| 各 CLI 配置文件格式/路径与实现不符 | 每个工具配置生成前查证官方文档；raw 编辑器可手工修正；事务写入保证不损坏原文件 |
| npm 全局安装跨平台（macOS/Linux 内置 node 路径差异） | getBundledNodeDir 按 platform 分支；npm bin 目录注入 PATH |
| provider-less 工具体验受限 | 明确登录引导文案，功能边界写进 AC |
| 迁移破坏旧数据 | 迁移函数只读不改写原行，失败回退旧结构读取 |
