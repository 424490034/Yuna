# Phase 11 · 轨道 08：utils / stats / wire / metaharness / collab-web 只读分析

> 分析代理：第十一期 OMP 同步（round 11）轨道 08
> 上游：`D:\code\oh-my-pi` HEAD `2c974c4c29`（19.4.1）· 基线 `0ba99d7b35`（19.2.1）
> 下游：`D:\code\me\yuan-platform`（React/TS + Electron，nodeServer 后端）
> 范围：`packages/{utils,stats,wire,metaharness,collab-web}` 源码 / 测试 / CHANGELOG
> 结论性质：只读分析，未运行 pnpm / build / test，未修改任何源码

---

## 1. 范围与方法

- **上游抓取**：`git diff --stat 0ba99d7b35 HEAD -- packages/{utils,stats,wire,metaharness,collab-web}` 得 274 文件 / +16085 −21798（含大量测试重写）；随后逐包精读 CHANGELOG、`src/` 新增文件与关键 diff（wire 全量、stats db/aggregator/live/parser/rollup/index、utils sqlite/fetch-retry/lru/file-lock/chalk/module-timer/timing-buffer、collab-web socket/theme、metaharness store/benchmarks）。
- **下游现状**：以 grep 工具扫描 `src/main/utils/`（含 `aiRuntime/ide/stats`、`aiRuntime/ide/collab`、`aiRuntime/observability`、`sqlite3`、`nodeServer`）、`src/renderer/`，判定"已有 / 部分 / 缺失 / 不适用"。
- **重要前提**：下游并不 `import @oh-my-pi/*`（`package.json` 无相关依赖），同步语义是**移植设计/实现**而非升级依赖；因此上游"破坏性 API 变更"只在需要照搬该模块时生效。
- **基线说明**：本次 delta 跨 19.2.1→19.4.1 多轮，已区分"新增能力"与"历史已同步内容"，仅登记本轮仍高价值或有缺口者。

## 2. 改动概览

### 2.1 utils（通用工具）
- **SQLite 可复用原语（19.4.0 新增）**：`initializeSqliteSchema(db, apply)` —— 先 `PRAGMA query_only=ON` + `BEGIN` 只读事务跑幂等 `apply`，仅当需要写（抛 `SQLITE_READONLY`）才升级为 `BEGIN IMMEDIATE`，实现"已是最新 schema 时零写入、不抢写锁"；`initializeSqliteConnection(dbPath, conn, initialize)` —— 有界 BUSY 重试、文件被替换返回 `undefined`、绝不隔离活动库；`registerSqliteQuarantineRelease` 在隔离损坏库前释放缓存连接。修复 #17968 / #21254（临时 SQLite 锁导致 schema 空壳）。
- **salvage 强化**：`SALVAGE_MAX_IMAGE_BYTES`(128MiB) 上限、`readSalvageRowidStarts` 用 B 树分隔符给子树定界、坏区上限 1000。
- **fetch-retry 改进（19.4.1）**：`Retry-After` 支持 RFC 9110 三种 HTTP-date（IMF-fixdate / RFC 850 / 无时区 asctime 视为 GMT）、标签化 body 值（`"retry-after": "..."`）、ISO-8601、`rests until <ISO>`、负值/已过期钳制；移除 `quotaResetTimeStamp` 专项（并入通用 ISO 解析）。
- **LRU 快路径**：命中最新项时跳过 Map delete/reinsert（`#newest` 指针），TTL 判定内联。
- **file-lock**：导出新增 `acquireFileLockSync`（原内部 `acquireLockSync` 转正，breaking）。
- **prompt 模板引擎重写（19.4.0，breaking）**：Handlebars → 严格 Jinja2 子集（`{% if %}`/`{% for %}`/`{{ v|filter }}`），移除 `registerHelper`/partials/`{{{ }}}`；新增 `prompt.fragment`/`doc`/`block`/`slot`/`filter`/`sep`/`??`；`undefined` 严格抛错。
- **chalk（19.3.0，breaking）**：颜色探测改为首次使用时惰性；移除 `supportsColor`/`supportsColorStderr`，改 `detectColorLevel(env, isTTY?)`。
- **启动计时重写**：`module-timer`/`timing-buffer` 区分 read/body 区间、重叠/未完成阶段、`PI_TIMING` 多值模式、`STOP_MODULE_LOAD_TIMING` 符号。
- **新增零依赖文件**：`aes-gcm.ts`（WebCrypto `[12B IV][ct+tag]` 封装，浏览器安全）、`seeded-random.ts`（mulberry32，落地统计 bootstrap/分片复现）、`graphemes.ts`、`dotenv-pin.ts`、`unset-env.ts`、`view-split.ts`、`jit-dump.ts`。

