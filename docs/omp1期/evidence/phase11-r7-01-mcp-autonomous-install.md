# 第十一轮 R7-01：模型自主安装 MCP 的搬运调查与方案设计

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-01。
> 上游只读：`D:\code\oh-my-pi`，交付目标 tag `v19.4.0`（`b28a3d93`）；分析 HEAD 为 `v19.4.1-636`，**不采用 19.4.1 未发版内容**。以下上游证据均以 `git show v19.4.0:<path>` 取数。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`）。工作区含其他会话未提交改动，本文**只写本文件**，未改任何业务代码、未提交、未安装、未运行实例。
> 输入：`66`（P0/P1/P2、§5）、`67`（§4/§6/§8/§9）、`evidence/phase11-r5-07-mcp.md`、`evidence/phase11-r6-11-conformance-matrix.md`、`evidence/P8-05-mcp-host.md`。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **上游可被模型调用的“安装”入口只有一个半**：`/mcp add`（斜杠命令）与 `omp plugin install` 都是**用户入口、不是模型工具**；真正能被模型经 bash 工具触达的只有 `o2ctl mcp mount`（嵌入式 shell 命名空间，**仅运行时段挂载、不落配置**）。**上游不存在 `omp mcp add` CLI 子命令**（`packages/coding-agent/src/commands/` 无 `mcp.ts`）。因此“模型通过 bash 执行 `omp mcp add`”**不可行**，而“模型通过 bash 执行 `o2ctl mcp mount`”**可行但只在当前会话有效**。
2. **上游安装逻辑骨架**：写配置走 `config-writer.ts`（per-file 文件锁 + 临时文件原子 rename + 校验 + 同名拒绝）；`/mcp add` 有“快加/向导”两态并带远程鉴权探测与 OAuth；`o2ctl mcp mount` 解析 stdio/url/stdin 三形态并在鉴权失败时拉起 OAuth；`plugin-cli.ts` 负责 npm/git/marketplace 插件安装（可能间接带来 MCP server）；`foreign-config-migration.ts` 启动期把其他工具的项目级配置拷贝进用户 `mcp.json`；`oauth-discovery.ts` 提供鉴权探测与端点发现。
3. **下游现状**：已有完整的管理面与运行时（`McpService.addMcpServer`、nodeServer `/ai/mcp` 路由、`mcp:marketInstall` 市场安装、`yuna://mcp/install` 协议导入、`workspaceDiscovery` 工作区导入、`McpClientRuntime`/transport 的 npx→bun 解析、stdio 信任门）。**缺口只有一个关键点：没有“模型可调用”的安装工具**——现有安装全部由 UI/协议驱动。
4. **可搬运性判定**：**不以“搬上游 CLI/斜杠命令”为目标**（上游本就没有模型 CLI），而是**借上游 `o2ctl mcp mount` 的模型可调用范式 + 下游既有 `McpService` 能力**，新做一个模型侧工具（推荐以 builtin inMemory MCP server 承载，对齐下游 `builtin.skills` 的 `skills` 工具形态）。方案含 4 条候选形态，推荐方案 B。
5. **建议**：**W1 后搬运（不是立即，也不是不搬）**。首版只开“**审批档**”（每次安装需用户确认，第三方面包一律高危），验证通过后再开“全自主档”（用户显式偏好 + 白名单 + 审计 + 回滚）。归属：**PR-08（MCP）后续增量；若独立拆分为 PR-16，依赖 PR-08 与 PR-00 测试夹具**。
6. **价值高、风险高**：能补上“对话内自助接入 MCP”的能力，且下游可借持久化+审计超越上游“仅运行时段挂载”；但第三方面包供应链、server 指令 prompt injection、权限提升与 OAuth UX 必须先定策略。

---

## 2. 上游安装逻辑盘点

> 全部为 `v19.4.0` 只读事实。文件路径前缀 `packages/coding-agent/src/`。

### 2.1 `mcp/config-writer.ts`：配置写入的原子与串行化

