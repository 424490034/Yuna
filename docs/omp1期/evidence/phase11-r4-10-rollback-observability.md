# 第十一期第四轮 R4-10：回滚演练 / 可观测 / 错误预算（只读）

> 只读调查，除本文件外未修改任何仓库文件；未运行 build / install / test。
> 输入：`66-第十一期OMP同步清单.md`、`67-第十一期并行搬运计划.md`、`phase11-deep-01-w0-runbook.md`、`phase11-deep-06-mcp-design.md`、`phase11-deep-08-catalog-infra-design.md`、`phase11-r3-09-cross-cutting-delivery-security.md`。
> 代码证据：`scripts/rollback-drill.mjs`、`scripts/lib/rollback-drill-core.mjs`、`src/main/utils/aiRuntime/observability/**`、`ide/stats/{metricsCountersCore,metricsAuditCore,costDashboardTypes,usageJournalCore}.ts`、`ide/chat/nativeCompaction/nativeCompactionArbitration.ts`、`ide/chat/commit/piNativesVcs.ts`、`mcp/{mcpTransportFailureCore,mcpOAuthFailureCore,mcpOAuthSessionCore}.ts`。
> 结论先行：W0 的 worker/natives/catalog/version-sentinel 必须作为一个**原子回滚单元**；P0/P1 按 PR 反向回滚并优先用开关降级；数据面只加可选字段、不做迁移；可观测复用现有 OTel trace + 进程内计数器，不新建遥测栈。

---

## 1. 背景

1. 第十一期结构为 W0（worker 19.4.0 + catalog）串行前置，W1 十路 P0/P1 并行，W2 Rust 四项（67 §3/§4）。W0 同时改版本源、已装产物、工具 schema 与运行时原生加载，回滚面与普通代码 PR 不同。
2. 现有 `scripts/rollback-drill.mjs` 已具备 snapshot / dry-run / verify-only / apply 四种模式与 6 步流程，覆盖 `resources/ide`（install）或 `build/ide/{dist,vendor}`（staging）、bun、poc 依赖；校验 engine-version、bun、worker ready+ping、relay `/ext`。
3. 现有可观测体系已具备：`AiTurnTrace`（turn 根 span + addEvent）、`observabilitySinks` 持久化、`tracePreference`（默认开发开、生产关）、`metricsCountersCore`（压缩评估/等待）、`metricsAuditCore`（`metrics:audit` 对账）、`perfWatchdog`（P95 阈值告警）。本轮应在此之上扩展，不引入新后端。
4. 压缩、MCP、OAuth 三个域已经存在可观测“半成品”：`nativeCompactionArbitration` 产出 `compaction-line` 事件与 `compaction-fallback` 记录，但未统一接入 trace；`mcpTransportFailureCore` 已分类连接阶段/失败类型但未计数；`mcpOAuth*` 已有 stage 语义但未形成阶段指标。
5. 本文件只产出方案：回滚粒度、drill 扩展、字段清单、错误预算、三张清单与风险，不落实现代码。

---

## 2. 回滚粒度

### 2.1 分层模型

| 层 | 对象 | 回滚单位 | 手段 | 数据影响 |
|---|---|---|---|---|
| L0 | W0 出厂产物 | engine + natives leaf + catalog + 版本哨兵，**不可拆** | `rollback-drill --apply` + git revert W0 | 无 schema 变更 |
| L1 | 单路 P0/P1 | 一个 PR / 一个合并提交 | `git revert`（按 67 §5 逆序） | 仅可选字段 |
| L2 | 新行为 | 功能开关 | 关开关，代码保留 | 无 |
| L3 | 数据面 | 不迁移、不升版 | 旧代码忽略未知字段 | 前向字段休眠 |
| L4 | 已发布安装包 | 上一版签名安装包 | 重装旧版（非本脚本） | userData 共享 |

> 关键区分：`rollback-drill` 面向**仓库构建树/打包机**（`resources/ide`、`build/ide`、bun、poc）；终端用户回滚是“装回上一版安装包”，两者不可混用。