### 2.2 stats（统计与成本数据面）
- **schema/初始化**：`initDb` 在 `await mkdir` 后**二次判空**防并发重复打开泄漏句柄；新增 `messages.aiu_nano`、`tool_approvals` 表（`(session_file, tool_call_id)` 主键 + 3 索引）；`ROLLUP_VERSION 3→4`、`TRIGGER_VERSION` 同步。
- **工具审批生命周期（19.3.0）**：解析 `tool_approval_requested`/`tool_approval_resolved` 自定义日志条目，`requestedAt`/`approved`/`resolvedAt` 分段可能落在不同增量 sync，按 `(sessionFile, toolCallId)` 合并；`TOOL_APPROVALS_BACKFILL_KEY` 回填。
- **Copilot AI credits（19.3.0）**：`nano-AIU` 入 `messages.aiu_nano`（NULL=未知，非 0），贯穿 rollup/`AggregatedStats.totalAiuNano`/`ProviderAggregate`/`--summary`；无上报区间显示 `-`。
- **reset-fork 成本归属（fork dedup 修正）**：`SessionHeader.parentSession`/`inheritedThroughEntryId`；`readResetFork`/`inheritedPrefixEnd`（含 legacy `tan-fork-boundary`）；`replayInheritedPrefixes()` 把 `x`克隆拷贝前缀的行还给父会话；`replayPending` 标记避免 fast-path 漏读。
- **live 稳健性**：`WATCH_MAX_WAIT_MS`(5s) 防持续写入下 debounce 永不 settle；full-sync 改为"结束后再排下一次"；跳过不可读 session 文件（按错误 `code` 识别）而非整批失败；错误对象透传 `code`。
- **新增分析模块**：`chunked-insert`（多行 INSERT 分块 + fork 首写者胜守卫）、`side-channels`（`purpose`→类别映射）、`usage-windows`（订阅窗口利用率）、`user-metrics`/`frustration`、`spotlight-*`（Stencil Spotlight 遥测聚合/ingest/measures/bootstrap）、`trace.ts`、`gain-aggregator`、`port-conflict`。
- 新增测试：`tool-approvals`、`ai-credits`、`dashboard-schema-migration`、`live-full-sync-schedule`、`live-watcher`、`helpers/open-lock`、`helpers/ustats2`。

### 2.3 wire（协作协议）
- 新增 `relay-retry.ts`：**共享重连退避**（1s 起、30s 封顶、±25% 抖动、`pending`/`clear`），host relay 与 web guest 同节奏。
- 新增 `spotlight.ts`：`DEFAULT_SPOTLIGHT_URL = https://cloud.stencil.so/v1/spotlight`（Stencil 排名服务）。
- `index.ts` 导出面新增上述模块。
- **协议演进**：19.4.1 增 `omp.assistant.interrupted` 标志（Esc 中断不显示标签）、`omp.tape.span.tool` 原始工具名；19.4.0 增 Tape 时间线（`omp.tape`/`lane`/`span`）、TSP `actions.swipe`/`TspPickerMark.blob`/picker `flow:"up"`/`completion`/`open`/`reveal`/`hub`；19.3.0 TSP `meter:hwave`、picker `bar` 搜索 + `scope` action + caret `query` range。`COLLAB_PROTO=3`（hello 阶段拒绝旧版，避免 `ui-request` 静默丢失）。