| 能力 | 证据（文件:行） | 要点 |
|---|---|---|
| 文件锁 + 父目录预建 | `mcp/config-writer.ts:31-35` | `withConfigLock` 先 `mkdir(dirname,{recursive,mode:0o700})` 再 `withFileLock(filePath, fn)`，避免首次写入锁目录 ENOENT |
| 原子写 | `mcp/config-writer.ts:59-80` | 写 `${filePath}.${pid}.${uuid}.tmp`（`mode:0o600`）后 `rename` 到目标；失败删除临时文件；成功后 `invalidateFsCache` |
| 名称校验 | `mcp/config-writer.ts:86-104` | ≤100 字符；允许字母数字 `_.:-` 与单个空格；空名/非法字符拒绝 |
| add（拒绝同名） | `mcp/config-writer.ts:112-114` → `putMCPServer(...,false)` `:127-156` | 锁内读改写；`!replace && existing.mcpServers[name]` 抛 `Server "x" already exists` |
| update（存在即覆盖/否则新增） | `mcp/config-writer.ts:122-124` → `putMCPServer(...,true)` | replace=true 时同名覆盖 |
| remove | `mcp/config-writer.ts:163-179` | 锁内删除，不存在抛错 |
| scope 定位 | `mcp/config-writer.ts:274-287` | `SetMcpServerEnabledOptions.userPath` 必填、`projectPath?` 可选（项目配置被禁用时绝不写项目文件）；`sourcePath` 限定本仓自有格式 |
| 启用/禁用与黑白名单 | `mcp/config-writer.ts:311-357` | 先按 source→project→user 顺序改 `enabled`；非可写来源走 user 级 `disabledServers`/`enabledServers` 覆盖 |

> 区间变化（R5-07 已记录）：`putMCPServer` 合并 add/update、`projectPath` 改可选；**原子写与文件锁在 `v19.2.1` 已存在**，非本轮新增。

### 2.2 `/mcp add`（ACP/text 斜杠命令）`slash-commands/helpers/mcp.ts`

- 入参解析 `parseMcpAddArgs`（`slash-commands/helpers/mcp.ts:74-119`）：`<name> [--scope project|user] [--url <url> --transport http|sse] [--token <token>] [-- <command...>]`；默认 `scope=project`、`transport=http`；`--url` 与 `-- <command>` 互斥；`--token` 必须配 `--url`。
- 配置组装 `buildMcpServerConfig`（`:121-132`）：stdio 取 `command+args`；http/sse 自动补 `https://`，token 转 `Authorization: Bearer`。
- 落盘 `handleAddCommand`（`:204-216`）：直接 `addMCPServer(getMCPConfigPath(scope, cwd), name, config)`，失败回显。
- 分发 `:424-425`。
- 该路径**无鉴权探测、无 OAuth、无“测试连接”**；是“非交互快加”。

### 2.3 `/mcp add`（TUI 控制器）`modes/controllers/mcp-command-controller.ts`

- 快加解析 `#parseAddCommand`（`:251-314`）：同 2.2 的语法；无 url 且无 command 时进入向导。
- `#handleAdd`（`:317-357`）：有 `quickConfig` 时，远程地址先 `#authorizeQuickAdd`（探测+OAuth），再 `#handleWizardComplete`；否则弹 `MCPAddWizardModel` 交互向导。
- `#authorizeQuickAdd`（`:360-442`）：`#handleTestConnection` 探测 → `analyzeAuthError` 判定是否需要鉴权 → `discoverOAuthEndpoints`/`fetchResourceMetadataScopes` 补 scope → `runMcpOAuthFlow` → `persistMcpOAuthResult`。
- **落盘并热重载** `#handleWizardComplete`（`:592-652`）：`addMCPServer(...)`（`:594`）→ `reloadServers()`（`:595`）→ 等待连接/补测 → `session.refreshMCPTools(manager.getTools())`（`:568`/`:588`）→ 可选激活工具。
- 说明：**“写配置→重连→刷新工具”在同一条用户命令里闭环**，且连接失败会提示“已添加但未连接”。

### 2.4 `o2ctl/mcp.ts`：嵌入式 shell 的运行时挂载（模型可达）

- 用法（`:19-30`）：`mount <name> [opts] -- <cmd>` / `--url <url> [--transport http|sse] [--header] [--token]` / `-`（stdin JSON）/ `mount <name>`（激活已配置未启用）/ `unmount|status|reconnect|list`。
- 三形态解析 `parseMount`（`:75-199`）：互斥校验；stdio 强制 `cwd` 解析、`envPolicy:"literal"`；远程 `headerPolicy:"origin-locked"`；`--timeout`/`--no-instructions`。
- 执行 `runMcpCommand`（`:336-401`）：`mount` 走 `connectWithOAuth(... manager.mountServer(name, config, {replace, signal}))`（`:346-358`），成功后 `session.syncMCPTools?.()`；`list/status/unmount/reconnect` 对应 manager 状态 API。
- OAuth 兜底 `connectWithOAuth`（`:229-264`）：仅当 `analyzeAuthError(...).requiresAuth` 且会话有 UI/authStorage 时，开授权页并等待登录，凭证落 url-keyed 行，**不写配置**（session-owned）。
- **语义关键**：`mount` 是 **in-memory / session-owned 挂载**，跨 `/mcp reload` 存活但**不写 `.omp/mcp.json`**；进程结束后消失。

### 2.5 `cli/plugin-cli.ts`：npm/git/marketplace 插件安装