### 2.2 W0 原子回滚单元（必须整体回退）

| 对象 | 文件/目录 | 说明 |
|---|---|---|
| 版本源 | `build/ide-tool-poc/package.json`、`bun.lock` | 引擎与 `pi-natives`/leaf 精确同版 |
| 已装产物 | `build/ide/{dist,vendor,node_modules,package.json,bun.lock}` | `build/ide/` 被 gitignore，只能快照/重建 |
| catalog | `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json` | 工具 schema 随引擎变（19.4 bash 去 `cwd`、加 `notify`） |
| 哨兵文案 | `src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts` `REPAIR_HINT` | 版本提示与实际对齐 |
| 验证默认 | `scripts/lib/worker-staging-core.ts` `DEFAULT_TARGET_VERSION` | 防旧版验证假通过 |
| 回退常量 | `scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs` | arm64 回退常量随 `$V` 或 fail-loud |

原子性理由：

- pi-natives loader 要求 JS 主包与平台 leaf **精确同版本**；只回退一边会 `Failed to load pi_natives native addon`（deep-01 风险 3）。
- catalog 若停留在 19.4 而引擎回退 19.2，代理向 19.2 worker 发送 `notify`/缺 `cwd` 的 schema，工具参数校验可能失败；反之 19.4 worker 配 19.2 catalog 会漏 `notify`。
- `workers-staging-core` 默认版本不回退，`verify:worker-staging` 会用新版本做“验证”造成假通过（deep-01 风险 10）。

### 2.3 P0/P1 按 PR 回滚（逆合并序）

合并序为 `W0 → 08-infra → 01-core → 05-ai → 06-catalog-core → 01-wiring → 04-provider → 07-agent-memory → 03-ext-mcp → 02-tools → 09-peripheral → 10-delivery → 11-rust`（67 §5）。回滚按**逆序**，并遵守下列依赖约束：

| 逆序 | 单元 | 回滚粒度与约束 |
|---|---|---|
| 11 | Rust 四项 | 每项独立开关（diff/token/grep/glob），先关开关再 revert；JS 回退路径保留 |
| 10 | 版本单一来源 | revert 后 W0 版本常量回到分散状态，仅影响构建期 |
| 09 | native/browser/SDK | W0 产物已由 L0 管；代码 revert 只影响新能力接线 |
| 02 | tools 渲染 | 新字段按可选渲染；即使 catalog 仍是 19.4，旧代码忽略 `notify` 也不崩 |
| 03 | MCP | 与 `ideChatService` 的三处接线需与 01-wiring/07 一起看 |
| 07 | memory/压缩 | 依赖 01-wiring 与 04 settings；必须先于 07 回滚上游依赖 |
| 04 | provider/OAuth | 自包含；settings 新键未被旧代码读取即休眠 |
| 01-wiring | 会话接线 | `ideChatService.ts` 为最高冲突热点，回滚需同步 03/07 接线 |
| 06-core | catalog 契约 | 可选字段；04 依赖其元数据，故先退 04 |
| 05 | ai | 与 01-core 共用 `llmErrorClassifyCore`，先退 05 |
| 01-core | agent 核心 | 与 05 同文件，最后退 |
| 08 | infra | 早合并、低耦合；JSONL additive，可独立 revert |

### 2.4 降级开关（优先于 revert）

以下行为必须有开关，默认值与灰度策略在 67 落地时确定；回滚时先关开关观察，再决定是否 revert：

- 压缩：690K 阈值封顶、原生压缩线路、`summaryMaxTokens`/`handoffTimeoutSeconds`。
- 会话：`takeIdle` 1s 空闲窗口、`retainedPrompts` 文本回退。
- MCP：legacy GET SSE 保活、415/422 回退、MRTR/elicitation、运行时 mount、媒体落盘。
- Rust：diff/token/grep/glob 四开关，缺失导出 fail-loud 或整项关闭。
- provider/catalog：thinking 阶梯、长上下文分级、serviceTier 成本覆盖。

### 2.5 数据兼容（新增可选字段不迁移）

