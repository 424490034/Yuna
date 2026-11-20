# 六期 WS-ST 第二批（ST4~ST6）验收证据

> 执行分支：`port/omp-w14-st`
> 基线提交：`40a07ea41`
> 执行日期：2026-11-18
> 范围：会话删除统计清理、重活统计 worker/看板、主轮/子代理/后台统计一致性

## 1. 实现落点

| 任务 | 落点 | 说明 |
|---|---|---|
| ST4 | `src/main/utils/aiRuntime/ide/stats/sessionStatsPurgeCore.ts` | 按线程移除用量事件；子代理/后台/团队事件随父线程一并移除；受影响小时去重标脏 |
| ST4 | `src/main/utils/aiRuntime/ide/chat/usageStatsService.ts` | `purgeThreadUsage`：事件移除后同步落盘并重建 rollup，无命中不写盘 |
| ST4 | `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts` | `threads:delete` 真实接线：JSONL 删除成功后才清统计；失败保留；按线程 id 清理，不读取已删文件 |
| ST5 | `src/main/utils/aiRuntime/ide/stats/statsQueryCore.ts` | 缓存/单飞/停止/超时内核：同键命中、同作用域并发合并、停止与超时立即结算 |
| ST5 | `src/main/utils/aiRuntime/ide/stats/statsQueryWorkerEntry.ts`、`statsQueryWorkerClient.ts`、`discoveredPricingRegistry.ts` | 独立 worker 线程构建消耗统计；下发主进程发现单价快照保证计价一致；入口缺失/线程失败回退同进程；按 scope 停止 |
| ST5 | `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts` | `usageStats:costDashboard` 改走 worker 客户端；新增 `usageStats:costDashboardStop`；缓存键含数据版本/价目/峰值上下文 |
| ST5 | `src/renderer/packages/ide/src/features/yuna/hooks/useCostDashboard.ts` | 请求序号防乱序覆盖；失败/超时保留上一份数据；关闭面板停止慢查询；刷新按钮绕过缓存 |
| ST6 | `src/main/utils/aiRuntime/ide/stats/metricsAuditCore.ts`、`metricsAuditChecks.ts` | 互斥拆分主轮/子代理/团队/后台/预热/失败/副调用；摘要补团队/后台/副调用计数 |
| ST6 | `src/main/utils/aiRuntime/ide/stats/__tests__/statsConsistency.test.ts` | 核对拆分 ↔ 用途分组 ↔ 成本看板 ↔ 会话缓存指标四路对账 |

## 2. 场景覆盖

### ST4 会话删除清理

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 成功删除 | JSONL 删除成功后清理该线程主轮/子代理/后台事件，其他线程保留 | 通过 |
| 失败保留 | JSONL 删除失败时不触发统计清理，事件与会话文件都在 | 通过 |
| 顺序 | history（JSONL）→ stats（事件）→ rollup（脏小时重建） | 通过 |
| 无残留 | 清理后按剩余事件重建小时 rollup，范围读不再包含被删线程 | 通过 |
| Blob 竞态 | 清理按线程 id 执行，不读取即将删除的 JSONL；与 blob 回收互不依赖 | 通过 |

### ST5 重活 worker / 看板

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 缓存命中 | 同缓存键第二次查询直接返回，不重复构建 | 通过 |
| 显式刷新 | `refresh=true` 绕过缓存并覆盖旧值 | 通过 |
| 无刷新抖动 | 同 scope+键并发请求合并为一次执行 | 通过 |
| 停止即返回 | `stopScope` 立即结算在途查询，有旧缓存回退 stale | 通过 |
| 超时可答 | 超时优先回退旧缓存；无缓存返回 timeout | 通过 |
| 失败回退 | 执行失败回退旧缓存，无缓存返回 error | 通过 |
| 看板保留 | 前端收到失败/超时/停止时不清空上一份数据；乱序响应被序号丢弃 | 通过 |

### ST6 统计一致性

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 核对拆分 | 主轮 2 / 子代理 1 / 后台 1 / 团队 1 / 预热 1 / 失败 1 / 步骤+标题 2 与用途分组逐类对齐 | 通过 |
| 成本对账 | 成本看板按归类行数/token 与用途分组完全一致（input 四腿还原） | 通过 |
| 缓存指标 | 会话缓存指标主轮/子代理/后台/团队计数与核对摘要一致，后台不重复计入子代理 | 通过 |
| 归类优先级 | 带子代理用途的后台事件只入后台 | 通过 |

## 3. 验证命令与结果

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/stats \
  src/main/utils/aiRuntime/ide/chat/usageStatsService.test.ts \
  src/main/utils/aiRuntime/ide/chat/usageStatsService.purge.test.ts \
  src/main/utils/aiRuntime/ide/chat/usageStatsService.push.test.ts \
  src/main/utils/aiRuntime/ide/chat/usageStatsService.range.test.ts \
  src/main/utils/nodeServer/server/ideAsync/__tests__/threadsDeleteStatsPurge.test.ts \
  src/main/utils/nodeServer/server/ideAsync/__tests__/threadsPinnedWiring.test.ts \
  src/renderer/packages/ide/src/features/yuna/components/settings/cost/__tests__ \
  src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useCostDashboard.behavior.test.tsx \
  --runInBand --forceExit
```

结果：23 套 / 119 用例通过。

```bash
pnpm run typecheck
pnpm run rules:check
pnpm exec eslint <本次改动文件>
```

结果：类型检查通过；规范校验通过；改动文件 ESLint 无告警（`vite.config.ts` 命中仓库忽略规则，未纳入 ESLint）。

## 4. 未做真机项与残余风险

- 本环境未启动真实 Electron 应用核对 worker 线程产物：新增 `statsQueryWorkerEntry` 已加入主进程构建入口，测试环境因入口产物缺失走同进程回退路径；生产打包后应优先走独立 worker，入口缺失或线程启动失败会自动回退同进程。
- worker 内先完成本线程目录水合，再注册主进程下发的发现单价快照；未下发的目录字段（如仅主进程可见的新发现项）不在 worker 内二次推断。回退同进程时构建不可抢占中止，停止/超时只保证调用方立即拿到旧值，主线程计算仍会执行到结束。
- `threadsDeleteOrder.test.ts` 中「回收独占 blob」用例在本基线单独运行即超时（已用 `git stash` 回退本次改动复跑确认），与本批改动无关，未在本批修复。
- 统计清理按线程 id 归属；无 `threadId` 的历史事件无法判定归属，保持不删除。
- rollup 为小时聚合，不保存逐会话行；删除后通过脏小时重建从剩余事件还原，重建窗口依赖保留期内的事件仍在账本中。
## 4. ST1 缺口补齐（port/omp-fix-misc）

- step 真实生产者：TaskCreate 步骤图派生任务标记 usagePurpose='step'，子代理轮遥测/归因/成本闸按 step:<taskId>#round-<n> 入账。
- title：titleUsageCore.recordTitleUsageOnce（purpose=title）。
- background：keepAlive 子代理事件携带 background: true。
- 测试：subagentUsagePurposeCore.test.ts、subagentUsageDedupeWiring.test.ts；详见 omp-fix-misc-closeout.md §6。
