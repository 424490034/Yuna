# 六期 WS-AP 第二批（AP4~AP7）验收证据

> 执行分支：`port/omp-w12-ap`
> 基线提交：`7281da430`
> 执行日期：2026-11-17
> 范围：ACP 子代理成本/usage、后台结果跨 prompt 投递、Headless（MDXP）任务/事件语义、整批验收

## 1. 实现落点

| 任务 | 落点 | 说明 |
|---|---|---|
| AP4 | `src/main/utils/codeCliAcp/acpUsageCostCore.ts`、`service.ts`、`normalize.ts`、`src/shared/types/codeCliAcp.ts` | usage_update 解析 token 分腿与累计成本；回合末按增量入账；累计快照重放/重启不重复；真实子代理事件过滤与父子重合去重；快照落盘回读 |
| AP4 | `src/main/utils/nodeServer/server/ai/codeCliAcp.ts`、`src/main/utils/nodeServer/server/ideAsync/chatRpc.ts` | 子代理成本读取（purpose=subagent）、usageStats 入账、`codeCliAcpUsage` 持久化与删除联动、`state-snapshot.usage` 回读 |
| AP5 | `src/main/utils/aiRuntime/ide/chat/ideAsyncJobs.ts`、`asyncResultMessage.ts`、`ideChatService.ts` | 外部宿主线程空闲时后台结果暂存；下一条 prompt 合并；取走即清空；失败回送；不启动隐形轮 |
| AP5 | `src/main/utils/nodeServer/server/ai/codeCliAcp.ts`、`src/main/utils/codeCliAcp/acpDeferredPromptCore.ts` | ACP 下一条 prompt 前置合并暂存结果并落可见卡片；同 jobId 卡片去重 |
| AP5 | `src/main/utils/nodeServer/server/channels/ChannelTurnRunner.ts`、`channelTurnRunnerDefaults.ts` | 渠道线程标记为外部宿主，回合结束后的结果进入下一轮 |
| AP6 | `src/server/mdxp/constants.ts`、`handlers.ts`、`sse.ts`、`src/server/index.ts` | 新增 `task/cancel` 回执；`$/task/cancelled` 事件；`taskCancel` 能力声明；关闭时结束全部 SSE 流 |
| AP7 | 本文件 | 真实链路测试命令与结果 |

## 2. 场景覆盖

### AP4 ACP 成本/usage

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 富形状解析 | `used/size` 与 `inputTokens/outputTokens/cachedReadTokens/cachedWriteTokens/cost` 同时解析 | 通过 |
| 回合末增量 | 两轮累计值只记增量；同快照重放不重复入账 | 通过 |
| 会话重置 | 计数回落按回落值整体入账 | 通过 |
| 子代理树 | `kind=main` 与主会话直属 `advisor` 不计入；同 usageKey/同签名只计一次 | 通过 |
| 父子重合 | 子代理事件与父会话轮同签名时记 overlap，父报告扣除后不重复计费 | 通过 |
| 重载恢复 | 重启后按持久化快照补基线，同值快照不重复计历史成本 | 通过 |
| 回读 | `state-snapshot.usage` 返回合并成本；`codeCliAcpUsage` 删除会话时清理 | 通过 |
| 下发合并 | usage_update 下发成本 = 父自身 + 子代理树（重合只计一次） | 通过 |

### AP5 后台结果跨 prompt 投递

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 外部宿主空闲 | 结果暂存，不调用后续轮派发（不开隐形轮） | 通过 |
| 客户端 prompt 在途 | 内置线程折入当前轮（不自动开轮） | 通过 |
| 下一条 prompt 合并 | ACP 处理层把暂存文本前置合并到新 prompt 块 | 通过 |
| 终端域链路 | 终端 ACP prompt 同样合并暂存结果，失败回送 | 通过 |
| 前台可见 | 合并时落可见卡片，同 jobId 重复落库被去重 | 通过 |
| 恰好一次 | 取走即清空；再次取返回空；失败回送后下一轮重试 | 通过 |
| 原有路径不变 | 未声明外部宿主的线程仍走既有后续轮派发 | 通过 |

### AP6 Headless（MDXP）生命周期/事件

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 取消回执 | `task/cancel` 对活动任务返回 `{ok,taskId,cancelled,previousStatus}` 并调用取消 | 通过 |
| 缺失任务 | 404 → JSON-RPC `ResourceUnavailable`，不触发取消 | 通过 |
| 能力一致 | `yuna/initialize` 声明 `taskCancel=true` | 通过 |
| 事件一致 | 进行中任务消失后 SSE 推送一次 `$/task/cancelled` | 通过 |
| 无悬挂连接 | `closeMdxpEventStreams()` 结束全部事件流，服务可正常退出 | 通过 |

## 3. 验证命令与结果

```bash
pnpm exec jest src/main/utils/codeCliAcp src/main/utils/aiRuntime/ide/chat/__tests__/asyncDeferredDelivery.test.ts src/main/utils/nodeServer/server/ai/__tests__/codeCliAcp.test.ts src/server/__tests__/mdxp.test.ts src/server/__tests__/mdxpEvents.test.ts src/main/utils/nodeServer/server/ideAsync/__tests__/acpSessionDelete.test.ts src/main/utils/nodeServer/server/ideAsync/__tests__/acpDeferredAside.test.ts --runInBand --forceExit
```

结果：42 套 / 316 用例通过。

```bash
pnpm run typecheck
pnpm run rules:check
pnpm exec eslint <本次改动文件>
```

结果：类型检查通过；规范校验通过；改动文件 ESLint 无告警。

## 4. 未做真机项与残余风险

- 本文件 AP4~AP6 的 ACP 连接层使用真实 `CodeCliAcpService` + 真实用量/归因/持久化核心，连接层用注入连接桩替代进程 IO；真实 CLI 的 `usage_update` 富形状与 `cost` 字段是否有值取决于 CLI 实现，未做逐家实测。
- AP7 已在后续 `omp-fix-qha` 轮次用真实 `opencode acp` 完成 `initialize`/`session/new`/`prompt`/`session/close`（`opencode 1.19.4`），详见 `omp-fix-qha.md` 第 7 节；本文件第 4 节不再代表 AP7 现状。
- Headless 使用真实 HTTP 服务、真实 MDXP 路由与 SSE，下载核心为注入替身；未连接真实 aria2 引擎，未验证真实种子取消后的磁盘文件状态。
- ACP 子代理事件来源为 usageStats 中 `purpose=subagent` 的真实历史数据；当前 ACP 外部 CLI 自身内部子代理若未上报为独立用量事件，只能依赖 CLI 汇总的 `cost`，该项属外部宿主能力差异。
- 后台结果暂存为进程内状态；进程退出时未消费的暂存结果依赖任务日志与下一条 prompt 的重新合并，未新增跨进程持久化队列。