| 数据面 | 现状 | 本轮原则 | 回滚后行为 |
|---|---|---|---|
| session | JSONL，`SESSION_FILE_VERSION=1` | **不升版**；`retainedPrompts`/`blocks`/`forkBaseline` 等全部可选 | 旧代码忽略未知字段；不主动重写旧文件 |
| stats | append-only JSONL + rollup | `aiuNano`/`costNoCacheInput`/`serviceTier`/`costUnpriced`/`agentType` 可选；`aiu` NULL≠0 | 旧聚合忽略新字段；不得用 `?? 0` 兜底 |
| catalog | JSON 无 schema 版本 | 可选字段扩展；thinking ladder/长上下文/serviceTier | 旧代码缺省回落 |
| 审批 | JSONL 新增 `toolApprovals` | 按 `(sessionFile,toolCallId)` 合并 | 旧代码忽略 |
| rollup | 下游自有 rollup | 若升 rollup 版本，必须可被旧代码识别为“需重算”而非误读 | 旧代码重算或忽略 |

禁止动作：不新增迁移脚本、不 bump `SESSION_FILE_VERSION`、不在旧文件上做原地 schema 改写。唯一例外：若未来确需强制语义变更，必须同时提供 old-reader fixture（旧版读取新文件）与 downgrade fixture（新版读取旧文件）。

### 2.6 双版本共存风险

1. **共享 userData 原生运行时目录（高）**：`piNativesVcs.ts` 的 `resolveRuntimeNativeBase()` 固定到 `userData/native-runtime/pi-natives-module`，`prepareRuntimeEntry()` 每次 `rmSync` 后重建；`preparePiNativesDir()` 固定 `PI_NATIVES_DIR`。新旧版本同时运行会互相删除/重建运行时副本，可能加载到对方版本的 native。**建议改为版本隔离目录**（如 `pi-natives-module/<engineVersion>-<platform>` 或内容 hash），并在启动时不再无条件清空其他版本目录。
2. **共享 session/stats（中）**：同 appId 的 userData 共用；前向字段可读但降级；旧版若重写 session 可能丢弃新字段。
3. **共享 settings（中）**：未知键被忽略；禁止新旧语义复用同一键。
4. **端口/单实例（中）**：relay、CDP、debug 端口同机冲突；双版本只允许一个活动实例。
5. **构建树（高）**：同一 worktree 的 `build/ide` 只能存在一个版本；并行验证必须用独立 worktree（AGENTS worktree 规则）。
6. **打包产物（低）**：安装包内 `resources/ide` 各自独立，不共享；风险主要在 userData。

---

## 3. rollback drill 步骤

### 3.1 现状与缺口

现有 6 步：stop-app → restore-ide → restore-bun → restore-poc → restart-verify → record-result；校验 engine-version / bun / worker handshake / relay `/ext`；默认 dry-run，`--apply` 才落盘；写白名单仅 `resources/ide`、`build/ide/{dist,vendor}`、bun、poc，**禁止写 `src/`、`docs/`、`.git/`**（符合本轮只读约束）。

缺口：

1. 快照未包含 catalog 与版本哨兵，无法证明 W0 原子性。
2. 未显式校验 native 加载与导出（worker ready 不等于 `pi_natives` 可加载）。
3. 无数据兼容校验（旧读取器读新字段 / 新读取器读旧文件）。
4. 无共享 userData 运行时目录的版本隔离检查。
5. 源码回滚只能走 git，脚本不应也不能写 `src/`。

### 3.2 扩展设计（向后兼容，不新增依赖）

- 参数新增：
  - `--component <all|w0|artifact>`（默认 `all`；`w0` 额外校验 catalog/哨兵；`artifact` 仅还原产物）
  - `--data-fixtures <dir>`（只读校验：session v1 + stats JSONL 含新字段）
  - `--expect-catalog <sha256|none>`（catalog 哈希核对，可选）