- `runPluginCommand`（`cli/plugin-cli.ts:78-120`）分派 `install/uninstall/.../marketplace`。
- `handleInstall`（`:410-560`）：先 `classifyInstallTarget` 分类（npm / git / 本地路径 / `name@marketplace`）；marketplace 走 `handleMarketplaceInstall`（`:459-495`）；本地路径 link（`:496-532`）；npm 走 `manager.install(spec,{force,dryRun})`（`:535-560`）。
- `handleMarketplace`（`:135-226`）：`marketplace add/remove/update/list`。
- 关系：**插件本身不是 MCP server**，但 marketplace 插件可携带 MCP 声明，从而间接引入 server；不是“直接 add MCP”。

### 2.6 `modes/foreign-config-migration.ts`：启动期外部配置迁移

- 目标（`:1-20`）：读取其他工具（仅项目级）的 `mcpServers`，首次启动时提示是否导入。
- 扫描 `findInheritedConfig`（`:387-405`）→ `scanSource` 读 `readMCPConfigFile(...).mcpServers`（`:351`）。
- 落地 `keepInheritedConfig`（`:407-430`）：`addMCPServer(mcpConfigPath, item.name, item.config)`（`:416`）写入**用户级** `mcp.json`。
- 入口 `pendingForeignConfigMigration`（`:227-258`）/ `offerForeignConfigMigration`（`:475`）在交互启动期调用；**非模型可调用**。

### 2.7 `mcp/oauth-discovery.ts`：鉴权探测与端点发现（辅助）

- `analyzeAuthError`（`mcp/oauth-discovery.ts:257-338`）：从 401/`WWW-Authenticate` 判定 oauth/apikey、抽取挑战 scope。
- `discoverOAuthEndpoints`（`:487+`）：RFC 8414/9728 well-known 发现授权/令牌端点、issuer 精确匹配（`OAuthIssuerMismatchError` `:461`）。
- `fetchResourceMetadataScopes`（`:418-433`）：受保护资源元数据取 scope。
- 被 2.3/2.4 的 add/quick-add/mount 复用；**本身不是入口**。

### 2.8 上游入口面清单

| # | 入口 | 载体 | 是否模型可调用 | 落盘 |
|---|---|---|---|---|
| 1 | `/mcp add`（ACP/text） | 斜杠命令 | 否（用户命令） | 是 |
| 2 | `/mcp add`（TUI 向导/快加） | TUI 交互 | 否 | 是 |
| 3 | `o2ctl mcp mount` | 嵌入式 shell 命名空间 | **是（经 bash 工具）** | 否（session-owned） |
| 4 | `omp plugin install` | CLI | 否（用户 CLI；模型若 bash 可跑，但非 MCP add） | 插件目录 |
| 5 | 外部配置迁移 | 启动期用户提示 | 否 | 是（用户级） |
| 6 | `config-writer` API | 库函数 | 否（内部） | 是 |
| 7 | `oauth-discovery` | 库函数 | 否（辅助） | 否 |

---

## 3. 模型可调用性判定

### 3.1 上游：`o2ctl mcp mount` 是唯一模型可达安装动作

- bash 工具把 `o2ctl` 注入为 shell 命令命名空间：`tools/bash.ts:1172-1195`（`namespaces.mcp = session.mcpManager !== undefined && enableMCP !== false`，`#mcpEnabled` 见 `:1117-1120`；`runO2ctlCommand` 分发见 `o2ctl/index.ts:20-48`）。
- **系统提示明确教模型用它**：`prompts/tools/bash.md:21-24`：
  - `o2ctl mcp mount <name> -- <cmd>` / `--url ...`；“mount 后其工具会被宣告”（`Its tools are announced once mounted`）；
  - `o2ctl mcp mount <name>` 连接已配置未启用的 server；`unmount|status|reconnect|list`。
- 结论：**模型能“装”到当前会话**（`manager.mountServer`），但：
  1. **不持久化**（`docs/mcp-runtime-lifecycle.md`/R5-07 §6.3：mount 常驻内存、配置同名时配置项胜出、失败不留挂载）；
  2. **作用域=进程内 session-owned**，不是 user/project 配置；
  3. 需要会话开启 MCP；OAuth 远程 server 会拉用户浏览器登录。

### 3.2 `omp mcp add` 不可行的证据

- `packages/coding-agent/src/commands/` 无 `mcp.ts`（`git ls-tree v19.4.0 -- .../commands` 输出无 mcp）。
- `/mcp add` 只存在于 `slash-commands/helpers/mcp.ts` 与 `modes/controllers/mcp-command-controller.ts`，是**斜杠命令/交互控制器**，不注册为工具。
- `package.json`/CLI 命令表未提供 `mcp` 子命令；`o2ctl` 是 shell 内置命令名（`o2ctl/index.ts:9`），不是可执行文件。
- 因此模型经 bash 执行 `omp mcp add` 会得到“未知子命令/找不到命令”，**不可行**。

