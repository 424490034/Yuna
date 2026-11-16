# 六期第二批并行实现记录（S4、T2、C3/C4、V1）

> 执行日期：2026-11-16
> 集成分支：`port/omp-phase6-7`
> 并行分支：`port/omp-w6-s4`、`port/omp-w6-t2`、`port/omp-w6-c`、`port/omp-w6-v`
> 上游基线：`887509b77e`

## 1. 范围

| 流 | 任务 | 交付 |
|---|---|---|
| S4 | 子代理 provider 钉住 | 继承上游 provider，跨 provider 显式失败/回退，同厂商账户池轮换放行 |
| T2 | 读投影截断 + 写回拒绝 | 截断读不可整文件回写，seen 只在完整可见时满足写回 |
| C3/C4 | 压缩死路与摘要截断 | 统一阈值源、发送侧冷却/告警去重、摘要与交接截断拒绝 |
| V1 | 429 零额度 | `x-ratelimit-limit: 0` 快速失败，不进入长退避，按策略轮换账户 |

本批未包含 W3/C1；C1 仍依赖 W3 的事件驱动唤醒。

## 2. 实现摘要

### S4 provider 钉住

- 新增 `subagentProviderPinCore`：以 `providerKey` 为键的归一、读写、解钉、兼容判定、回退决策与 worker 断言。
- `SubAgentTask` 与冷恢复记录保存 `providerPin`；创建、`resume_agent`、冷恢复、worker 路径均透传并校验。
- 派发前对按调用模型做 provider 相容校验；跨 provider/跨条目不再静默切换。
- 钉住不可用时优先显式告警回退到钉住模型；无法回退则任务显式失败，失败原因包含双方 provider。
- 同厂商账户池轮换保持可用；主轮解析链未改动。

### T2 读投影写回守卫

- `writeGuardCore` 按上游语义分类读投影末尾：完整、分页截断、列宽裁切、结构摘要。
- 列宽裁切与结构摘要任意长度拒绝回写；分页截断仅在可见载荷短于现文件时拒绝；新建文件放行。
- 补齐 `Showing lines/bytes/chars`、`More lines`、`Nln elided`、`Line N exceeds`、`output truncated at`、`First N of M lines`、`[outline]` 等标记。
- `ideReadFileCache` 增加 `complete` 维度：分页/截断读只登记已读，不满足整文件回写；同版本完整读可升级。
- IDE 原生 read、缓存命中、在途去重与本地 read 均按最终投影登记；原生 write 与本地 `write_file` 改用完整可见校验；edit 仍用当前版本已读校验。

### C3 压缩死路

- 发送路径阈值统一取档位解析结果，并与轮内 step 共用同一阈值源。
- 固定上下文死路告警按线程去重，日志与 UI 事件共用同一次登记；回到恢复带后重新武装。
- 小窗冷却接入发送前预闸，并与轮内触发共用最近压缩时刻；冷却优先于“上轮未降”消费，避免连环压缩。
- “上轮未降”保持一次性消费语义，不引入持久抑制。

### C4 摘要/交接截断

- `handoffPipelineCore` 增加完整性守卫：`finishReason=length` 或空正文拒绝构造压缩条目。
- 轮内压缩只接受完整 `lastSummary`；缺失即视为本轮无进展，禁止用原始条目拼接冒充摘要进入账本。
- 摘要生成、增量合并的既有长度截断拒绝路径补充真实入口回归。
- 新增 `resolveMidTurnCompactionSummary` 纯核心并接线。

### V1 零额度

- 新增 `getZeroRateLimitHeader`：识别 `x-ratelimit-limit*` 为 `0` 的响应头。
- 429 且零额度时归类为 `QUOTA_EXHAUSTED`，传输重试与建连重试均快速失败，不进入长退避。
- 错误消息写入零额度通知，保证流错误分类、持久化轮次与排障仍可识别。
- 账户轮换沿用既有 429 策略，轮转日志标记 `zero-allowance`；普通 429 分类与文案不变。

## 3. 验证结果

### 3.1 aiRuntime 全量回归

命令：`npx jest src/main/utils/aiRuntime --runInBand --forceExit`

- 测试套件：1292 passed、3 skipped / 1292 of 1295
- 用例：13484 passed、14 skipped / 13498
- 上一批偶发的 `securityScanRunner` 与 `resilientDownload` 本批全量回归均通过。

### 3.2 门禁

| 项目 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| 改动文件 `npx eslint` | 通过，0 error |
| `pnpm run rules:check` | 通过，注释溯源 10635 文件无违规 |

## 4. 残余风险

- S4：`providerKey` 为账户级运行时键；跨账户仅凭同 `vendorId` 放行轮换。team/cleanse 等其他 `buildIdeToolSet` 调用方未传上游钉住，保持原行为。
- T2：IDE 原生 read 投影由外部 worker 产出，本仓只做 side guard；无 marker 的静默截断仍不可识别。行级 hashline seen 仍由 worker 持有，本仓仅做文件级完整可见门禁。
- C3/C4：`buildHandoffCompactionEntry` 当前仍无生产调用路径，本次作为受守边界补齐；原生/远端压缩无统一 `stopReason` 信号。
- V1：仅识别精确 `0` 的限额头；非原生 SDK 传输若未暴露响应头，零额度识别依赖错误消息通知。

## 5. 下一步

- 第三批建议：W3 事件驱动唤醒 → C1 缓存断点跨钩子；BR1 浏览器快速读截止；T3/T5；U1/U2。
- 需要补真实链路证据：S4 provider 钉住、T2 截断写回、C3/C4 压缩行为、V1 零额度账户轮换。