- 快照新增：将 `ide-tool-catalog.json` 与三个哨兵文件**只读复制**到 `<backup>/evidence/`（不改源文件），并在 manifest 记录 `engine/bun/catalogHash/sentinelVersions`。
- 新增校验点：
  - `catalog-consistency`：catalog 哈希、bash schema 是否含 `cwd`/`notify` 与期望引擎一致。
  - `sentinel-consistency`：`REPAIR_HINT`、`DEFAULT_TARGET_VERSION`、arm64 回退常量与 manifest 引擎一致。
  - `native-load`：临时目录内 `createRequire`/动态导入 `pi_natives`，校验 `vcsGitDiscover` 等导出存在且可调用。
  - `data-compat`：用 `normalizeUsageJournalRecord`/`parseUsageJournalLine` 与 session 读取器跑 fixtures，断言未知字段不抛错、`aiu=null` 与 `0` 不混淆。
  - `runtime-isolation`：检查 `userData/native-runtime` 是否存在跨版本共享目录；若存在，告警并给出建议路径。
- 报告 schema 升 `yuan.rollback-drill.report/2`：新增 `component`、`checkpoints[].category`、`artifacts.catalogHash`、`dataCompat`；旧字段保持不变。
- 安全边界不变：仍只允许白名单目标；新增快照复制目标在 `<backup>/evidence/`，不属于仓库写。

### 3.3 dry-run（默认，不落盘）

```powershell
# 预演 W0 回滚（从 19.4.0 备份还原到 19.4.0 之前的状态）
node scripts\rollback-drill.mjs --backup D:\rollback\pre-w0-1940 --component w0 --data-fixtures scripts\rollback-fixtures\data-compat

# 只校验当前产物与备份是否一致
node scripts\rollback-drill.mjs --verify-only --backup D:\rollback\pre-w0-1940 --expect-version 19.4.0
```

期望：打印 6 步动作与全部校验点；`dry-run 完成，未修改任何文件`。

### 3.4 实际回滚（apply）

前置：关闭本仓库 dev/Electron 实例（`stop-app` 会检测 `yuna` 进程，检测到则退出码 4，可用 `--assume-stopped` 由操作者确认）。

```powershell
# 1) 紧急产物回滚：仅还原 resources/ide 或 build/ide + bun + poc
node scripts\rollback-drill.mjs --apply --backup D:\rollback\pre-w0-1940 --component artifact --expect-version 19.2.1 --expect-bun 1.4.5

# 2) 源码 + 产物完整回滚（集成分支）
#    先按 67 §5 逆序 revert 依赖 PR，再 revert W0 合并提交
git revert --no-commit <PR-12> ... <W0-merge>
git commit -m "revert: 回滚第十一期 W0 与依赖轨道"
#    重新生成 staging（build/ide 被忽略，不能靠 git 还原）
node scripts\bundle-ide-tool.mjs
node scripts\natives-matrix.mjs --root build\ide\vendor --platform win32-x64 --check --json

# 3) 复验
node scripts\rollback-drill.mjs --verify-only --backup D:\rollback\pre-w0-1940 --expect-version 19.2.1 --relay-url ws://127.0.0.1:9225/ext
```

耗时预期：产物还原 < 2 分钟；源码 revert + 重建 < 20 分钟；超出 30 分钟未恢复则升级处置。

### 3.5 退出码与中止

沿用 `EXIT_CODES`：0 成功 / 1 未预期 / 2 参数 / 3 校验失败 / 4 前置阻塞。任一步 fail 即中止并写报告；平台不一致、备份不完整、应用运行中均返回 4。`--apply` 仍不删除用户数据，只替换白名单产物。

### 3.6 演练节奏

- W0 合并前：snapshot + dry-run + verify-only 全绿。
- W0 合并后：verify-only + 13 步冒烟 + 真实 apply 演练一次（独立 worktree）。
- 每个依赖 PR 合并后：至少 dry-run；发布前 24h 做一次完整 apply 演练并归档 report。
- 建议每月一次全链路演练，报告进 `docs/omp1期/evidence/`。

---

## 4. 可观测字段

### 4.1 设计原则

