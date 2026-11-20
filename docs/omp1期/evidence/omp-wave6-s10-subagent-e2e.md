# 六期 S10 子代理端到端验收

> 执行分支：`port/omp-w7-main`
> 执行日期：2026-11-17
> 基线提交：`7752fbf9c`（本批起点）
> 验收用例：`src/main/utils/aiRuntime/ide/chat/__tests__/subagentFanoutE2E.test.ts`
> 验证方式：真实子代理注册表状态机 + 真实步骤调度器 + 真实步骤报告收件箱 + 真实冷恢复服务 + 真实成本闸/归因核心；仅 provider 流式边界由注入 dispatch 替代，主链路未 mock。

## 1. 场景覆盖

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 2 层扇出 | 步骤图父任务内部再派发 2 个子代理；父子共 4 个任务全部 completed | 通过 |
| 步骤报告 | 非末步投递 1 条进度报告，末步交付物作为最终结果不重复投递 | 通过 |
| 断点续跑进度 | 发送进度最终为 2/2（覆盖两步） | 通过 |
| 完成通知去重 | 首次投递 `queue-spawner`，标记后再次结算为 `already-delivered`；等待者消费的结果不重复投递 | 通过 |
| 取消 | 外部中止传播到在途子任务，步骤全部 `canceled`，不伪造失败报告 | 通过 |
| 无孤儿 worker | 线程取消后无 `running`/`waiting_input` 任务 | 通过 |
| 复活 | 冷恢复按记录重派，并发唤醒共享在途，只产生 1 个新任务并 completed | 通过 |
| 成本归集 | 主轮 + 第一层 + 第二层按父线程累计 2.5 美元；重复 usageKey 被跳过 | 通过 |
| 用途拆分 | 归因 `turn=1`、`subagent=1.5`，一致性校验通过 | 通过 |

## 2. 指标落档

| 指标 | 数值 |
|---|---|
| 扇出层数 | 2 |
| 任务总数（父子） | 4 |
| 终态 completed | 4 |
| 非末步进度报告 | 1 |
| 取消后 running/waiting 任务 | 0 |
| 复活实例数（并发 2 次唤醒） | 1 |
| 父会话累计成本 | 2.5 USD |
| 重复 usage 跳过 | 1 次 |
| 取消后伪造失败报告 | 0 |

## 3. 验证命令与结果

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/subagentFanoutE2E.test.ts --runInBand --forceExit
```

结果：1 套 / 5 用例通过。

```bash
pnpm exec jest subagentFanoutE2E.test.ts ompCacheCompactionE2E.test.ts --runInBand --forceExit
```

结果：2 套 / 11 用例通过。

> 真实 worker + 真实流式 provider 补测见 [omp-mainline-audit-closure.md](./omp-mainline-audit-closure.md) §3；本文的 provider 注入路径保留为状态机回归用例。

## 4. 残余风险

- provider 真实流式响应、worker 线程放置与账户池轮换未在本用例中启动；这些路径由既有 worker/provider 单测覆盖，S10 聚焦任务状态机与事件链。
- 取消用例使用注入的中止信号模拟用户取消，未走真实渲染层按钮链路。
- 成本断言使用注入价目（1 USD / 1M token）验证归集与去重语义，不代表真实模型价格。
