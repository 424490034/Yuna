# 六期 C8 缓存/压缩端到端验收

> 执行分支：`port/omp-w7-main`
> 执行日期：2026-11-17
> 基线提交：`7752fbf9c`（本批起点）
> 数据来源：`docs/omp1期/evidence/omp-baseline-full.json`（2026-11-16 真实采集，commit `109feeee1`）
> 采集结果：`docs/omp1期/evidence/omp-c8-cache-compaction.json`
> 采集脚本：`pnpm run omp:c8`（`scripts/omp-c8/collect.ts`）

## 1. C1~C7 落地审计

| 任务 | 已有实现 | C8 覆盖方式 |
|---|---|---|
| C1 断点跨钩子保持 | `contextEntries/stablePrefix.ts`、`stablePrefixStats.ts`、`anthropicCacheCore.ts` 注入区锚位 | 步骤报告连续注入 1~3 条时校验最后一条真实 user 锚位不迁移；稳定前缀指纹与字节不变 |
| C2 snapcompact 分相 | `snapcompactReaderViewCore.ts`、`compactionPhaseCore.ts`（相位标记 + `yieldToEventLoop`） | 归档视图预检一次扫描；分相薄片执行采样事件循环 p95 |
| C3 压缩死路预闸与抑制 | `modelCompactionThresholdCore.ts`、`compactionGuardCore.ts` | 窗口档位阈值与小窗冷却抑制断言 |
| C4 摘要拒绝截断 | `handoffPipelineCore.ts`、摘要链既有拒绝逻辑 | 既有单测覆盖，C8 不重复采集 |
| C5 压缩模型选择 | `nativeCompactionCapability.ts`、远端契约核心 | 既有单测覆盖，C8 不重复采集 |
| C6 投机 lead 按窗口派生 | `speculationLeadCore.ts`、接线测试 | 既有单测覆盖，C8 不重复采集 |
| C7 上下文/缓存指标 | `contextReportCore.ts`、`usageStatsService.ts` | 用基线真实 wire 用量重建逐轮指标与聚合 |

## 2. S1 长任务缓存（真实基线数值重建）

| 指标 | 数值 | 基线核对 |
|---|---|---|
| 轮次 | 6 | 6 |
| inputTokens | 185223 | 一致 |
| cacheReadTokens | 147712 | 一致 |
| cacheWriteTokens | 0 | 一致 |
| 命中率 | 79.75% | 79.75% |
| 稳态命中率（warm 轮） | 91.93% | 91.93% |
| 稳定前缀命中 / 失效 | 6 / 0 | — |
| 稳定前缀指纹 | `fa75b07de59a7902a1dad06823f2048b` | 注入前后一致 |
| 注入锚位 | 最后真实 user 下标 10；注入 1~3 条均保留 | — |

结论：步骤报告注入只新增尾部断点，不改写稳定前缀；命中率与基线逐项一致。

## 3. S4 压缩（真实基线数值重建）

| 指标 | 数值 |
|---|---|
| inputTokens | 68463 |
| cacheReadTokens | 53888 |
| 命中率 | 78.71% |
| 压缩动作 | `summary` |
| 压缩前 / 后 | 68463 / 40056 tokens |
| 释放 token | 28407 |
| 压缩评估 / 触发 | 3 / 2 |
| 200k 窗口阈值 | 170000（tier=standard） |
| 100k 窗口阈值 | 75000（tier=small） |
| 归档视图 | text 线路，可读，文本块 1 |
| 事件循环 p95 | 6ms（8 个 4ms 薄片，相位 p95 4ms） |

结论：压缩前后账目自洽，小窗冷却与阈值档位生效，分相后事件循环 p95 远低于 20ms 目标。

## 4. 可重复采集

```bash
pnpm run omp:c8
pnpm exec jest ompCacheCompactionE2E.test.ts --runInBand --forceExit
```

- 采集脚本只读取已归档真实基线用量，不生成虚构数值。
- `generatedAt` 与运行时版本每次重写，便于区分采集批次。
- 事件循环 p95 为本机实测，不同机器会有波动。

## 5. 验证结果

| 命令 | 结果 |
|---|---|
| `pnpm exec jest ompCacheCompactionE2E.test.ts --runInBand --forceExit` | 1 套 / 6 用例通过 |
| `pnpm run omp:c8` | 退出码 0，证据写入 `omp-c8-cache-compaction.json` |

## 6. 残余风险

- S1/S4 的 wire 用量来自归档基线，而非本次重新发起真实模型请求；本批验证的是缓存/压缩核心与指标链路的端到端一致性。
- 事件循环 p95 依赖机器负载，CI 环境数值可能高于本机；测试阈值按 20ms 设定，与既有分相单测同口径。
