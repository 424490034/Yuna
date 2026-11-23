# 第九期第二轮六路探索报告

> 日期：2026-11-23
> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5`；上一基线 `517aaf00c4`。
> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 范围：MCP 深度实现、OMP extension runtime 决策、prompt/context/compaction、subagent/async/wait、工具面、worker/native 迁移。
> 状态：**只读探索，不改代码、不提交**。

---

## 1. MCP 深度实现

### 1.1 关键事实

- host 代码存在且 daemon module 已注册，但主会话仍走 `McpClientRuntime`；`host/daemon.ts` 的 `detectMcpDaemon()` 实际恒返回空，`resolveMcpHostAccess()` 永远 local-fallback。
- 主会话有两个 MCP 出口：`McpToolAdapter` 注册 ToolRegistry，`ideChatService` 内联注入工具集；切 host 必须同时改。
- host 写 era 使用带凭据的 `mcpIdentity`，token 刷新会丢 era 缓存；应先补 `mcpPublicIdentity`。
- host 没有 OAuth/header-policy：`mcpSpecFromConfig` 只支持静态 headers，切 host 会让现有远程 OAuth server 失效。
- `mcpSourceDiscovery.ts` 生产无调用方；真实链路是 `workspaceDiscovery.ts` 导入 SQLite store。
- 插件 MCP 未按插件根解析相对 command/cwd，`bridge.ts` 默认 `process.cwd()`。

### 1.2 P9-01 接线方案

建议新增门面 `mcp/dataPlane/`：

- `mcpDataPlane.ts`：`legacy|host|auto` 决议与单 server 回退。
- `hostDataPlane.ts`：`McpLink` + 状态/工具/资源/提示快照。
- `legacyDataPlane.ts`：包装现有 `McpClientRuntime`。

`auto` 规则：

- host：stdio/sse/streamableHttp、已信任、非 builtin、无 auth/oauth。
- legacy：inMemory、builtin、未信任 stdio、远程 OAuth、host resolve/attach 失败。

必须改的调用面：

- `mcp/McpToolAdapter.ts`
- `core/tools/mcp/resolveAssistantMcpTools.ts`
- `ide/chat/ideChatService.ts` MCP 内联注入与审批/资源提示
- `ide/chat/ideMcpProviderCore.ts`
- `mcp/McpService.ts`
- `mcp/acpMcpStartup.ts`
- `mcp-bridge/createSdkMcpServerInstance.ts`、`runtimes/externalMcpBridge.ts`
- `gateway/routes/mcp.ts`、`ide/plugins/PluginManagerService.ts`

### 1.3 P9-02 回灌要点

- `host/peers.ts`：`isModernError` → `eraOfDiscoverError`，按 `-32022` 的 `data.supported` 判 legacy。
- `host/endpoint.ts`：modern 收到 `UnsupportedProtocolVersion` 时按 public identity + era 清缓存。
- `host/link.ts`：请求失败后重探 era，切 legacy attachment，不重放失败请求。
- `host/store.ts`：schema v2、`BEGIN IMMEDIATE`、v1→v2 清 eras 保 results、`clearEra(key, era)`。
- `local.ts`/`daemonModule.ts`：era key 改 `mcpPublicIdentity(spec)`，结果缓存仍用 `mcpIdentity`。

### 1.4 P9-03 配置发现

需补：

- 根 `mcp.json`
- `.claude/.mcp.json`、`.claude/mcp.json`
- `opencode.json[c]` 的 `mcp.servers`、`command: string[]`、`{env:VAR}`、`{file:path}`
- `.codex/config.toml` 的 `[mcp_servers.*]`
- 用户级 `~/.yuna/mcp.json`（路径待 Sir 定）
- 插件根 `.mcp.json`、`${CLAUDE_PLUGIN_ROOT}`、相对 command/cwd

装配层先二选一：

- A（推荐最小）：继续导入 store，但导入前过名单/禁用/未信任门。
- B（P1）：provider 只读快照，不落库。

### 1.5 必须真实验证

- OAuth issuer/DCR/PKCE/callback/refresh rotation。
- daemon 进程无 Electron `safeStorage`/`shell`，OAuth token 必须由主进程预注入或该 server 回 legacy。
- Windows stdio 的 `npx`/`node`/`pnpm` 解析、Electron `process.execPath`、cwd、相对 command。
- 真实 Streamable HTTP + SSE、32022 + supported 状态码组合。
- 主进程 + daemon 双进程同时写 store 的迁移/WAL 并发。

---

## 2. OMP Extension Runtime 决策

### 2.1 结论

**第九期不引入 OMP JS 扩展宿主。** 本仓已有：

- VS Code 扩展宿主：`ide/extensions/extHostNodeProcess.ts`、`renderer/.../extHostRuntime.ts`
- Yuna 声明式插件运行时：`ide/plugins/pluginRuntimeService.ts`、`pluginSignatureCore.ts`

OMP extension API 与 TUI 渲染/键位/主题强耦合，引入会成为第三套运行时；本区间上游 `extensibility` 只有 todo backend 与 `servesToolCommandLine`，无新的通用 JS API 能力。

### 2.2 可做/不做

- P1：用现有命令钩子扩展 session/tool_result 观测面。
- P1：插件工具审批与 loading 对齐（`pluginToolRuntime.ts` 直接执行，审批面未统一）。
- P2：声明式 provider 清单贡献，映射 `registerProvider`，不做 JS 入口。
- P2：OMP `package.json` 的 `omp`/`pi` 清单只读探测与迁移提示。
- 不做：OMP JS 宿主、事件总线全量、renderer/composer/keybinding/theme、deferred startup、legacy-pi shim。
- 不做：todo backend、`/tan`、`/wt`、bundled custom-commands。

---

## 3. Prompt / Context / Compaction

### 3.1 判定

- `append-only-context`、`message-cache`、`pruning`、`tokenizer`、`skill-descriptions`、`eval-namespaces` 在本区间无 diff；本仓大多已有等价实现。
- 真正缺口：
  - P1 `countContextOverrun` 主动预判缺失，仍会先发超窗请求再 400 恢复。
  - P1 技能描述压缩缺失：`installedSkillsBridge` 200 字符硬截断。
  - P1 MCP 工具描述无压缩，全量 description 进入稳定前缀。
  - P2 output-budget usageAnchor 传入但未真正生效。
  - P2 `invalidateMessageCache` 生产零调用，原地裁剪后会回放旧值。
  - P2 append-only 消息对象无身份复用，CPU 浪费。
  - P2 inline snapcompact 帧替换缺失，中等工具结果可能选图像反而更贵。

### 3.2 基线

已有基线证据：

- `omp-baseline-after-x4-longsession.json`：longtask 总命中 84.43%，后续轮 98.82/98.97%，每轮 input 约 22.1k–22.8k。
- `omp-baseline-after-x4-compaction.json`：compaction 场景总命中 73.58%，压缩轮 90.28%→63.02%。

### 3.3 验收

- 40 技能 + 20 MCP 工具场景，前缀 token 下降 ≥10%，技能路由命中率不降。
- longtask 后续轮命中率维持 ≥98%；compaction 轮不低于 63%。
- 长会话不再出现 provider “exceeds context window” 400。

---

## 4. Subagent / Async / Wait

本区间上游 `task/` 零 diff；真正缺口是更早引入、本仓未对齐的运行语义。

| 项 | 现状 | 结论 |
|---|---|---|
| wait/wait_agent 互斥 | 当前归 shared 并发集，同批 run_command/TaskCreate 与 wait 并行；并发 wait 可能重复投递 | P1 |
| wait 窗口 | 本仓 `[5s,10s,30s,60s,300s]`，顶层 300s 等于 Anthropic 缓存 TTL，返回时缓存刚过期 | P1 |
| owner 级 settle 屏障 | `asyncJobManagerCore` 无 `waitForOwnerJobs`/`cancelAndReap`/`drainDeliveries`/有界 dispose | P1 |
| stalled waiter | 只从 `unansweredSends` 造边，父消息/via 链分支不可达 | P2 |
| 并发默认值 | 上游 task 默认 32；本仓 spawn 默认 4（有效 3），provider 默认 4 | P2，需 Sir 决策 |
| worker 放置 | 上游阈值 9、每翻倍 +1、预热；本仓池上限 4，acquire 10s 超时后回退 | P2 |
| workpool | 聚合 job 未注册，`op:'wait'` 忽略 interaction.signal，回合中止可能悬挂 | P2 |
| completion probe | 上游有 stage/watch/usage；本仓仅 pct | P2 |

---

## 5. 工具面

| 项 | 判定 | 优先级 |
|---|---|---|
| magic draft tool loop | 本仓仍是一次 JSON 行操作编译，上游改为 12 轮 read/search/replace draft loop | P1，建议升 P0 若 magic 为主线 |
| magic 多语言语法诊断 | 本仓只覆盖 JSON/TS/JS；上游 tree-sitter 支持更多语言与操作级定位 | P1 |
| magic 提交走 edit + LSP writethrough | 本仓直接 atomicWrite，跳过 format-on-write 与 formatted 校验 | P1 |
| ask split-radio | 本仓仅 named-controls 校验，可能一次提交两个答案 | P1 |
| 纯工具命令复合行 | 本仓遇 `; && || |` 直接交回 shell | P2 存量 |
| eval 默认 deadline 文案 | 本仓 catalog 只写 clamp，未标 default；执行侧需确认 worker 30s vs 本地 5s | P2 |
| read `:raw` 显示模式 | 本仓无行号模式，hashline 文案等价 | P2/范围外 |
| edit/read AST/glob/grep/find/checkpoint/approval | 区间无 diff，本仓等价 | 不同步 |
| OMP builtins column/Windows stdin | 本仓 bash 走系统 shell，不消费 OMP builtins | 范围外 |

---

## 6. Worker / Native / 打包迁移

### 6.1 事实

- npm `19.1.0` 发布包仍有 3 处 import 指向未发布的 `browser-relay/extension/messages`；`bundle-ide-tool` 会在 relay server 解析时失败。
- tag `v19.1.0 = c61a4881a5` 早于修复 `295ea02a15`；`v19.1.0..6f3c` 有 685 提交，npm 19.1.0 不含 6f3c 修复。
- 当前生产 18.20.2 可作为回滚基线。

### 6.2 三条路径

| 路径 | 做法 | 成本 | 风险 |
|---|---|---|---|
| A 等 npm 19.1.1+ | 重发后 1-2 天切换 | 集成 1 人日、验证 1-2 人日 | 等待不可控；重发点可能仍早于 6f3c |
| B 源码构建 6f3c | Bun 1.4.5+、构建 native、逐包 pack、统一 19.1.1 | 4-6 人日 + Linux/macOS 构建机 | 上游无“仅 worker”入口；Windows 本地无 baseline leaf；同版本 native 缓存静默复用 |
| C 继续 18.20.2 | 只同步 TS 能力，P9-14 挂账 | 0 | 浏览器/电脑原生 P0 全部挂账 |

**建议**：短期 C 先行，P9-14 选 B 排期，A 作为触发式替代。

### 6.3 迁移必改

- `build/ide-tool-poc/package.json`、`build/ide/package.json`、bun.lock、`scripts/bundle-ide-tool.mjs`
- `resources/binaries/<platform>/bun.exe` 从 1.4.2 升到 ≥1.4.5
- `browserRelayServer.ts` 删除 `extensionDir`，改隔离 `installRegistryFile`；不要设 `chatOnly:true`，否则 `/ext` 禁用
- `ideToolVendor.d.ts`、`generate-browser-relay-extension.mjs`、`package-resources-manifest.cjs`
- `ideToolWorker.ts`：19.x 已删除 `launch/broker`，旧回退需版本条件化
- `clientTypes.ts`：如需规避同版本 native 缓存，增 `PI_NATIVES_DIR`
- `browserRelayUpgrade.ts`：纯数字版本限制；自造后缀会退化为“相等”

### 6.4 验证门禁

- worker ready 版本 == `engine-version.json`，ping 往返。
- 真实浏览器 relay `/ext` 连接、动态端口、隔离 registry、扩展升级/回滚。
- 真实 native 正例/负例：core 与 leaf 版本错配必须明确失败。
- 真实电脑控制：Windows 无激活点击/UIA 超时；macOS/Linux 对应机器。
- `verify:worker-staging` 目前不支持本地 tarball，源码构建路径需先扩展。
- `package:win` 后检查 engine-version、vendor leaf、扩展资源、native host。

---

## 7. 第二轮新增/修订

- 新增 P1：Wait/Async 生命周期（互斥、缓存窗口、owner settle）。
- 新增 P1：`ask` split-radio、MCP 描述压缩、MCP host 主会话接线细节。
- 修订 P9-01/02/03：补 public identity、OAuth 边界、插件 cwd、配置源、store v2。
- 修订 P9-06：技能与 MCP 描述压缩合并。
- 修订 P9-09：magic draft tool loop、多语言诊断、writethrough。
- 修订 P9-14：短期 C + 排期 B，A 触发式；Bun 1.4.5、relay registry 迁移。
- 决策：不引入 OMP JS 扩展宿主；todo/tan/wt/registerProvider JS 入口不做。