1. 复用：turn 根 span 用 `AiTurnTrace`；域内长操作建子 span；高频原生调用只计数不建 span。
2. 分级：计数器**始终开启**（无 IO、有界）；span/事件受 `isTracePreferenceEnabled()` 控制。
3. 命名：`<domain>.<field>`；值用小写枚举；禁止 prompt/代码/token/邮箱等载荷。
4. 基数：`serverId` 用哈希/短 id；`modelId` 可保留（已有维度上限）；禁止把 URL 查询串写入属性。
5. 去重：告警沿用 `perfWatchdog` 的冷却；计数器按小时滚动桶，保留 24h。

### 4.2 统一事件信封

```ts
interface ReliabilityEvent {
  schema: 'yuan.reliability.event/1';
  event: string;            // e.g. 'compaction.line', 'mcp.oauth.stage'
  at: number;
  severity: 'info' | 'warn' | 'error';
  traceId?: string;
  spanId?: string;
  sessionId?: string;
  turnId?: string;
  domain: 'compaction' | 'native' | 'mcp' | 'oauth' | 'rust';
  outcome: 'ok' | 'fallback' | 'fail' | 'cancel' | 'skip';
  durationMs?: number;
  reason?: string;          // 归一原因码，非自由文本
  attrs?: Record<string, string | number | boolean>;
}
```

落地：`aiLogger` 输出单行 JSON；同一事件同时 `AiTurnTraceHandle.addEvent(name, attrs)`；长操作（MCP 连接、OAuth 流程、压缩尝试）用 `trace.getTracer(TRACER_NAME).startSpan` 建子 span 并在结束时写 `SpanEntity` 到 sinks。

### 4.3 域字段清单

| 域 | 字段 | 取值/说明 | 接入点 |
|---|---|---|---|
| 压缩 | `compaction.method` | `native` / `local-summary` / `none` | `arbitrateCompactionLine` |
| 压缩 | `compaction.fallback` | bool；仅“能力支持但原生失败”为 true | `CompactionArbitrationDecision.fallback` |
| 压缩 | `compaction.reason` | `capability-unsupported` / `rate-limited` / `server-error` / `client-error` / `invalid-response` / `network-error` / `timeout` | `decision.reason` |
| 压缩 | `compaction.triggered` | bool | `metricsCountersCore.recordCompactionEvaluation` |
| 压缩 | `compaction.pre_tokens` / `post_tokens` | 仅 turn 事件 | `IdeUsageEvent` |
| 压缩 | `compaction.line` | `native` / `local-summary` | 仲裁 |
| native | `native.hit` | 成功加载并命中 | `loadPiNatives` |
| native | `native.fallback` | 回退到 JS/其他实现 | Rust 适配层 |
| native | `native.version` | 19.2.1/19.4.0 | manifest |
| native | `native.load_ms` | 加载耗时 | `importPiNatives` |
| native | `native.error_code` | `Unavailable` / `VcsError` / `Unknown` | `mapNativeError` |
| native | `native.export_missing` | 导出名 | `assertModule/assertRepoCapabilities` |
| MCP | `mcp.transport` | `stdio` / `http` / `sse` / `legacy-http` | `host/peers.ts` |
| MCP | `mcp.era` | `modern` / `legacy` | 探测结果 |
| MCP | `mcp.fallback` | `none` / `415` / `422` / `legacy` | `LEGACY_HTTP_STATUS` |
| MCP | `mcp.stage` | `connect` / `send` / `receive` | `classifyMcpTransportFailure` |
| MCP | `mcp.failure_kind` | `connect` / `reset` / `eof` / `timeout` / `aborted` / `http-status` / `unknown` | 同上 |
| MCP | `mcp.reconnect` | bool + attempt | `relayClientCore`/peers |
| MCP | `mcp.mrtr.rounds` | 0..8 | MRTR 闭环 |
| MCP | `mcp.elicit.action` | `accept` / `decline` / `cancel` | broker |
| OAuth | `oauth.stage` | `pkce-start` / `authorize` / `callback` / `token-exchange` / `refresh` / `attach` / `done` | `oauthFlow`/`mcpOAuthSessionCore` |
| OAuth | `oauth.flow` | `browser` / `device` | provider |
| OAuth | `oauth.outcome` | `success` / `denied` / `cancelled` / `timeout` / `invalid-state` / `token-error` | 刷新/回调 |
| OAuth | `oauth.status` | HTTP 状态码（有则） | `mcpOAuthFailureCore` |
| OAuth | `oauth.retry` | bool | 刷新分类 |
| OAuth | `oauth.identity_rotated` | bool | `didMcpAuthIdentityRotate` |
| OAuth | `oauth.duration_ms` | 阶段耗时 | 流程编排 |
| Rust | `rust.engine` | `diff` / `token` / `grep` / `glob` | 适配层 |
| Rust | `rust.hit` / `rust.fallback` | bool | 适配层 |
| Rust | `rust.duration_ms` | 调用耗时 | 适配层 |