### 3.3 下游：模型可执行 shell，但同样无 `omp mcp`

- 下游模型具备 `executeCommand`（`src/main/utils/ai/tools/basics/executeCommand.ts:139-151`，name=`executeCommand`）与终端 `writeCommand`（`src/main/utils/aiRuntime/agents/terminal/terminalTools.ts:118-124`）。
- 但下游**不随包分发上游 `omp` CLI**，且上游本无 `omp mcp`；故“照搬上游 CLI”路线不成立。
- 下游也没有“斜杠命令”概念给模型调用。

**判定汇总**：上游模型可调用安装入口 **1 个**（`o2ctl mcp mount`，运行时段）；下游模型可调用安装入口 **0 个**（只有 UI/协议/商店）。

---

## 4. 下游现状与缺口

### 4.1 管理面与写入

| 能力 | 证据（文件:行） | 说明 |
|---|---|---|
| 添加 | `src/main/utils/aiRuntime/mcp/McpService.ts:63-70` | `refreshShellEnv()` 失效 PATH 缓存后 `McpServerStore.createConfig` |
| 更新/删除/连接/重启/信任 | `McpService.ts:73-97`、`:100-116`、`:119-146`、`:168-186`、`:270-282` | 内置/插件 server 有纵深防御；连接成功 `registerMcpTools` |
| 存储 | `src/main/utils/nodeServer/store/ai/mcp.ts:280-319`（`createConfig`）、`:239-248`（`getAll`） | **SQLite 单库（全局）**，非 user/project 文件；`getAll` 合并插件贡献 |
| 类型 | `src/main/utils/aiRuntime/mcp/types.ts:7`（来源）、`:10-59`（配置）、`:62-65`（创建参数） | 来源含 `builtin/manual/imported/market/protocol/workspace/unknown`，**无 `agent`** |
| 路由 | `src/main/utils/nodeServer/router/ai/mcp.ts:33-61`、`server/ai/mcp.ts:113-121` | `McpAddServer`/`McpImportConfig`/`McpUploadPackage`/`McpNpmSearch` 等 27 条 |

### 4.2 既有“安装”入口（全部 UI/协议驱动）

- **npm 市场安装（旧 AI 页）**：`src/renderer/src/features/ai/pages/McpManager/components/McpMarketModal.tsx:169-203` —— 调 `addServer`，`command:'npx'`、`args:['-y', fullName]`、`timeout:120000`、`source:'market'`、`isTrusted:false`、`autoStart:false`（装完需手动连接）。
- **npm 市场安装（yuna）**：`src/renderer/packages/ide/src/features/yuna/components/settings/McpMarketView.tsx:82,117` 调 `mcp:marketSearch`/`mcp:marketInstall`；桌面态转 `mock/yunaShellMock.ts:1313-1369` → `/mcp/npm-search`、`/mcp/add-server`（`source:'market'`、**`isTrusted:true`**、`timeout:120000`），成功后异步 `/mcp/connect`（`:1366-1369`，首连触发 npx 下载）。
- **`yuna://mcp/install` 协议**：`src/main/utils/aiRuntime/mcp/mcpProtocolHandler.ts:39-46` 判定、`:115` 推 `mcp:protocol-install`、`:169-218` 支持 `{mcpServers}`/数组/单 server 三格式；前端 `src/renderer/src/features/ai/pages/McpManager/index.tsx:299-317` 收到后批量写入。
- **工作区自动发现**：`src/main/utils/aiRuntime/mcp/workspaceDiscovery.ts:159-252`（30s per-root 节流 `:33`）、导入 `:67-103`（`source:'workspace'`、`autoStart:true`、stdio `isTrusted:false`→pending-trust `:86-88`）；只读工作区文件后写入全局库。
- **包导入**：dxt/mcpb `server/ai/mcp.ts:568-693`（zip-slip 防护 `:529-534`；`source:'imported'`）。
- **能力源策略**：`McpToolAdapter.ts:38-48` 把 `source==='market'` 归入 `plugin` 能力源，受能力源开关约束。

### 4.3 运行时与工具刷新

