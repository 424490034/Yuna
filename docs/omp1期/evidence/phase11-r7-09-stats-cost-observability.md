# 第十一期 R7-09：统计 / 成本 / 用量 / 可观测 / 审计 / doctor（只读探索）

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-09。
> 上游（只读）：`D:\code\oh-my-pi`，对比 `v19.2.1`（`b55cd1bb`）→ `v19.4.0`（`b28a3d93`）；分析 HEAD `2c974c4c`（`v19.4.1` tag，未发版，不采用）。本文引用路径均相对上游仓库根，取自 `v19.4.0`。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`；工作区存在其他会话未提交改动，本文**只写本文件**，未改业务代码、未提交、未安装/构建/测试。
> 必读输入：`66 §3`、`67 §4`、`phase11-r4-10-rollback-observability.md`、`phase11-r5-06-session-storage.md`、`phase11-r6-11-conformance-matrix.md`（G-06）。
> 任务范围：盘点 stats 包（usage/aiu/cost/rollup）、pricing、doctor、日志/审计、telemetry、匿名统计，找出**未登记**或**已登记但缺实现细节**的可搬运逻辑。

---

## 1. 结论摘要

1. **上游本次区间（19.2.1→19.4.0）统计域的三个实质新增**：① GitHub Copilot AI credits（`aiu_nano`，`NULL≠0`）；② `/tan` reset-fork 的成本归因去重（`inheritedThroughEntryId` / `forkBaseline` / `tan-fork-boundary`）；③ 工具审批记录进 stats（`tool_approvals` 表）。另有 rollup 版本 3→4、价格目录长上下文/分档、live 同步稳健性等增强（`packages/stats/CHANGELOG.md:5-26`）。
2. **下游统计子系统已相当成熟**：append-only `usageJournal`、小时 `usageRollup`（`USAGE_ROLLUP_VERSION='1'`）、成本归因、成本看板、价格目录（含长上下文分级）、指标对账、Doctor（13 项检查、修复白名单、TTL）均已存在（见 §3）。因此 **doctor / 脱敏日志 / 上下文计量（contextMeterFormat）不应搬运**。
3. **下游真正缺的统计逻辑集中在 4 项纯计算/存储**：AIU 计量（`NULL≠0`）、fork/clone 成本去重、成本「缺价≠0」语义、`agentType`（main/subagent/advisor）归因。这 4 项**无产品口径争议**，可立即搬运为「可选字段 + 新维度」。
4. **另有 6 项需产品口径或结构性决策**：serviceTier/premium 分档、dated rate cards/缓存写分层、rollup 触发式增量、tool_approvals 审计索引、订阅用量窗口分析、OTLP telemetry 导出。
5. **「匿名统计」在上游不存在默认采集**：唯一与“anonymous”相关的是媒体 blob 上传器（`blob-broker/uploaders-anonymous.ts`），telemetry 为 OTLP `opt-in`（`telemetry-export.ts`）。故该项 N/A。
6. **候选合计 10 项，建议立即搬运 4 项，待决 6 项；N/A 3 项（doctor、脱敏日志、匿名统计）**。

---

## 2. 上游能力盘点

### 2.1 `packages/stats`：用量 / AIU / 成本 / rollup

| 能力 | 证据（`v19.4.0`） | 说明 |
|---|---|---|
| 会话解析 → 消息/工具/审批/用量行 | `packages/stats/src/parser.ts:326`（`extractStats`）、`:415`（`extractModelUsageStats`）、`:159`（`extractToolApproval`）、`:58`（`classifyAgentType`） | 解析 `~/.omp/agent/sessions` JSONL，容错坏行 |
| AIU（nano-AIU）计量，`NULL≠0` | `packages/stats/src/db.ts:1376-1377`（`isValidAiuNano` 不合法→null）、`:1077-1079`、`:512-513`（`ALTER TABLE messages ADD COLUMN aiu_nano REAL`）、`:1458`（读回 `aiu:{nano}`）、`packages/stats/src/rollup.ts`（`SUM(aiu_nano)`） | 服务器上报 Copilot AI credits；缺省/非法为 unknown，绝不写 0 |
| AIU 测试口径 | `packages/stats/test/ai-credits.test.ts:14-40` | 无计费帧→null；非法值→null；rollup 与 live 一致 |
| serviceTier / premium 计数 | `packages/stats/src/parser.ts:340-400`（`parseServiceTier` / `resolveModelServiceTier` / `getPremiumServiceTierRequests`） | 以 provider 实际服务档位为准，仅回退到会话设置 |
| fork/clone 成本去重 | `packages/stats/src/parser.ts:676-678`（`tan-fork-boundary`）、`:692-716`（`inheritedPrefixEnd`）、`:731-753`（`readResetFork`）、`:755-776`（`InheritedPrefix`）；`packages/stats/src/db.ts:112`（`FORK_DEDUPE_KEY`）、`:901-934`（`replayInheritedPrefixes`）、`:1737-1760`（`backfillForkDuplicates`） | reset fork 复制的前缀属于父会话，不生成子会话请求行；按 `(entry_id,timestamp)` 去重；历史错归属可重放纠正 |
| 成本解析（缺价≠0 / 定时卡未定价） | `packages/stats/src/db.ts:1366-1395`（`resolveStoredCost` / `unpriced`）、`unpricedRequestSql`、`cost_unpriced` 列、`backfillUnpricedCosts` | `usage.cost` 缺失=未知价→按目录估价；显式 0=真免费；无时间戳的定时卡→`cost_unpriced=1` |
| 小时 rollup（触发式增量） | `packages/stats/src/rollup.ts:12-24`（设计说明）、`:60-64`（`ROLLUP_VERSION='4'` / `TRIGGER_VERSION='4'`）、`:76`（`EXACT_DIRTY_LIMIT=96`）、`:478`（`refreshRollups`）、`:510` | DB 触发器标记脏小时；读取「干净 rollup ∪ 脏小时原始 ∪ 起始部分小时」保证精确 |
| 工具审批索引 | `packages/stats/src/db.ts:172`（`TOOL_APPROVALS_BACKFILL_KEY`）、`:447`（`tool_approvals` 表）、`:2184`（`upsertToolApprovals`）；`packages/stats/CHANGELOG.md:9` | 审批请求与结果的跨会话查询 |
| 订阅用量窗口分析 | `packages/stats/src/usage-windows.ts:72`（`readUsageSnapshots`）、`:125`（`fetchUsageData`）、`:177`（`sumFleetTokens`）、`:198`（`downsamplePoints`） | 从 `usage_history` 推算利用率、窗口等效消耗、峰值并发 |
| AgentType 归因 | `packages/stats/src/shared-types.ts`（`type AgentType = "main"|"subagent"|"advisor"`）、`packages/stats/src/parser.ts:58,847` | 按转录文件位置区分主/子/顾问 |
| 派生库迁移/回填 | `packages/stats/src/db.ts:621-637`（多 backfill 队列）、`ROLLUP_VERSION 3→4` | `ALTER TABLE ADD COLUMN` 可空列；派生库可重建 |

### 2.2 价格目录（`packages/catalog`）

| 能力 | 证据（`v19.4.0`） | 说明 |
|---|---|---|
| 长上下文分级定价 | `packages/catalog/src/models.ts:187`（`resolveTokenCost`）、`:260`（`calculateUncachedInputCost`） | 达阈值切换 input/output/cache 单价 |
| 定时（峰谷）定价 | `packages/catalog/src/pricing.ts:20`（`TimeBasedCostShape`）、`:63`（`materializeTimeBasedCost`）；`models.ts:198`（`isPeakPricingPeriod`）、`:220`（`hasRecurringTariff`） | UTC 峰窗 + off-peak 乘数 |
| 按日期生效的价目卡 | `pricing.ts:105`（`dueDatedCard`）、`:122`（`dueEffectiveRate`）、`:146`（`parseDatedCostCards`）、`:192`（`datedCost`）、`:205`（`applyDueDatedCostCard`） | `cost-patch`/`cost-fallback`/`credit-rates` 的 `effectiveFrom` 卡 |
| 统一计价 | `models.ts:267`（`calculateUsageCost`）、`:305`（`cacheWriteCost`） | 含 orchestration 输入、`cttl` 5m/1h 缓存写分层（1h 按 input×2） |

### 2.3 doctor

| 能力 | 证据（`v19.4.0`） | 说明 |
|---|---|---|
| 插件 doctor | `packages/coding-agent/src/extensibility/plugins/doctor.ts:1-54`（`runDoctorChecks` / `formatDoctorResults`） | **仅**检查 `sd`/`sg`/`git` 与 `ANTHROPIC_API_KEY`/`OPENAI_API_KEY`/`EXA_API_KEY`，是轻量插件体检；无 CLI 级 `omp doctor` 主链路 |

### 2.4 日志 / 审计 / telemetry / 匿名统计

| 能力 | 证据（`v19.4.0`） | 说明 |
|---|---|---|
| 审计/脱敏 CLI | `packages/coding-agent/src/cli/anonymize-cli.ts`（会话脱敏导出）、`blob-broker/broker.ts:66`（`redactUrl`）、`cli/config-cli.ts`（凭据 `redacted`） | 面向「导出/展示」的脱敏 |
| OTLP GenAI telemetry（opt-in） | `packages/coding-agent/src/telemetry-export.ts:1-100`、`packages/agent/src/telemetry.ts:1-80`、`telemetry-settings.ts`（`telemetry.otlpExportEnabled` 默认 true 但需 `OTEL_*` 端点） | 无默认后端；未配置端点即 no-op |
| 匿名统计 | `packages/coding-agent/src/blob-broker/uploaders-anonymous.ts`（catbox/litterbox/0x0 等**媒体**图床上传） | **无**默认匿名用量采集；该项与“统计”无关 |

---

## 3. 下游现状

### 3.1 usage / stats store

| 下游能力 | 证据（相对仓库根） | 与上游对照 |
|---|---|---|
| append-only 用量日志（纯 IO） | `src/main/utils/aiRuntime/ide/stats/usageJournalCore.ts:11`（`UsageJournalRecord`）、`:86`（`normalizeUsageJournalRecord`） | 对应上游消息行；**无 `aiu`/`serviceTier`/`agentType` 字段** |
| 运行期用量事件 | `src/main/utils/aiRuntime/ide/chat/usageStatsService.ts:72`（`IdeUsageEvent`）、`:114`（`MAX_USAGE_EVENTS=40000`） | 无 `aiu`、无 `agentType`、无 `serviceTier` |
| 小时 rollup | `src/main/utils/aiRuntime/ide/stats/usageRollupCore.ts:14`（`USAGE_ROLLUP_VERSION='1'`）、`:17`（`EXACT_DIRTY_LIMIT=96`）、`:225`；`usageRollupStore.ts:1-90` | 有脏小时与精确读，但为**内存/持久状态**而非 DB 触发器；版本 1 |
| 成本归因 | `costAttributionCore.ts:89-91`（无价→0）、`:117,166`（`costResolver` 可注入） | 缺价按 0，**不区分「未知价」** |
| 指标对账 | `metricsAuditCore.ts:1-`（`UsageAuditFacts`/计数器/浏览器/时延对账）、`metricsCountersCore.ts:1-` | 已有；对账维度不含 AIU/fork |
| 成本看板 | `costDashboardCore.ts:1-`、`costDashboardRows.ts:92`（`resolveEventUnitPrice`）、`:116`（`queryModelPricingCard`） | 已有按 模型/提供商/用途/分类 聚合 |
| 价格目录 | `pricingCatalogCore.ts:27`（`LongContextPricingTier`）、`:49`、`:104`（`parseLongContextPricingTier`） | **长上下文分级已覆盖**；无 dated cards / `cttl` 分层 |
| 峰谷计价 | `src/main/utils/petDesktop/petUsageCost.ts:20-24`（`PeakPricingContext`）、`:203-249`（`isPeakForPrice`/`resolvePeakPrice`）、`petSettings.ts:26,58-70,193-199` | **已自研**（北京时区、法定节假日、off/multiplier/explicit），与上游 UTC 峰窗口径不同 |

### 3.2 fork / 会话

| 下游能力 | 证据 | 缺口 |
|---|---|---|
| fork 复制与锚点 | `src/main/utils/aiRuntime/ide/session/forkSessionCore.ts:1-90`（`ForkSessionOrigin`/`ForkSessionPlan`） | 只记 `forkedFrom` 与锚点；**无 `forkBaseline`/`inheritedThrough`，stats 无去重** |
| 会话头 | `sessionJsonlCore.ts`（`SessionHeaderMeta`：`threadId/workspaceKey/title/createdAt/continuationOf/forkedFrom`，`SESSION_FILE_VERSION=1`；见 R5-06 §6.2） | 无 spend 基线字段 |

### 3.3 contextMeterFormat

| 下游能力 | 证据 | 结论 |
|---|---|---|
| 上下文计量 | `src/main/utils/aiRuntime/ide/chat/chatContextCore.ts:1113-1140`（`estimateHistoryTokens`，CJK 1 token/字，其余 chars/4，与渲染 `contextMeterFormat` 口径一致） | 已实现且与上游不同体系；**非搬运对象** |

### 3.4 doctor

| 下游能力 | 证据 | 结论 |
|---|---|---|
| 13 项健康检查 | `src/main/utils/diagnostics/doctor/checks/*`（`runtimeCore`/`runtimeDependencies`/`mcpServers`/`lspServersHealth`/`installUpdate`/`networkOnline`/`storage`/`logsFindings` 等） | **下游远强于上游**（上游仅 54 行插件 doctor） |
| 契约/修复/报告 | `src/shared/types/doctor.ts`（`DOCTOR_CHECK_IDS` 13 项、`DoctorFixMeta`、`DOCTOR_REPORT_TTL_MS`）、`src/shared/utils/doctor.ts`、`src/main/utils/aiRuntime/ide/chat/doctorToolCore.ts`、`codeCli/doctor.ts`（托管工具/Claude 登录） | 下游领先，无需搬运 |

### 3.5 日志 / 脱敏 / 审计

| 下游能力 | 证据 | 结论 |
|---|---|---|
| 日志脱敏 | `src/main/utils/logger`（`logger.redaction.test.ts`）、`aiRuntime/codeCli/redact.ts`、`core/credentialRedactionCore`、`ai/infra/keyPrivacy.ts` | 已覆盖；无缺口 |
| 工具审批存储 | `aiRuntime/ide/session/toolApprovalRecordsCore.ts` / `toolApprovalRecordsStore.ts`、`core/tools/ToolApprovalRegistry.ts`、`chat/toolPairAuditCore.ts` | 已在会话内记录，**未入 stats 审计查询** |
| 订阅用量 | `nodeServer/server/openclaw/usage/recentTokenHistory.ts`、`openclaw/utils/token-usage-core.ts` | 只有近期 token 历史，**无窗口利用率推算** |

### 3.6 对照结论

- 下游在 doctor、脱敏日志、上下文计量、峰谷计价（自研）、rollup 基础框架上**不低于或领先上游**，不应重复搬运。
- 下游在 **AIU、fork 去重、缺价≠0、agentType** 上完全缺位；在 **serviceTier 记录、dated cards、tool_approvals 索引、订阅窗口、OTLP** 上有能力但无对应实现/口径。

---

## 4. 可搬运候选（表格）

> 字段：能力 / 上游证据（`v19.4.0`）/ 下游缺口 / 可搬运性 / 价值 / 工作量 / 风险 / 依赖 / 建议 / 落点 / 测试。
> 均为「未登记或仅登记未给实现细节」的可搬运逻辑；已登记且下游已实现项不再列入。

| ID | 能力 | 上游证据 | 下游缺口 | 可搬运性 | 价值 | 工作量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C-01 | **AIU 计量（nano-AIU，`NULL≠0`）** | `stats/src/db.ts:1376-1377`、`:1077-1079`、`:512-513`、`:1458`；`stats/test/ai-credits.test.ts:14-40`；`stats/rollup.ts`（`SUM(aiu_nano)`） | `usageJournalCore.ts:11`、`usageStatsService.ts:72` 均无 `aiu`；成本看板无 AIU | 纯计算/存储 | 高（Copilot 计费口径） | 中 | 低 | provider usage 上报 `aiu.nano`；`reports-aiu` 目录声明 | **立即** | `usageJournalCore`/`IdeUsageEvent`/`usageRollupCore`/`costDashboard` 增可选 `aiuNano` | NULL≠0、非法→null、live 与 rollup 一致、无计费帧=unknown |
| C-02 | **fork/clone 成本归因去重** | `stats/src/parser.ts:676-678,692-716,731-753,755-776`；`stats/src/db.ts:112,901-934,1737-1760`；`stats/CHANGELOG.md:21` | `forkSessionCore.ts:1-90` 仅 `forkedFrom`；stats 无基线/去重；`sessionJsonlCore` 无 spend 基线 | 纯计算/存储 | 高（父子重复计费） | 中 | 中（fork 计费重复） | 下游 session header 可选字段（`SESSION_FILE_VERSION` 仍 1，新增可选不回退） | **立即** | `forkSessionCore`/`sessionJsonlCore` 增可选 `inheritedThroughEntryId`/`forkBaseline`；usage 聚合按 `(entryId,timestamp)` 去重；启动重放纠正 | 父子 fork 各算一次、clone 先行同步、历史错归属重放 |
| C-03 | **成本「缺价≠0」/未定价定时卡语义** | `stats/src/db.ts:1366-1395`（`resolveStoredCost`/`unpriced`）、`unpricedRequestSql`、`cost_unpriced` 列与回填 | `costAttributionCore.ts:89-91` 无价→0；看板无 `unpriced` 标记 | 纯计算/存储 | 中（避免把未知当免费） | 小 | 低 | 依赖 C-06 定时卡才有「定时卡未定价」分支 | **立即** | `costAttributionCore`/`costDashboardTypes` 增 `unpriced`/`priced` 标记与聚合 | 无价→unknown、显式 0→free、聚合不混算 |
| C-04 | **`agentType`（main/subagent/advisor）归因** | `stats/src/parser.ts:58,847`；`stats/src/shared-types.ts`（`AgentType`、`AgentTypeStats`） | stats 只有 `purpose`/`kind`（`usageEventClassCore.ts:96-122`），无 agentType 维度 | 纯计算/存储 | 中（主/子/顾问分账） | 小 | 低 | 转录目录结构 / 事件标记 | **立即**（维度可选，展示待产品） | `usageJournalCore`/`IdeUsageEvent`/`usageRollupCore`/`costDashboard` 增 `agentType` | 目录→类型映射、按 agentType 聚合一致 |
| C-05 | **serviceTier / premiumRequests 分档** | `stats/src/parser.ts:340-400`；`stats/src/types.ts`（`serviceTier`/`premium`）；`stats/rollup.ts`（`premium_requests`） | 有 `serviceTierCore`（请求路由），但 stats/成本无 tier/ premium | 部分（记录可搬，展示待定） | 中 | 小~中 | 低 | usage 事件增 `serviceTier`；产品是否展示 premium | **待决** | `IdeUsageEvent`/rollup 增 `serviceTier`/`premiumRequests` | tier 解析、served>设置、premium 计数 |
| C-06 | **价格目录 dated rate cards + 缓存写 `cttl` 分层** | `catalog/src/pricing.ts:105,122,146,192,205`；`catalog/src/models.ts:260,267,305`（含 `cttl` 5m/1h） | `pricingCatalogCore.ts` 仅长上下文分级；无 `effectiveFrom` 卡、无 `cttl` 分层；峰谷已自研另套 | 部分（长上下文已覆盖；其余可搬） | 中 | 中 | 中（与自有峰谷/目录双轨） | catalog 元数据；产品确认是否引入 dated 卡 | **待决** | `pricingCatalogCore`/`costDashboardRows` 增 dated/cttl；勿重复峰谷 | dated 卡选择、1h 写价、无卡回落 |
| C-07 | **rollup 触发式增量 + 精确读 union + 版本重建** | `stats/src/rollup.ts:12-24,60-64,76,478,510` | `usageRollupCore.ts:14,17,225` 已有脏小时与精确读，但为状态存储、无 DB 触发器/版本重建 | 部分（框架已有，机制可借鉴） | 中 | 中 | 低 | 下游为 JSONL 状态而非 SQLite | **待决**（结构差异） | `usageRollupCore`/`usageRollupStore` | 脏小时重算、版本升级重建、精确读一致 |
| C-08 | **tool_approvals 审计索引** | `stats/src/db.ts:172,447,2184`；`stats/src/parser.ts:159`；`stats/CHANGELOG.md:9` | 下游 `toolApprovalRecordsCore/Store` 存在但未进 stats 查询 | 中（数据在，仅索引/聚合） | 中 | 中 | 低 | 会话 custom entries | **待决** | 新增审批审计聚合（读 `toolApprovalRecords`） | 审批请求/结果跨会话查询、去重 |
| C-09 | **订阅用量窗口分析** | `stats/src/usage-windows.ts:72,125,177,198` | 下游仅 `recentTokenHistory`，无窗口利用率/推算 | 中（纯计算，需数据源） | 中 | 中 | 中（fleet/broker 无对应口径） | provider usage 上报 / `usage_history` | **待决** | 新增用量窗口分析（`usage_history` 等价源） | 利用率序列、窗口等效、降采样 |
| C-10 | **OTLP GenAI telemetry 导出** | `coding-agent/src/telemetry-export.ts:1-100`；`agent/src/telemetry.ts:1-80`；`telemetry-settings.ts` | 下游自有 `AiTurnTrace`/`observabilitySinks`，无 OTLP 导出 | 中（可加可选 exporter） | 中（企业观测） | 中 | 低（opt-in） | `@opentelemetry/*`；`OTEL_*` | **待决** | `AiTurnTrace`/`observabilitySinks` 增 OTLP sink | 未配置=no-op、span 属性、脱敏 |

**候选合计 10 项；建议立即搬运 4 项（C-01~C-04）；待决 6 项（C-05~C-10）。**

---

## 5. 纯计算 vs 产品口径

### 5.1 纯计算 / 存储（无产品口径争议，可先落地为可选字段）

| 项 | 为什么是纯计算 | 下游要不要「显示」 |
|---|---|---|
| C-01 AIU | 只做「有则存、非法/缺失→null、聚合 `SUM` 保 null」 | 展示与否另说，先保证数据不丢、不误记 0 |
| C-02 fork 去重 | 只做「复制前缀归父、按 `(entryId,timestamp)` 去重」 | 去重是正确性，不是展示口径 |
| C-03 缺价≠0 | 只做「缺价标 unknown、显式 0 标 free」 | 看板是否分列可后置 |
| C-04 agentType | 只做「按转录位置/事件标记分类并加维度」 | 是否在 UI 分栏另议 |

### 5.2 需产品口径 / 结构决策（标注待决）

| 项 | 待决点 |
|---|---|
| C-05 serviceTier/premium | 是否展示 premium 请求数与快车道成本；tier 采用“provider 实服”还是“会话设置”为权威 |
| C-06 dated/cttl 定价 | 是否引入按日期生效价目卡；是否与现有「北京时区峰谷（`petUsageCost`）」并存（禁止双轨计价） |
| C-07 rollup 触发式 | 是否把当前 JSONL 状态存储迁移到 DB 触发器机制 |
| C-08 tool_approvals 审计 | 是否把审批记录纳入 stats 查询面（隐私/展示范围） |
| C-09 订阅窗口 | 是否有 broker/fleet 概念；窗口推算口径（本地 vs 全队） |
| C-10 OTLP | 是否对外提供 OTLP 对接；采样与内容捕获默认值 |

---

## 6. 排序建议

1. **第一批（立即，纯数据正确性）**：C-02 → C-01 → C-03 → C-04。
   - 先 C-02（fork 去重，影响成本正确性，且下游 `forkSessionCore` 已具备落点）。
   - 再 C-01/C-03（AIU 与缺价语义同批，均围绕“未知≠0”）。
   - 最后 C-04（低风险维度，可与 C-01 同 PR）。
2. **第二批（待产品确认后）**：C-05 serviceTier 记录（低工作量）→ C-06 dated/cttl（需先冻结“禁用双轨”口径）→ C-08 审批索引。
3. **第三批（结构性/对外）**：C-07 rollup 机制重构 → C-09 订阅窗口 → C-10 OTLP。
4. **不搬运**：doctor（下游领先）、脱敏日志（已覆盖）、匿名统计（上游无默认采集）。

---

## 7. 风险与待决

### 7.1 风险

1. **双轨计价（中）**：下游 `petUsageCost` 已有北京时区峰谷（`petSettings.ts:193-199`），若再引入上游 UTC 峰窗/dated 卡会形成两套价格口径。C-06 必须明确唯一权威。
2. **fork 基线回退（中）**：下游 `SESSION_FILE_VERSION=1`；若加 `forkBaseline` 并回退旧版，父子可能重复计费（与 R5-06 §4 一致）。必须保持「可选字段 + 不重写」。
3. **AIU 误记 0（高）**：任何 `?? 0` 兜底都会把“未知 credits”记成免费；实现必须显式 null（`isValidAiuNano` 语义）。
4. **rollup 重建（低）**：C-07 若改机制，需保证历史可重建且版本升级原子化。
5. **OTLP 内容泄漏（低）**：C-10 默认不捕获 prompt/代码/token；沿用现有脱敏（`codeCli/redact.ts`、`credentialRedactionCore`）。
6. **审批/订阅数据隐私（中）**：C-08/C-09 涉及用户行为与账号利用率，展示与导出范围需产品确认。

### 7.2 待决

- **D-1** C-05 premium 展示口径（是否区分快车道成本）。
- **D-2** C-06 是否引入 dated rate cards，及与自研峰谷的取舍。
- **D-3** C-07 是否重构 rollup 为 DB 触发器机制。
- **D-4** C-08 审批记录是否纳入 stats 查询面。
- **D-5** C-09 是否存在 broker/fleet 口径；否则只做本地窗口。
- **D-6** C-10 是否提供 OTLP 对接及默认采样。

### 7.3 未确认（单列，需后续轮次核实）

1. 上游 `aiu` 是否仅对声明 `reports-aiu` 的 provider 产生（本文仅见 `catalog CHANGELOG 19.3.0` 与 `db.ts` 校验逻辑，未逐 provider 核实写入口径）。
2. 下游是否存在把上游 v3 会话 / OMP 用量导入自有 stats 的隐藏路径（R5-06 §7 待决 #2 仍未确认）。
3. 上游 `usage-windows` 的 `usage_history` 与下游账号体系是否等价（本文只读上游，未做映射验证）。

---

## 8. 结论

- 上游统计域在 19.2.1→19.4.0 的**实质新增**是 **AIU（`NULL≠0`）、fork/clone 成本去重、工具审批索引**，并伴随 rollup 版本升级与价格目录长上下文/分档增强。
- 下游统计子系统成熟（usage journal、rollup、成本归因/看板、价格目录、指标对账、Doctor），**doctor / 脱敏日志 / 上下文计量不再是搬运对象**。
- **10 项候选**中，**4 项纯计算/存储（AIU、fork 去重、缺价≠0、agentType）建议立即搬运**；**6 项需产品口径或结构决策**（serviceTier、dated/cttl、rollup 增量、审批索引、订阅窗口、OTLP）。
- **匿名统计 N/A**：上游无默认匿名采集，telemetry 为 OTLP opt-in。
- 落地硬约束：所有新增字段**可选、不迁移、不升 session 版本**；AIU 与成本未知一律 **null/unknown，禁止 `?? 0`**；计价不得与现有峰谷自研形成双轨。

---

*证据边界：本文件仅只读调查上游 `v19.4.0` 与下游 `vite` 现状，辅以既有 `phase11-r4-10`/`r5-06`/`r6-11` 结论；未运行 build/test/install，未修改业务代码、上游仓库或其他文档。*
