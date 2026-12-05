# Phase 11 · W1 · 08-infra 数据面与稳健性交付证据

> 工作区：`D:\code\me\yuan-platform-wt11\08-infra` · 分支 `p14/08-infra` · 基线 `c4b832697`
> 依据：`docs/omp1期/67-第十一期并行搬运计划.md` §4 08-infra、§5 合并门禁；`phase11-08-infra-collab.md`；`phase11-r6-09-flag-matrix.md`；`phase11-deep-08-catalog-infra-design.md` §4/§5。
> 本轮只写测试与实现，未运行 pnpm/npm/node/npx/jest/tsc/eslint/build，代码门禁由主控统一执行。

---

## 1. 覆盖任务

| 任务（67 §4） | 落地 | 状态 |
|---|---|---|
| 1. SQLite 幂等 schema 原语 + 有界 BUSY 重试 | `sqlite3/sqliteSchemaCore.ts`：`initializeSqliteSchema`（query_only 只读快路径 → 仅写时 `BEGIN IMMEDIATE`）、`classifySqliteError`/`isSqliteBusyError`/`isSqliteReadOnlyError`、`sqliteFileIdentity`、`initializeSqliteConnection`（4 次、100/200/400ms 有界重试、文件替换返回 `undefined`） | 完成 |
| 2. stats 并发 init 防护 | `stats/statsSingletonCore.ts` 新增 `createAsyncSingleton`；接入 `usageJournalStore.getUsageJournalStoreAsync`，`usageJournalService` 全部读写改走异步单例，重置测试同时清空两份注册表 | 完成 |
| 3. 审批 + AI credits 数据面（`aiu_nano` NULL≠0） | `stats/toolApprovalMergeCore.ts`（规范化 + 按 `(sessionFile, toolCallId)` 跨批次合并，`approved=false` 有效覆盖）；`usageJournalCore` 新增 `aiuNano`/`toolApprovals`；`usageJournalAggregate` 三层 null 语义；`costDashboardTypes/Rows/Core` 新增 `CostDashboardEvent.aiuNano` 与行/明细 `aiuNano: number \| null` | 完成（看板侧） |
| 4. live 稳健性、relay 重连退避、Retry-After HTTP-date | `liveVersionThrottle` 新增 `maxWaitMs=5000` 与 `syncingThrottleMs=15000`（同步期降频 + max-wait 兜底）；`collab/relayRetryCore.ts` 新增共享 `RelayRetry`（1s 起、30s 封顶、±25% 抖动、`pending/clear`）并接入 `relayClientCore`；`retryAfterCore` 支持 IMF/RFC850/asctime（无时区按 GMT）、标签化 body、ISO-8601、`rests until`、负值/过期钳制 | 完成 |

---

## 2. 改动文件

### 2.1 新增实现

- `src/main/utils/sqlite3/sqliteSchemaCore.ts`
- `src/main/utils/aiRuntime/ide/stats/statsSingletonCore.ts`
- `src/main/utils/aiRuntime/ide/stats/toolApprovalMergeCore.ts`
- `src/main/utils/aiRuntime/ide/collab/relayRetryCore.ts`

### 2.2 修改实现

- `src/main/utils/aiRuntime/ide/stats/usageJournalCore.ts`（`aiuNano`、`toolApprovals`）
- `src/main/utils/aiRuntime/ide/stats/usageJournalAggregate.ts`（`aiuNano: number | null` 守恒）
- `src/main/utils/aiRuntime/ide/stats/usageJournalStore.ts`（`getUsageJournalStoreAsync`）
- `src/main/utils/aiRuntime/ide/stats/usageJournalService.ts`（异步单例接线）
- `src/main/utils/aiRuntime/ide/stats/costDashboardTypes.ts`（`CostDashboardEvent`、行/明细 `aiuNano`）
- `src/main/utils/aiRuntime/ide/stats/costDashboardRows.ts`（对象入参累加 + `aiuNano` null 语义）
- `src/main/utils/aiRuntime/ide/stats/costDashboardCore.ts`（传播 `aiuNano`）
- `src/main/utils/aiRuntime/ide/stats/liveVersionThrottle.ts`（max-wait / syncing 降频）
- `src/main/utils/aiRuntime/ide/collab/relayClientCore.ts`（委托 `RelayRetry`，500/15s → 1s/30s + 抖动）
- `src/main/utils/aiRuntime/core/retryAfterCore.ts`（HTTP-date/body 健壮解析）