- `McpClientRuntime` 连接与信任门：`src/main/utils/aiRuntime/mcp/McpClientRuntime.ts:674-687`（stdio 且 `!isTrusted && !isBuiltin` → `pending-trust`）。
- npx 解析：`src/main/utils/aiRuntime/mcp/transport/index.ts:189-246` —— 先 `findCommandInShellEnv('npx', env)`，缺失回退内置 `bun`；`envPolicy:'literal'` 语义。
- 工具适配/注册：`mcp/McpToolAdapter.ts:170-217`（`registerMcpTools`）、`:220-238`（`unregister`）、`:279-`（`syncMcpToolsToRegistry` 拉取活跃 server 并 reconcile）。
- 每轮准备：`core/prepareRuntime.ts:24-26` 调 `syncMcpToolsToRegistry()`；被 `core/AiRuntimeCore.ts:495`、`:873` 每轮调用，**新连接 server 的工具可在下一轮被模型看到**。
- 审批：`McpToolAdapter.ts:68`（`autoApproveTools`）、`:163-164`（`needsApproval`）。
- builtin inMemory MCP server 范式（可直接承载模型工具）：`builtins/defaults.ts:86-94`（`builtin.skills` → `createSkillsServer()`）、`builtins/skills/index.ts:137-169`（`server.registerTool('skills',{inputSchema:{action:z.enum([...])}},handler)`）。
- 模型侧命令工具：`executeCommand`（`ai/tools/basics/executeCommand.ts:139-151`）、终端 `writeCommand`（`agents/terminal/terminalTools.ts:118-124`）。

### 4.4 缺口

| # | 缺口 | 影响 |
|---|---|---|
| G1 | **无模型可调用的安装工具** | 对话内无法自助安装，模型只能“告知用户去设置页” |
| G2 | 安装后无统一“握手→刷新→回滚”编排 | 现市场装完只异步 `/mcp/connect`，失败不回滚配置 |
| G3 | 无第三方来源风险分级/审计 | `npx -y` 供应链、prompt injection 无拦截与留痕 |
| G4 | 无幂等/并发去重/安装节流 | 模型自主后可能重复装、名称冲突、安装风暴 |
| G5 | 无“agent”来源与作用域语义 | 无法区分“模型装的”与“用户装的”；单库无 user/project |
| G6 | 凭证入口未收敛 | 若允许模型传 header/token，存在明文泄露面 |

---

## 5. 可搬运方案（工具/流程/权限/两档自主度）

### 5.1 目标与边界

- 目标：让模型在对话中完成“**检索 → 校验 → 权限确认 → 写配置 → 启动握手 → 工具刷新 → 失败回滚**”，并把动作纳入审计。
- 非目标：不搬上游 `/mcp add` 斜杠命令与 TUI 向导（下游无载体）；不搬 `omp mcp` CLI（上游不存在）；不默认 `npx -y` 无确认安装。

### 5.2 四条候选形态

| 方案 | 形态 | 优点 | 缺点 | 采纳 |
|---|---|---|---|---|
| A | 独立 `ToolRegistry` 工具（如 `mcp_install`） | 直接、无 MCP 协议开销 | 与既有“工具走 builtin MCP”风格不完全一致 | 备选 |
| **B** | **新增 builtin inMemory MCP server（`builtin.mcp`）暴露 `mcp` 工具** | 与 `builtin.skills` 完全同构；天然带 `autoApproveTools`/审批；生命周期由 registry 管 | 需在 `defaults.ts`/`seed.ts` 注册 | **推荐** |
| C | 封装命令（扩展 `executeCommand` 白名单/新增 CLI） | 复用 bash 语义 | 下游无 `omp`，自造 CLI 维护成本高，且绕过 store/审批 | 否 |
| D | 对齐上游 `o2ctl mcp mount` 的运行时段挂载 | 与上游一致、最轻 | 不持久化，不满足“安装”诉求 | 可作为 v0 过渡 |

> 推荐 **B**：新增 `builtin.mcp`（`defaults.ts` 仿 `:86-94`，`seed.ts` 仿 `:27-56`），工具名 `mcp`，`defaultAutoApproveTools:[]`（默认审批）。若嫌 MCP 协议开销，可用 A，但 handler 复用同一 core。

### 5.3 工具入参/出参 interface（禁止 any）