### 2.4 metaharness / collab-web
- metaharness：`BenchmarkAggregate` 抽出、`store` 持久化聚合、`--no-gateway` 下 Copilot 认证用 `COPILOT_GITHUB_TOKEN`（#20624）、大量 benchmark 测试重构。属 omp 内部基准框架。
- collab-web：GitLab 工具卡、sibling worktree 编辑标记（#20823）、`RelayRetry` 替换内联退避、主题 store 抽到 `omp-stats/client/theme-store` 复用、tool-render `forge`/`gitlab` 新增。

## 3. 分级表

| 级别 | 改动 | 上游位置 | 下游现状 | 价值 |
|---|---|---|---|---|
| **P0** | `initializeSqliteSchema`/`initializeSqliteConnection`/`registerSqliteQuarantineRelease` | `utils/src/sqlite.ts` | 部分（knex `IF NOT EXISTS`，无 query_only 快路径/迁移串行化/BUSY 有界重试语义） | 修临时锁致 schema 空壳；迁移并发安全 |
| **P0** | stats `initDb` `await mkdir` 后二次判空防句柄泄漏 | `stats/src/db.ts:201+` | 部分/缺失 | 并发初始化稳健性 |
| **P1** | 工具审批生命周期表 + 解析 + 跨 sync 合并 | `stats/src/{db,parser,types}.ts` | 缺失 | 审批/拒绝审计数据面 |
| **P1** | AI credits `aiu_nano`（NULL≠0）贯穿 rollup/summary/provider | `stats/src/{db,rollup,index,shared-types}.ts` | 缺失 | 成本/额度口径完整 |
| **P1** | reset-fork 继承前缀成本归属 + `replayInheritedPrefixes` | `stats/src/{parser,db,aggregator}.ts` | 缺失（`costAttributionCore` 无 `parentSession` 概念） | 修正 `/tan` 克隆错归属 |
| **P1** | stats live `WATCH_MAX_WAIT_MS` + full-sync 结束重排 + 跳过不可读文件 | `stats/src/{live,aggregator}.ts` | 部分（有 polling）+ 缺失 | 连续写入/权限异常下不死锁不整批失败 |
| **P1** | `RelayRetry` 共享重连退避原语 | `wire/src/relay-retry.ts` | 缺失（下游 `relayClientCore` 无退避；有 `ai/infra/backoff.ts` 但未复用） | relay 断线风暴抑制 |
| **P1** | `fetch-retry` Retry-After HTTP-date/ISO/asctime 解析 | `utils/src/fetch-retry.ts` | 部分（下游独立重试层） | provider 429 退避精度 |
| **P2** | `initializeSqliteConnection` 语义（返回 undefined 表示文件被替换） | `utils/src/sqlite.ts` | 缺失 | 连接生命周期契约 |
| **P2** | `seeded-random`（mulberry32）抽公共 | `utils/src/seeded-random.ts` | 缺失（下游可用） | 统计 bootstrap/采样可复现 |
| **P2** | `chunked-insert`（分块 + 首写者胜） | `stats/src/chunked-insert.ts` | 缺失 | 大批量 ingest 性能 |
| **P2** | `side-channels` purpose→类别 | `stats/src/side-channels.ts` | 缺失 | 侧信道成本归因 |
| **P2** | `usage-windows` 订阅窗口利用率 | `stats/src/usage-windows.ts` | 缺失 | 额度仪表盘 |
| **P2** | `aes-gcm`（WebCrypto 封装） | `utils/src/aes-gcm.ts` | 部分（`cryptoCore` 用 node `createCipheriv`，布局/编码不同） | 跨端一致封装 |
| **P2** | `prompt` Jinja2 子集引擎 | `utils/src/prompt.ts` | 不适用/部分（下游模板体系不同） | 若统一模板再评估 |
| **P2** | chalk 惰性探测 + 新签名 | `utils/src/chalk.ts` | 不适用（下游 UI 用 styled-components） | — |
| **P2** | module-timer 启动计时重写 | `utils/src/{module-timer,timing-buffer}.ts` | 部分（下游 `utils/startup` 有诊断） | 启动耗时细分 |
| **P2** | LRU `#newest` 快路径 | `utils/src/lru.ts` | 不适用（下游用 `lru-cache` 包） | — |