### 4.4 stats / usage 记录扩展（可选字段）

`UsageJournalRecord` 与 `IdeUsageEvent` 增补（缺省不产生键）：

```ts
aiuNano?: number;              // NULL/缺省=未知，≠0
costNoCacheInput?: number;
serviceTier?: string;
costUnpriced?: boolean;
agentType?: string;
compactMethod?: 'native' | 'local-summary' | 'none';
compactFallback?: boolean;
compactFallbackReason?: string;
```

`compactLevel` 已存在（`none|budget|summary|fallback`），保留不动；新增字段用于区分“原生/本地方案”和“是否回退”。

### 4.5 进程内可靠性计数器

建议新增 `src/main/utils/aiRuntime/ide/stats/reliabilityCountersCore.ts`（纯内存、无 IO、可 reset），或扩展 `metricsCountersCore`：

| 字段 | 含义 |
|---|---|
| `nativeLoadAttempts` / `nativeLoadFailures` / `nativeFallbacks` | 加载尝试/失败/回退 |
| `mcpConnectAttempts` / `mcpConnected` / `mcpDisconnects` / `mcpReconnects` / `mcpReconnectFailures` | 连接与断连 |
| `compactionNativeAttempts` / `compactionNativeSuccess` / `compactionFallback` / `compactionHardFailures` | 压缩线路 |
| `oauthStarts` / `oauthSuccess` / `oauthCancelled` / `oauthTimeout` / `oauthDenied` / `oauthFailed` | OAuth 结局 |

通过 `metrics:audit` RPC 暴露快照；`metricsAuditCore` 增加对应对账项（可选）。计数器只累计，不存请求内容。

### 4.6 与现有 trace 体系对接

- turn 内：在 `AiTurnTraceHandle` 上 `addEvent('compaction.line', attrs)`、`addEvent('mcp.transport', attrs)`、`addEvent('oauth.stage', attrs)`，复用 `trace.topicId`/`trace.modelName` 关联。
- 长操作：MCP 连接、MRTR 表单、OAuth 全流程、压缩尝试单独建子 span（parent=turn 根或 `deriveRootSpanId`），结束时经 `observabilitySinks.writeSpanEntity` 落盘。
- 高频操作：diff/token/grep/glob 每次调用只加计数器与 `perfWatchdog.record('rpc'/'index', ...)`，不建 span。
- 开关：`isTracePreferenceEnabled()` 为 false 时只保留计数器与 `aiLogger` 结构化日志。
- 告警：新增可靠性阈值接入 `perfWatchdog.onAlert` 同款订阅机制，或独立 `reliabilityWatchdog`；不修改 `PERF_METRIC_NAMES` 语义。

---

## 5. 错误预算与告警阈值

> 以下为**建议初值**，需灰度期用真实分母校准；所有比率按 1h 滚动窗口计算，最小样本 20，连续 2 个窗口命中才升级。测试/内部构建不计入。

