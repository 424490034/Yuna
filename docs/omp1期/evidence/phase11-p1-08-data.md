# Phase 11 · P1-08 · SQLite 与 aiu/审批数据面接线证据

> 工作区：`D:\code\me\yuan-platform-wt11\fix-08` · 分支 `p14/fix-08-data` · 基线 `f4edbe7df`
> 依据：`phase11-w1-review-findings.md` P1-2/P1-3/P2-2/P2-3、`phase11-w1-08-infra.md`、`phase11-deep-08-catalog-infra-design.md` §4/§5。
> 本轮只写实现与测试，未运行 pnpm/npm/node/npx/jest/tsc/eslint/build 等任何代码检查。

---

## 1. 目标与结论

| 目标 | 结论 |
|---|---|
| `sqliteSchemaCore` 接入真实初始化 | 新增 `sqlite3/knexSchemaInit.ts` 并接入 `KnexDatabase.connect()`；`openclaw-auth-sqlite` 同步接入 `initializeSqliteSchema` |
| aiu 端到端 | `usageObserver` → `IdeUsageEvent.aiuNano` → 账本 ingest → 聚合 → 看板全链路携带；NULL≠0 三层保持 |
| 审批数据面 | 审批 observer 增发账本审计片段，写入 `UsageJournalRecord.toolApprovals`（`entryKind=approval`）；聚合暴露合并后的 `approvals` |
| live full-sync | 生产无 full-sync 调度器，本轮不做假接线，登记为未接入 |

---

## 2. 改动文件

### 2.1 新增实现

- `src/main/utils/sqlite3/knexSchemaInit.ts`
  - `initializeKnexSchema({ db, version, apply, dbPath, identity, policy })`
  - `readKnexSchemaVersion` / `writeKnexSchemaVersion`
  - 版本门：`schema_meta.knex_schema_version` 已最新则跳过 apply；落后才执行
  - BUSY 家族复用 `runWithSqliteBusyRetry` 有界指数退避；文件身份前后校验，替换返回 `replaced`

### 2.2 修改实现

- `src/main/utils/sqlite3/sqliteSchemaCore.ts`
  - 导出 `runWithSqliteBusyRetry`（`initializeSqliteConnection` 复用）
  - 导出 `isSqliteFileReplaced`；起始文件不存在按新建处理，避免首开误判替换
- `src/main/utils/sqlite3/knex.ts`
  - `connect()` 改为 `knex` → `initializeKnexSchema`（版本门 + BUSY 重试 + 文件替换重建一次）
  - 新增 `DATABASE_SCHEMA_VERSION = 1`；结构变更需递增
- `src/main/utils/openclaw/utils/openclaw-auth-sqlite.ts`
  - `ensureDatabaseSchema` 接入 `initializeSqliteSchema`：`PRAGMA user_version` 版本门 + 只读快路径 + 写时升级 `BEGIN IMMEDIATE`
- `src/main/utils/aiRuntime/core/usageObserver.ts`
  - `AccumulatedUsage.aiuNano?`；从 provider usage 读取 `aiuNano` / `aiu_nano` / `aiu`
  - `mergeUsage` 合并可选 credits：两侧都未知才保持未知
- `src/main/utils/aiRuntime/ide/chat/usageStatsService.ts`
  - `IdeUsageEvent.aiuNano?`；`toUsageJournalRecord` 写入 `aiuNano`（显式 0 有效）
  - 新增 `recordToolApprovalUsageFragment({ at, record })`：文件模式追加 `entryKind=approval` 的账本记录
- `src/main/utils/aiRuntime/ide/stats/usageJournalCore.ts`
  - 新增 `entryKind?: 'usage' | 'approval'`，规范化时严格识别
- `src/main/utils/aiRuntime/ide/stats/usageJournalAggregate.ts`
  - 聚合结果新增 `approvals`（跨记录按 `(sessionFile, toolCallId)` 合并）
  - `entryKind=approval` 不进入总量/分模型/用途/分日/side channel/小时 rollup
- `src/main/utils/aiRuntime/ide/session/toolApprovalRecordHost.ts`
  - 新增可选 `audit` 回调；把 requested/resolved 事件归一为 `ToolApprovalRecord` 片段并带 `sessionFile/folder`
- `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`
  - `installToolApprovalRecordHost` 注入 `audit` → `recordToolApprovalUsageFragment`
- `src/main/utils/aiRuntime/ide/team/ideTeamOrchestrator.ts`
  - 团队非流式/流式两处把 `usageObserver` 的 `aiuNano` 透传进 `recordUsageEvent`
- `src/main/utils/aiRuntime/gateway/localGateway/localGatewayUsage.ts`
  - 本地网关事件透传 `aiuNano`；仅有 credits 上报也可落账

### 2.3 新增测试（只写未运行）

- `src/main/utils/sqlite3/__tests__/knexSchemaInit.test.ts`
  - 版本落后 → 执行 apply 并写版本；再次调用 → `current`
  - BUSY 两次失败 → 退避 `[10,20]` 后成功；重试耗尽抛 `SQLITE_BUSY`
  - 文件身份变化 → `replaced` 且不执行 apply