## 4. 破坏性与协议变更

- **utils API 破坏**：
  - `file-lock`：`acquireLockSync` 改名 `acquireFileLockSync` 并导出。
  - `chalk`：删除 `supportsColor`/`supportsColorStderr`/`ColorSupport`；`detectColorLevel` 签名改为 `(env≈process.env, isTTY?)`，探测惰性化。
  - `prompt`：移除 `registerHelper`/partials/三花括号；`undefined` 渲染默认抛错；插值不再重排版。任何照搬该引擎的调用点需同步改写。
  - `module-timer`：事件结构由 `{start,durationMs,bodyMs,imports}` 改为 `{readStart,readEnd,bodyStart,bodyEnd}`；预载契约变更。
- **stats schema 破坏**：`ROLLUP_VERSION`/`TRIGGER_VERSION` 升版 → 自动 drop 重建 rollup；`messages`/rollup 新增 `aiu_nano`（可空）；新增 `tool_approvals`；新增 backfill sentinel（`tool_approvals_v1`、`inherited_prefix_replay_v1`）。
- **wire 协议**：`COLLAB_PROTO=3`，hello 阶段硬拒旧协议（增量 `snapshot-chunk` 早于 v2、`ui-request` 早于 v3）。新增可选字段 `interrupted`、`tape.span.tool` 为向后兼容追加；TSP 需求（swipe/tape/picker bar）为 TUI 侧视觉协议。
- **metaharness**：`BenchmarkSnapshot` 拆分出 `BenchmarkAggregate`，`RunRow extends BenchmarkAggregate`；仅内部。

## 5. 下游映射与冲突

| 上游模块 | 下游落点 | 判定 |
|---|---|---|
| `utils/src/sqlite.ts` 原语 | `src/main/utils/sqlite3/`（knex）、`aiRuntime/ide/stats/statsStoreLock.ts` | **部分**：下游有 `IF NOT EXISTS` + 独立文件锁（`statsStoreLock` 有 stale 回收），但缺 query_only 零写快路径、`BEGIN IMMEDIATE` 迁移串行化、BUSY 有界重试返回语义；下游用 `node:sqlite/better-sqlite3`/knex，需适配 API |
| stats db/parser/rollup | `src/main/utils/aiRuntime/ide/stats/`（costDashboard*、usageJournal*、usageRollup*、costAttribution*、metricsAudit*、sideChannelsCore） | **部分**：自研数据面，功能相近但表结构与字段不同；approval/aiCredits/reset-fork 均**缺失** |
| stats `live.ts` | `usageStatsPush.ts`、`liveVersionThrottle.ts`、`statsRangeClient.ts` | **部分**：有 live 推送/版本节流，无 max-wait 封顶与"结束后重排 full-sync" |
| wire `relay-retry` | `aiRuntime/ide/collab/relayClientCore.ts`、`ai/infra/backoff.ts` | **部分**：通用 backoff 已有但 collab relay 未接入；缺共享 `pending/clear` 语义 |
| wire collab 协议（v3/TSP/tape） | `aiRuntime/ide/collab/protocolCore.ts`、`renderer/.../types/collabTypes.ts` | **不适用**：下游自研 v/seq 帧协议与 omp 帧 schema 不同；仅可借鉴"hello 拒绝旧版"的协议演进纪律 |
| wire `spotlight.ts` 常量 | 下游 `phase7 spotlight` 是本地搜索，非 Stencil 排名 | **不适用**（同名不同物） |
| `fetch-retry` | `ai/infra/{retry,retry-enhanced}.ts` | **部分**：可补 HTTP-date/asctime/标签化 body 值 |
| metaharness 全量 | — | **不适用**：omp 内部 benchmark 框架 |
| collab-web 全量 | `renderer/packages/ide/.../features/yuna`（自研协作 UI） | **不适用**：下游 UI/主题独立（`--void-*` 令牌），仅 `RelayRetry`/theme-store 抽象可借鉴 |
| utils `prompt`/`chalk`/`lru` | 下游自研模板/样式/lru-cache 包 | **不适用**（除非重写统一） |