```ts
// 动作枚举
export type McpToolAction =
  | 'search'
  | 'install'
  | 'remove'
  | 'list'
  | 'connect'
  | 'disconnect'
  | 'status';

// 安装来源
export type McpInstallSource = 'npm' | 'git' | 'url' | 'package';

// 传输类型（与下游 types 对齐，不含 inMemory 以禁止模型自造内置）
export type McpToolTransport = 'stdio' | 'sse' | 'streamableHttp';

// 作用域：v1 仅 user(全局托管库)；project 预留
export type McpToolScope = 'user' | 'project';

export interface McpToolInput {
  action: McpToolAction;
  /** 目标 server 名（install/remove/connect/disconnect/status 必填） */
  name?: string;
  /** 搜索关键词（action=search） */
  query?: string;
  /** 安装来源（action=install） */
  source?: McpInstallSource;
  /** 包规格，建议带版本：@scope/pkg@1.2.3 / github:user/repo#v1（action=install, source=npm/git） */
  packageSpec?: string;
  /** 传输类型（action=install；url 类必填） */
  transport?: McpToolTransport;
  /** stdio 命令（须在允许的可执行白名单内，如 npx/uvx/node/python） */
  command?: string;
  /** stdio 参数 */
  args?: string[];
  /** stdio 环境变量（禁止承载密钥，密钥走 OAuth/凭据库） */
  env?: Record<string, string>;
  /** 远程 URL（https 或 127.0.0.1） */
  url?: string;
  /** 远程请求头（禁止 Authorization；密钥走 OAuth/凭据库） */
  headers?: Record<string, string>;
  /** 作用域，默认 user */
  scope?: McpToolScope;
  /** 安装后是否自动启动握手，默认 true */
  autoStart?: boolean;
  /** 连接/握手超时毫秒 */
  timeoutMs?: number;
  /** 用户显式确认第三方风险（审批档下由用户确认后回填） */
  riskAck?: boolean;
}

export interface McpInstallRisk {
  level: 'low' | 'medium' | 'high';
  reasons: string[];
  requiresApproval: boolean;
}

export interface McpToolOutput {
  ok: boolean;
  action: McpToolAction;
  serverId?: string;
  name?: string;
  status?:
    | 'connected'
    | 'connecting'
    | 'disconnected'
    | 'pending-trust'
    | 'error';
  toolCount?: number;
  /** 安装/连接后的风险分级（供展示与审计） */
  risk?: McpInstallRisk;
  /** 需要用户审批时为 true，模型应结束本步等待审批 */
  needsApproval?: boolean;
  /** 名称冲突/可替代建议 */
  suggestions?: string[];
  error?: string;
  /** 审计记录 id（可回查动作与结果） */
  auditId?: string;
}
```

> 与下游既有类型映射：`McpToolTransport→types.ts:4`；`McpToolInput→CreateMcpServerParams(types.ts:62-65)`；写入 `source` 须新增 `'agent'`（`types.ts:7`）。

### 5.4 安装流程（core 编排）

```
search/list/status（只读，免审批）
  └─ install:
     1) 校验：名称合法/非内置保留名/传输形态/URL scheme/命令白名单/包规格去重
     2) 风险分级 → 审批档则返回 needsApproval=true（结束一步，等待用户批准）
     3) 写配置：McpService.addMcpServer({... source:'agent'})  // McpService.ts:63
     4) 启动握手：McpService.connectMcpServer(serverId)          // McpService.ts:119
        - stdio 未信任 → pending-trust（McpClientRuntime.ts:674-687）
        - 远程 401 → 进入 OAuth 授权（复用既有 reauthorize 流程）
     5) 工具刷新：registerMcpTools + syncMcpToolsToRegistry（McpToolAdapter.ts:170/279）
        - 下一轮 prepareRuntime 生效（prepareRuntime.ts:24-26；AiRuntimeCore.ts:495/873）
     6) 失败回滚：未连接/超时/握手失败 → removeMcpServer(serverId) + unregisterMcpTools
  └─ 返回 McpToolOutput（含 status/toolCount/risk/auditId）
```

- 每一步都要**幂等/节流**（见 §6）。
- `autoStart=false` 时只写配置不握手（与市场安装“装完手动连接”一致）。

### 5.5 两档自主度

| 档位 | 触发 | 允许动作 | 安全控制 |
|---|---|---|---|
| **审批档（默认）** | 未开启偏好 | 模型可 `search/list/status`；`install/remove/connect` 一律 `needsApproval` | 每次写/连前弹审批（工具 `needsApproval`）；展示风险分级与来源；第三方面包一律 high；`npx -y` 首次下载需确认；不得`localhost` |
| **全自主档** | 用户显式开启 `mcp.agentInstall.autoApprove=true` | 在**白名单**内免逐次审批 | 仅允许 npm scope 白名单/固定版本、禁止本地路径与 shell 元字符、仅 https/127.0.0.1、每会话安装上限、冷却、全程审计、失败回滚；远程 OAuth 仍需用户浏览器同意 |

- 审批复用下游既有 `ToolEntry.needsApproval`（`McpToolAdapter.ts:163-164` 同款）。
- 全自主档的“白名单/版本/来源”由设置项维护（建议随 PR-08 的设置面一起）。

---

## 6. 幂等/冲突/安全

### 6.1 幂等、并发、节流