| 指标 | 公式 | warn | critical | 处置 |
|---|---|---|---|---|
| native 加载失败率 | `nativeLoadFailures / nativeLoadAttempts` | > 0（win32-x64 命中即告警） | ≥ 0.5% 或任意平台“模块缺失” | 阻断灰度；回滚 W0 |
| native 回退率 | `nativeFallbacks / nativeLoadAttempts` | > 1% | > 5% | 查版本偏斜/leaf 缺失 |
| MCP 断连率 | `mcpDisconnects / max(1, mcpConnected)` | > 3% | > 8% | 查传输回退/keepalive |
| MCP 假断连率 | 空闲 30s 内断连 / 连接数 | > 0.5% | > 2% | 回滚 SSE 保活改动 |
| 压缩回退率 | `compactionFallback / compactionNativeAttempts` | > 5% | > 15% | 查端点/模型名录；保留本地摘要 |
| 压缩硬失败率 | `compactionHardFailures / compactionNativeAttempts` | 任意 | 任意 | 立即止血（开关关闭原生压缩） |
| OAuth 异常率 | `(timeout+denied+failed) / oauthStarts` | > 2% | > 5% | 查回调/state/token 端点 |
| OAuth 取消率 | `oauthCancelled / oauthStarts` | > 60% 且 success < 20% | — | 视为流程可用性告警 |
| OAuth 刷新失败率 | `refreshFailed / refreshAttempts` | > 5% | > 10% | 查凭据/端点 |

预算策略：

- 每月每指标预算：native 硬失败 0、OAuth state 校验 0、压缩硬失败 0；其余按上表。
- 预算耗尽即冻结下一灰度阶段，不再扩大流量，直到连续 2 个 1h 窗口回到 warn 以下。
- 告警去重沿用 `perfWatchdog` 5 分钟冷却；同一指标同一维度冷却期只累计 suppressed。

---

## 6. 三张清单

### 6.1 上线前检查

| # | 检查项 | 证据/命令 | 门禁 |
|---|---|---|---|
| 1 | 版本门禁 | `npm view @oh-my-pi/pi-coding-agent@19.4.0 version` | 必须 E200 |
| 2 | W0 快照 | `rollback-drill --snapshot --apply --backup <pre-w0>` | manifest 含 engine/bun/catalogHash |
| 3 | 回滚预演 | `rollback-drill --backup <pre-w0> --component w0` | dry-run 全绿 |
| 4 | 矩阵 | `natives-matrix --check --json` | `ok=true`，六平台 leaf |
| 5 | staging 验证 | `verify:worker-staging -- --version 19.4.0 --no-fallback` | 全阶段 pass |
| 6 | catalog 比对 | bash 无 `cwd`、含 `notify`；工具名录差集登记 | 无缺项 |
| 7 | SBOM | worker/native 依赖并入 `build/legal/` | 含 `pi-coding-agent`/`pi-natives` |
| 8 | 数据兼容 | `--data-fixtures` 旧读新/新读旧 | 不抛错、`aiu` NULL≠0 |
| 9 | 遥测接线 | 压缩/native/MCP/OAuth 计数器与事件单测 | 全部通过 |
| 10 | 开关默认 | 新行为默认关或灰度白名单 | 可一键关闭 |
| 11 | 回归基线 | Jest 157 套件/1584 用例对比 | 不新增失败 |
| 12 | 实机冒烟 | 13 步 + 明暗双主题 | pass/预期 skip |

### 6.2 灰度观察

| 阶段 | 流量 | 观察窗口 | 必看指标 | 晋级条件 |
|---|---|---|---|---|
| C0 | 内部/白名单 | 24h | native 失败、MCP 断连、压缩硬失败、OAuth 异常 | 全 0 硬失败 |
| C1 | 1% | 24h | 上表 + 崩溃/重启 | 各项 ≤ warn |
| C2 | 5% | 48h | 分平台（win32-x64 优先） | 连续 2 窗口 ≤ warn |
| C3 | 25% | 72h | 成本/token 异常、压缩回退 | 无 critical |
| C4 | 100% | 持续 | 预算消耗 | 月预算未耗尽 |

观察方法：`metrics:audit` 快照 + trace 抽样（仅开 trace 的会话）+ 结构化日志聚合；每日对比基线；发现 critical 立即回退上一阶段并触发回滚判定。