**冲突提示**：下游 `sqlite3` 基于 knex，直接照搬 Bun `bun:sqlite` API（`db.query().get()`、`db.serialize()`）需改写；下游 stats 存储是日志/rollup 自研管线，新增 `tool_approvals`/`aiu_nano` 需同步其 ingest、rollup、前端查询三层，不能只改一处。

## 6. 建议任务卡

**TC-08-1（P0）复用 SQLite 幂等 schema 初始化 + 有界 BUSY 重试原语**
- 目标：在 `src/main/utils/sqlite3/` 实现等价 `initializeSchema(db, apply)`（query_only 只读快路径 → 仅需写时 `BEGIN IMMEDIATE`）与 `initializeConnection`（BUSY 指数退避 + 文件替换检测），供 stats/usageJournal 迁移复用。
- 验收：schema 已最新时零写入；另一连接持写锁时自动重试而非报错；并发 init 不泄漏句柄。
- 参考：`utils/src/sqlite.ts`、`stats/test/dashboard-schema-migration.test.ts`。

**TC-08-2（P0）stats `initDb` 并发初始化防护**
- 目标：`await mkdir` 后二次判空；初始化失败关闭句柄。
- 验收：并发调用只打开一个连接；模拟 mkdir 延迟后无重复 handle。

**TC-08-3（P1）stats 工具审批 + AI credits 数据面**
- 目标：新增审批请求/结果表与解析合并（跨增量 sync，`(sessionFile, toolCallId)` 合并）；`aiu_nano` NULL≠0 贯穿 rollup/汇总/输出。
- 验收：参照 `tool-approvals.test.ts`、`ai-credits.test.ts`；无上报区间显示 `-`。

**TC-08-4（P1）stats live 稳健性补强**
- 目标：加 `WATCH_MAX_WAIT_MS` 上限；full-sync 结束后才排下一次；不可读 session 跳过并记 warn（保留 replayPending）；错误 `code` 透传。
- 验收：参照 `live-full-sync-schedule.test.ts`、`live-watcher.test.ts`。

**TC-08-5（P1）collab relay 共享重连退避**
- 目标：抽出 `RelayRetry`（1s→30s 封顶、±25% 抖动、`pending/clear`），host relay 与 guest/web 共用；下游 `relayClientCore` 接入，intentional close 不重连。
- 验收：断线按退避重连、主动关闭立即取消、连续失败不叠加多条定时器。

**TC-08-6（P1，可选）fetch-retry Retry-After 健壮解析**
- 目标：支持 RFC 9110 三式 HTTP-date（asctime 无时区按 GMT）、标签化 body 值、ISO-8601、`rests until`；负值钳制。
- 验收：单测覆盖 IMF/RFC850/asctime/ISO/秒数字面量。

## 7. 未纳入与风险

- **不纳入**：metaharness 全量、collab-web UI/tool-render、wire TSP/tape UI 协议、stats spotlight 遥测系列、`prompt` 模板引擎重写、chalk/module-timer 重写——与下游产品架构/技术栈不匹配或投入产出比低。
- **风险 1（API 迁移）**：下游用 knex/better-sqlite3，上游原语依赖 Bun API；照搬需重写执行层，只保留事务/重试语义，避免引入运行时不兼容。
- **风险 2（schema 演进）**：新增 `tool_approvals`/`aiu_nano` 需配套 ingest→rollup→前端三层改造与回归，否则出现"表有值但看板不显示"。
- **风险 3（fork 归属）**：reset-fork 归属修正依赖 session 头 `parentSession`/`inheritedThroughEntryId`，下游会话写入端需同步产出这些字段，否则回填逻辑空转。
- **风险 4（破坏性）**：`ROLLUP_VERSION`/`TRIGGER_VERSION` 升版会触发全量重建，需评估大库首次迁移耗时与锁窗口；建议在低峰或后台 worker 执行。
- **未验证**：本轮未运行任何构建/测试，所有"可通过"结论基于源码与既有测试文件名推断，落地前须以 Jest（下游强制）补跑。