- `src/main/utils/aiRuntime/ide/chat/__tests__/aiuIngestWiring.test.ts`
  - `recordUsageEvent` 携带 `aiuNano` → 账本聚合 `total/byModel` → 看板 `totals/details` 同口径；显式 0 保留、缺失为 null
  - `recordToolApprovalUsageFragment` 真实落账 → 聚合 `approvals` 合并，且不增加用量请求数

### 2.4 扩展测试（只写未运行）

- `src/main/utils/aiRuntime/ide/stats/__tests__/usageJournalAggregate.test.ts`
  - 审批审计记录只合并 `approvals`，不污染请求数/token/小时 rollup；`approved=false` 有效覆盖
- `src/main/utils/aiRuntime/ide/chat/__tests__/toolApprovalRecordEvents.test.ts`
  - 审批宿主 audit 回调输出两段片段（requested/resolved），带 `sessionFile/folder`

---

## 3. 关键口径

- **SQLite 版本门**：`knex` 主库以 `schema_meta` 表记录 `knex_schema_version`；版本未落后不执行迁移，避免每次启动重复补列。结构变更必须递增 `DATABASE_SCHEMA_VERSION`。
- **SQLite 零写快路径**：`openclaw` 走 `initializeSqliteSchema`，`PRAGMA user_version` 已最新时在 `query_only` 只读事务内直接返回；仅真实写入触发 `SQLITE_READONLY` 后才升级 `BEGIN IMMEDIATE`。
- **BUSY 重试**：`runWithSqliteBusyRetry` 统一识别 `SQLITE_BUSY*` 与 errno 5/261/517/773，非 BUSY 立即失败，默认 4 次、100/200/400ms。
- **文件替换**：打开前记录 `dev:ino:birthtimeMs`；初始化期间变化视为替换，knex 侧重建一次连接。起始无文件按新建处理，不误判。
- **aiu NULL≠0**：
  - 记录层缺省不产生 `aiuNano` 键，显式 0 保留；
  - 聚合层缺省 `null`，有效值求和，畸形值使该行固定 `null`；
  - 看板 totals/分桶/明细同口径，`null` 不降级为 0。
- **审批审计**：账本记录 `entryKind=approval` 仅承载 `toolApprovals` 增量；聚合按 `(sessionFile, toolCallId)` 后到非空覆盖，`approved=false` 为有效决议；用量/成本/rollup 全部跳过审批记录。

---

## 4. 未完成 / 风险

1. **主回合 provider aiu 透传仍受文件纪律限制**：`ideChatService.ts` 禁止修改，其主回合 `recordUsageEvent` 调用点尚未把 `usageObserver` 的 `aiuNano` 写入事件；本轮已打通 `usageObserver`/`IdeUsageEvent`/账本/聚合/看板，并在团队与本地网关路径完成透传。主回合需主控后续在允许的文件内补一行透传。
2. **aiu 上游来源**：当前 provider 必须通过 AI SDK usage 上报 `aiuNano` / `aiu_nano` / `aiu`；未上报时保持 `null`（未知），不会被伪造为 0。
3. **knex 版本门纪律**：新增表/列后若忘记递增 `DATABASE_SCHEMA_VERSION`，存量库不会执行迁移。需在评审清单中固定该检查项。
4. **live full-sync 未接入**：生产 stats 无 SQLite watcher/full-sync 调度器；`usageStatsPush` 只做版本节流广播，不存在「full-sync 结束后再排下一次」的循环，也没有不可读 session 扫描。本轮不构造空转调度器，登记为后续能力。
5. **审批审计可见面**：`approvals` 已进入 `UsageJournalAggregate` 并经 `usageStats:journalRange` RPC 暴露；渲染层暂无独立审批视图，属 UI 后续项。
6. **测试未运行**：本轮只写不跑，主控需执行受影响 Jest、`typecheck`、`lint -- <改动文件>`、`rules:check`。

---

## 5. 主控接线点

1. **SQLite 启动**：`src/main/main.ts` 已有 `KnexDatabase.connect()` 调用，无需新增；确认启动后 `schema_meta` 表存在且 `knex_schema_version=1`。
2. **审批审计**：`chatRpc.installChatRpcRegistrationSinks()` 已注入 audit；确认 `dataDir` 已配置时 `usage-journal.jsonl` 出现 `entryKind=approval` 行。
3. **aiu 主回合**：待主控在 `ideChatService` 主回合 `recordUsageEvent` 处补 `...(usage.aiuNano !== undefined ? { aiuNano: usage.aiuNano } : {})`（或等价来源）。
4. **验证命令**：`pnpm run typecheck`、`pnpm run lint`、`pnpm run rules:check`、受影响 Jest 套件。

---

## 6. 提交

- 提交信息：`fix(omp): 接通 SQLite 与 aiu 数据面`
- 分支：`p14/fix-08-data`
- 提交 sha：以本文件所在提交为准（`git rev-parse HEAD`），未推送。