| 主题 | 设计 | 依据 |
|---|---|---|
| 同名幂等 | `name` 已存在且连接事实等价 → 直接返回既有 `serverId`（复用 `isEquivalentMcpServerEntry`，`workspaceDiscovery.ts:26-30` 已引入） | `nodeServer/store/ai/mcp.ts:239-248` |
| 同名冲突 | 存在但不等价 → 返回 `error:'name_conflict'` + `suggestions`，不覆盖 | `config-writer.ts:143-145` 同名拒绝语义 |
| 保留名 | 拒绝内置名（`BUILTIN_SERVER_NAMES`，`server/ai/mcp.ts:48-49`）与 `plugin-mcp:*`/`ide.*` | 同上 |
| 并发去重 | 以 `name` 为键的 in-flight `Map<string, Promise<McpToolOutput>>`，同键复用同一 Promise | 新实现 |
| 安装节流 | 每会话/每 5 分钟安装上限 + 冷却；复用 `workspaceDiscovery.ts:33` 的 per-root TTL 思路 | 新实现 |
| 重复工具刷新 | `syncMcpToolsToRegistry` 自身幂等（同名覆盖） | `McpToolAdapter.ts:279-` |

### 6.2 作用域

- **v1：仅 `user`（全局托管 SQLite 库）**——与下游现有 `McpServerStore` 一致。
- **`project` 预留**：若未来要写工作区 `.mcp.json`，应借上游 `config-writer` 的**文件锁 + 临时文件原子 rename**（`config-writer.ts:31-80`）实现，而不是直接 `fs.writeFile`；且工作区文件目前是**只读导入源**（`workspaceDiscovery.ts`），写入会与导入去重逻辑交叉，需单独设计。

### 6.3 凭证

- 工具入参**禁止** `Authorization`/`token`（命中直接 `error:'credentials_not_accepted'`），统一走 OAuth 授权或既有凭据库；`env` 禁含密钥。
- 审计/日志/工具结果对 headers 的敏感键做脱敏（`authorization`/`cookie`/`token`）。
- 远程沿用既有 `headerPolicy:'origin-locked'` 思路（上游 `o2ctl/mcp.ts:188-190`）。

### 6.4 安全控制清单

| 威胁 | 控制 |
|---|---|
| 第三方 npm/git 供应链 | scope 白名单 + 固定版本 + registry 元数据/完整性校验 + 审计；首次 `npx -y` 需确认（对齐 `66 §9.2` “首次 npx 远程包需确认，不默认 -y”） |
| prompt injection（server instructions） | server 指令视为不可信（上游 `prompts/system/mcp-instructions-notice.md:1-15` 明确“server-controlled and may not be verified”）；不因 server 指令放宽审批；不覆盖 system prompt |
| 命令注入/任意执行 | stdio `command` 限可执行白名单；拒绝 shell 元字符、绝对路径、本地文件执行（除非审批档显式确认） |
| 网络 SSRF/明文 | URL 仅 `https` 或 `127.0.0.1`；禁止 `localhost`（仓库规则）；禁用明文 http（除本机） |
| 权限提升 | 模型装的 server 标记 `source:'agent'`，默认 `isTrusted:false`；高危 tool 仍需逐次审批（`McpToolAdapter.ts:163-164`） |
| 安装风暴/DoS | 上限 + 冷却 + in-flight 去重 + 连接超时（`mcpStartupCore`/`McpClientRuntime` 既有超时） |
| 审计缺失 | 记录 action/name/spec/source/risk/approver/result/time，不记密钥；落 stats 或专用日志 |
| 失败半状态 | 握手失败自动 `removeMcpServer + unregisterMcpTools`；`autoStart=false` 不握手 |

---

## 7. 测试与验收步骤（本轮不执行）

### 7.1 Jest 测试清单（纯 core 优先）

1. 名称校验：空/超长/非法字符/内置保留名/`plugin-mcp:`/`ide.` 前缀拒绝。
2. 传输形态：stdio 必填 command；url 类必填 url；`--url` 与 `-- <command>` 互斥。
3. 风险分级：npm scope 白名单→low；任意 npm/git/本地路径→high；远程 https→medium；明文 http/localhost→拒绝。
4. 幂等：同名等价返回既有 id；同名不等价返回 `name_conflict`。
5. 并发去重：同 name 并发 install 只产生一次写入/连接。
6. 节流：超过每会话上限返回 `rate_limited`。
7. 审批档：install 返回 `needsApproval=true` 且不写库；`riskAck` 后继续。
8. 全自主档：白名单内免审批；本地路径/shell 元字符/host 仍拒绝。
9. 凭证拒绝：入参含 `Authorization`/`token` 或 env 疑似密钥 → `credentials_not_accepted`。
10. 握手成功：mock `connectMcpServer` connected → `registerMcpTools` 被调用 → 输出 `toolCount`。
11. 握手失败回滚：connect 抛错 → `removeMcpServer` + `unregisterMcpTools` 被调用，库中无残留。
12. `autoStart=false`：只写配置不调用 connect。
13. 审计：成功/失败均产出 `auditId`，且不含密钥明文。
14. workspaceDiscovery 回归：模型安装不破坏 `source:'workspace'` 的导入去重。
15. 内置 inMemory server 冒烟：`builtin.mcp` 注册、`autoApproveTools=[]`、工具出现在 registry。

