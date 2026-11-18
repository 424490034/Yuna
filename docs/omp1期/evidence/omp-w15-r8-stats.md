# 六期收口 B · R8 统计 worker / 看板验收证据

> 执行分支：`port/omp-w15-b`
> 基线提交：`93b86183f`
> 执行日期：2026-11-18
> 范围：统计重活 worker、看板刷新与停止、主线程不阻塞

## 1. 审计结论

ST5 已合并内容复核通过，无需重复实现：

| 能力 | 既有落点 | 审计结论 |
|---|---|---|
| 独立 worker 线程 | `statsQueryWorkerEntry.ts`、`statsQueryWorkerClient.ts`、`vite.config.ts` | 入口已单独构建到主进程产物同目录，客户端按 `__dirname` 拉起 |
| 缓存/单飞/停止/超时 | `statsQueryCore.ts` | 同键缓存、显式刷新、同作用域并发合并、停止立即结算、超时回退旧值 |
| 看板接线 | `chatRpc.ts` 的 `usageStats:costDashboard` / `usageStats:costDashboardStop` | 缓存键含数据版本、价目与峰值上下文；作用域停止已接通 |
| 前端无抖动 | `useCostDashboard.ts` | 请求序号防乱序、失败/超时保留上一份数据、关闭面板停止查询 |
| 可停止 | `runOnWorker` | 中止信号触发线程终止，不等待构建自然结束 |

真实缺口：既有证据只验证了注入执行器路径，未验证真实 worker 线程的启动、回传、主线程不阻塞与停止终止。本次补齐该验证能力。

## 2. 本次补齐

| 落点 | 说明 |
|---|---|
| `src/main/utils/aiRuntime/ide/stats/statsQueryWorkerClient.ts` | 新增测试用 worker 入口注入，真实线程测试可指定临时入口；生产默认解析逻辑不变 |
| `src/main/utils/aiRuntime/ide/stats/__tests__/statsQueryWorkerThread.test.ts` | 真实 worker 线程覆盖：结果回传、慢查询不阻塞事件循环、停止立即结算并终止挂起线程 |

## 3. 场景验收

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 线程内构建 | 查询经独立 worker 回传结果，状态为 fresh | 通过 |
| 不阻塞 UI | 慢查询执行期间主线程定时器先触发，查询随后完成 | 通过 |
| 可停止 | 挂起线程下 stopScope 立即返回 stopped，耗时小于 1s | 通过 |
| 缓存命中 | 同键第二次查询直接返回缓存 | 通过 |
| 显式刷新 | refresh 绕过缓存并覆盖旧值 | 通过 |
| 无刷新抖动 | 同作用域同键并发请求合并为一次执行 | 通过 |
| 失败回退 | 执行失败或超时优先回退旧缓存 | 通过 |

## 4. 验证命令与结果

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/stats --runInBand --forceExit
```

结果：15 套 / 90 用例通过。

```bash
pnpm exec eslint <本次改动文件>
pnpm run typecheck
pnpm run rules:check
```

结果：ESLint 无告警；类型检查通过；规范校验通过。

## 5. 残余说明

- worker 入口缺失或线程启动失败时仍回退同进程构建，保证看板可用；回退路径为同步构建，停止与超时只保证调用方立即拿到旧值，主线程计算会执行到结束。
- 生产打包后优先走独立 worker；入口产物已纳入主进程构建，路径与子代理 worker 同目录。