### 2.3 新增测试

- `src/main/utils/sqlite3/__tests__/sqliteSchemaCore.test.ts`
- `src/main/utils/aiRuntime/ide/stats/__tests__/statsSingletonCore.test.ts`
- `src/main/utils/aiRuntime/ide/stats/__tests__/toolApprovalMergeCore.test.ts`
- `src/main/utils/aiRuntime/ide/stats/__tests__/liveVersionThrottle.test.ts`
- `src/main/utils/aiRuntime/ide/stats/__tests__/costDashboardAiu.test.ts`
- `src/main/utils/aiRuntime/ide/collab/__tests__/relayRetryCore.test.ts`

### 2.4 扩展测试

- `src/main/utils/aiRuntime/ide/stats/__tests__/usageJournalCore.test.ts`（`aiuNano=0`、非法值、审批片段合并）
- `src/main/utils/aiRuntime/ide/stats/__tests__/usageJournalAggregate.test.ts`（空合计 `aiuNano:null`、0 有效、求和、畸形→null）
- `src/main/utils/aiRuntime/core/__tests__/retryAfterCore.test.ts`（asctime/RFC850/过期钳制/标签化 body/ISO/`rests until`）
- `src/main/utils/aiRuntime/ide/collab/__tests__/relayClientRoles.test.ts`（抖动下推进到封顶值保证定时器触发）

---

## 3. 关键口径

- **SQLite 零写快路径**：schema 已最新时 `apply` 在 query_only 只读事务内不产生写入，事务提交后恢复原 `query_only`；仅 `SQLITE_READONLY` 触发 `BEGIN IMMEDIATE` 重跑。
- **BUSY 家族**：`SQLITE_BUSY*` 与 errno 5/261/517/773；`SQLITE_LOCKED`/`SQLITE_CORRUPT`/非 Error 不重试；`SQLITE_READONLY` 单独识别。
- **aiu NULL≠0**：记录缺省不产生 `aiuNano` 键；显式 0 保留；聚合行缺省 `null`，有效值求和，畸形值使该行固定 `null` 且不污染其它行；看板 totals/分桶/明细同口径。
- **审批合并**：主键 `(sessionFile, toolCallId)`；后到非空覆盖，空字段保留；`approved=false` 为有效覆盖。
- **relay 退避**：单定时器，重复 `schedule` 只保留最后一次，`clear` 后不触发；抖动因子 `1 ± 25%`。
- **Retry-After**：数值秒、IMF-fixdate、RFC 850、asctime（GMT）、ISO-8601、标签化 body、`rests until`；负值/过期均返回 `undefined`。

---

## 4. 未完成项 / 风险 / 需主控接线

1. **relay 行为变更无灰度开关**：下游原 500ms/15s，现 1s/30s + 抖动。本轮禁止改 `defaultSettingsCatalogCore.ts`，未新增 F 开关；需主控决定是否补开关并在验证阶段实机核对断线体感。
2. **AI credits 上游未接线**：`IdeUsageEvent` / `recordUsageEvent` / `toUsageJournalRecord` 尚未注入 `aiuNano`；需 05-ai（provider usage 上报）或 01 接线后数据才会流入账本与看板。看板输入已通过 `CostDashboardEvent` 支持该字段。
3. **rollup 层未携带 aiu**：本轮 `UsageFacts`/`UsageEventFacts` 未扩展 `aiuNano`，`usageJournalAggregate.hourly` 不含 credits；如口径要求 rollup 也输出，需后续按同一 NULL≠0 语义扩展。
4. **`knexSchemaInit` 未实现**：r4-05 列出的 knex 迁移快路径（版本未变直接返回）本轮未落；SQLite 原语目前是可选迁移入口，尚未替换现有 knex/hand-rolled 迁移。
5. **live full-sync 重排未涉及**：下游 stats 无 SQLite watcher/full-sync 调度器，本轮 live 稳健性落在 `liveVersionThrottle`（max-wait + syncing 降频）；如后续引入 full-sync 调度，需补「结束后再排下一次」与不可读 session 跳过。
6. **测试未运行**：按要求只写不跑，主控需执行受影响 Jest、`typecheck`、`lint -- <改动文件>`、`rules:check`、`git diff --check`。

---

## 5. 提交

- 提交信息：`feat(omp): 补齐 08-infra W1 数据面与稳健性`
- 分支：`p14/08-infra`
- 提交 sha：以本文件所在提交为准（`git rev-parse HEAD`），未推送。