> 测试设施：复用 P8-05 的真实 stdio 夹具（`P8-05-mcp-host.md §1/§2`）与 R4-03 的假 MCP server；Jest 强制。

### 7.2 实机验收步骤（供 W1 执行，不在本轮）

1. 明暗双主题打开 MCP 设置页，确认新增“模型安装”审计/来源标识无空白、无重复。
2. 开审批档，对模型说“安装某 npm MCP 服务”→ 弹审批 → 批准 → 列表出现并 `pending-trust`/连接。
3. 连接成功后，下一轮对话中模型能 `list` 到该 server 的工具（验证 `prepareRuntime` 生效）。
4. 重启应用，确认 server 仍在（持久化）。
5. 对同名再次安装 → 返回幂等/冲突，不产生重复行。
6. 人为让握手失败（错误包名）→ 列表无残留（回滚）。
7. 尝试传 token/header → 被拒；日志无明文。
8. 全自主档 + 白名单正例/反例各一，验证节流与拒绝。
9. 检查审计记录可回查动作、来源、风险、结果。

---

## 8. 价值/工作量/风险与建议

| 维度 | 评估 |
|---|---|
| 价值 | **高**：补“对话内自助接入 MCP”；下游可借持久化+审计超越上游仅 session mount；与既有市场/工作区导入形成闭环 |
| 工作量 | **M（约 5–8 人日）**：core 工具/编排 3–4d；安全（分级/审计/审批/脱敏）2–3d；测试 1–2d；不含 UI 设置面 |
| 风险 | 供应链（`npx -y`）、prompt injection、命令执行越权、OAuth UX、幂等/回滚、测试夹具；多为 P1，可在审批档内收敛 |
| 依赖 | PR-08（MCP 传输 mount/授权已在进行）、PR-00（测试夹具）、既有 `McpService`/store/transport |
| 建议 | **W1 后搬运**：先合 PR-08 与夹具，再以“审批档”交付（方案 B）；全自主档由用户偏好 + 白名单 + 审计灰度开启 |
| 所属 PR | **PR-08（MCP）后续增量**；若独立拆分则 **PR-16**，硬依赖 PR-08 + PR-00 |
| 不搬理由排除 | 不选“不搬”：上游范式（`o2ctl mcp mount` 模型可达）+ 下游能力（add/connect/refresh/trust）已齐备，只差一个工具与安全层，性价比明确 |

---

## 9. 风险与待决

1. **[待决] 自主程度默认值**：全自主档是否默认关闭、白名单由谁维护（产品/安全）。
2. **[待决] 第三方包策略**：是否允许任意 npm scope、是否强制固定版本、是否接 registry 完整性/SBOM（对齐 `R4-07`）。
3. **[待决] prompt injection 边界**：server instructions 的展示与信任策略；模型装的 server 指令是否可进入 system prompt。
4. **[待决] 作用域**：是否要 project 级安装（写工作区 `.mcp.json`）；若做，需与 `workspaceDiscovery` 的只读导入去重统一。
5. **[待决] 凭证入口**：是否永远禁止工具传 header/token，还是仅在审批档允许（建议永远禁止）。
6. **[待决] `source:'agent'` 类型扩展**：需改 `types.ts:7`，属跨模块类型变更，按规则须确认不影响既有 switch/能力源映射（`McpToolAdapter.ts:38-48`）。
7. **[未确认] 上游 `o2ctl mcp mount` 在不同宿主（ACP/RPC/print）下的可用性差异**：本文以 TUI/bash 注入证据为准，未逐一验证各宿主。
8. **[未确认] 下游是否另有“模型工具”注册入口**：本文按 `builtin.skills`/`builtinTools` 范式推断；若未来有统一工具总线，应以总线为准。

---

## 10. 结论

- 上游“模型自主安装 MCP”实际上**只有 `o2ctl mcp mount` 这一条模型可达路径，且只挂内存不落盘**；`/mcp add`、`omp plugin install`、外部配置迁移均为用户入口；**`omp mcp add` 不存在**。
- 下游具备除“模型工具”外的全部基础设施（`McpService`/路由/商店/工作区发现/transport/信任门/builtin MCP 范式/每轮刷新）。
- 推荐方案：**新增 `builtin.mcp` 暴露 `mcp` 工具（方案 B）**，按“检索/校验→权限确认→写配置→握手→刷新→回滚”编排，首版审批档，后续灰度全自主档。
- **结论：W1 后搬运，归属 PR-08 后续增量（可独立 PR-16）**；不作为本轮 W0/W1 立即项，也不放弃。

---

*证据边界：本文仅做上游 `v19.4.0` 只读取证与下游只读调查，未运行 build/test/install，未修改业务代码、上游仓库或其他文档；下游工作区其他会话改动未被触碰。*