### 6.3 回滚触发

| 触发条件 | 判定 | 动作 | 时限 |
|---|---|---|---|
| native 加载失败（win32-x64）任一次 | critical | 停灰度，L0 回滚 W0 产物 | 30 min |
| 压缩硬失败任一次或回退率 > 15% | critical | 先关原生压缩开关，再评估 | 15 min |
| MCP 断连率 > 8% 或假断连 > 2% | critical | 关 SSE 保活/回退 PR-03 | 30 min |
| OAuth 异常率 > 5% 或 state 校验失败 | critical | 回滚 PR-04，保留旧流程 | 30 min |
| 1h 内崩溃/重启 > 1% | critical | 回滚最近合并 PR | 30 min |
| 连续 2 窗口超月预算 | high | 冻结灰度，定位后决定 | 当日 |
| 数据兼容失败（旧读新抛错） | critical | 停止写入新字段，回滚相关 PR | 30 min |

回滚执行顺序：关开关 → 逆序 revert 依赖 PR → L0 产物回滚 → `verify-only` 复验 → 记录 report → 通知。超过 30 分钟未恢复升级为事故。

---

## 7. 风险

1. **共享 native 运行时目录跨版本互相覆盖（高）**：`piNativesVcs` 固定 `userData/native-runtime` 并每次清空重建；新旧版本/回滚演练可能加载错版本。必须做版本隔离目录或加锁，否则 L0 回滚也可能被旧进程干扰。
2. **W0 原子性被破坏（高）**：只还原 `build/ide` 而漏 catalog/哨兵，或只改 package.json 不重建 vendor，会触发版本哨兵或 schema 偏斜。drill 需把 catalogHash/sentinel 纳入报告。
3. **W1 依赖新 catalog（中）**：W0 回滚后，02/03 若强依赖 `notify`/新字段会降级失败；新字段必须按可选处理，否则需同步回滚 02/03。
4. **降级丢字段（中）**：旧版若重写 session/rollup，会丢弃新可选字段；坚持 append-only 与不重写，必要时加 `writerVersion` 检测（本身也是可选字段）。
5. **错误预算分母不统一（中）**：`mcpDisconnects/mcpConnected` 与“每分钟连接数”口径不同会误报；必须在计数器层固定分母并写测试。
6. **trace 开销与基数（中）**：高频 native 调用建 span 会放大 IO；只计数、按需采样。`serverId`/URL 必须脱敏，复用 `sanitizeDiagnosticText`。
7. **drill 覆盖不到源码（中）**：脚本按设计不写 `src/`；源码回滚必须 git revert + 重跑 bundle，报告里要区分“产物回滚”与“源码回滚”。
8. **安装包级回滚不可用脚本（中）**：终端用户回滚是重装旧安装包；`rollback-drill` 只服务构建树，文档与值班手册必须写清。
9. **relay 探针可选（低）**：未提供 `--relay-url` 时 `/ext` 校验 skipped，可能漏掉 relay 回归；发布前演练必须带探针。
10. **阈值初值未校准（低）**：本文数值为建议值，灰度期需按真实基线调整；调整必须记录在 evidence，避免“阈值漂移”。

---

## 8. 结论

- 回滚：W0 是不可拆的 engine+natives+catalog+哨兵原子单元；P0/P1 按 PR 逆序回滚，优先开关；数据只加可选字段、不迁移、不升 session 版本。
- drill：复用并小幅扩展 `scripts/rollback-drill.mjs`（component / data-fixtures / catalogHash / native-load / 报告 v2），源码回滚交给 git，脚本不越界写 `src/`。
- 可观测：turn span + addEvent + 长操作子 span + 进程内计数器；覆盖压缩、native、MCP、OAuth、Rust 五域；统计字段可选扩展，`aiu` 保持 NULL≠0。
- 错误预算：native 硬失败/压缩硬失败/OAuth state 失败为 0 预算；MCP 断连 >8%、压缩回退 >15%、OAuth 异常 >5% 触发回滚判定。
