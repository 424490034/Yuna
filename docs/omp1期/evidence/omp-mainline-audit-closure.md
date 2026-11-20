# 六期主线审计缺口收口（S6/S10/W3/W6/BR4/BR7）

> 执行分支：`port/omp-fix-main`
> 基线提交：`0feffc90e`
> 执行日期：2026-11-18
> 环境：Windows 11，Node v24.13.0，pnpm 10.28.2，本机 Chrome 157（真实浏览器验收）

## 1. 结论

| 缺口 | 完成 | 真实链路 | 关键数值 |
|---|---|---|---|
| S6 | 完成 | 真实池对象 + 100 次 spawn/cancel 压测 | created=21，reused=79，复用率 0.790，activeLeases=0，queued=0 |
| S10 | 完成 | 真实 worker 线程 + 真实流式 provider | 2 层 4 任务全部完成，input=230，output=438，真实归集成本（测试单价）=0.000668 |
| W3 | 完成 | 真实注册表结算事件 + 真实等待内核 | 结算→wait 返回 p50=0.0264ms，p95=0.0512ms，max=0.2383ms |
| W6 | 完成 | TaskWait 超时改走统一等待文案 | 含 subject/elapsed/rung/下一次窗口建议；状态报告不含内部 task id，中英文均校验 |
| BR4 | 完成 | 控制通道 mock 100 次开关/取消/重启 + 真实 Chromium CDP 关闭空白页 | mock 压测孤儿/待回执/窗口绑定全 0；Relay 陈旧空白标签真实关闭并重新探活归零 |
| BR7 | 完成 | 真实 Playwright + 本机 Chrome + 本地 HTTP 页面（opt-in） | 截图 129ms、快照 6ms；卡死页断言 6s 内快速失败 |

## 2. S6 worker 池指标与 100 次压测

实现：`subagentWorkerPoolCore.ts` 新增 `activeLeases`、`queuedAcquires`、`queueWaitMsTotal/Max`、`leaseWaitMsTotal/Max`、`reused`、`reuseRate`、`idleReclaimed`、`healthFailures`；宿主与渲染侧统计类型同步补齐。

验证命令：

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/subagents/worker/subagentWorkerPoolCore.test.ts --runInBand --forceExit
```

结果：15 用例通过。压测输出：

```text
[S6] 100 次 spawn/cancel：created=21 reused=79 reuseRate=0.790 queuedAcquires=0 queueWaitMsTotal=0 queueWaitMsMax=0 leaseWaitMsTotal=1 leaseWaitMsMax=1 idleReclaimed=0 healthFailures=0 activeLeases=0
[S6] 排队实测：queuedAcquires=1 queueWaitMsTotal=43 queueWaitMsMax=43 leaseWaitMsTotal=43 leaseWaitMsMax=43
[S6] 健康/回收：healthFailures=1 idleReclaimed=2
```

断言覆盖：每轮 `busy+idle=workers`、`queued=0`、`activeLeases=0`；最终 `reused>0`、`reuseRate∈(0,1]`；排队时长、健康失败与空闲回收均可读。

## 3. S10 真实 worker + 真实流式 provider

实现与用例：`subagentRealWorkerProvider.e2e.test.ts`。

- 使用 esbuild 打包生产 worker 入口，经 `node:worker_threads` 启动真实 worker；
- provider 配置在运行时从本机调试 userData 的 `yuanx-providers.json` 或 `YUNA_S10_MODEL_CONFIG_FILE` 读取，仓库不保存密钥；
- 覆盖 2 层扇出（父步骤内部再派发 2 个真实子任务）、真实用量归集、取消传播、并发冷复活去重。

执行命令（本机已配置模型）：

```bash
YUNA_S10_REAL=1 YUNA_S10_MODEL=deepseek-v4.1-flash \
pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/subagentRealWorkerProvider.e2e.test.ts --runInBand --forceExit
```

结果：3 用例通过。

| 场景 | 实测 |
|---|---|
| 2 层扇出 | 4 个任务全部 completed；非末步进度报告 1 条；断点进度 2/2 |
| 真实用量 | input=230，output=438，cacheRead=0；归属一致性校验通过；按测试单价 1 USD/1M 归集成本 0.000668 |
| 取消 | 中止在 309ms 内传播到在途流，租约归还后 `activeLeases=0` |
| 冷复活 | 并发 2 次唤醒只执行 1 次真实轮次，任务 completed |

说明：归集成本使用测试单价验证口径，不代表供应商真实账单；provider 为 `996-ai / deepseek-v4.1-flash`，未记录任何密钥。

## 4. W3 结算到 wait 返回 p95

用例：`waitKernelWake.p95.test.ts`，真实子代理注册表结算事件 + 真实 `runWaitKernel` 订阅，高精度单调时钟测量 50 次。

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/waitKernelWake.p95.test.ts --runInBand --forceExit
```

结果：

```text
[W3] 结算→wait 返回延迟：p50=0.0264ms p95=0.0512ms max=0.2383ms samples=50
```

结论：p95 远低于 200ms 目标；每次只上报一次结算 id。

## 5. W6 TaskWait 超时文案

实现：`wait_agent` 超时改用等待内核返回文案，统一包含 subject、elapsed、rung、下一次窗口与再次调用建议；等待对象使用 `the sub-agent task` / `N sub-agent tasks`。完整输出中的运行/等待输入/失败/停止状态行统一经 `formatSubagentWaitStatusLine` 生成，不携带内部 task id；完成任务仅保留结果内容与必要的 `agent://` 全量结果指针。

验证：`waitKernelCore.test.ts` 校验中英文超时文案包含 subject/elapsed/rung/建议且不匹配内部 id 形态；`subagentWaitCore.test.ts` 校验状态报告行不含内部 id 且保留状态语义。

## 6. BR4 孤儿回收与 Relay 陈旧空白标签

控制通道用例：`browserControl.e2e.test.ts`（渲染层为脚本化替身，**不是真实浏览器**）。

- 该项证据仅证明控制通道与指标语义，对外表述统一为“控制通道 mock 压测”，不与真实浏览器 100 次并列；
- 100 次 `navigate → closeTab`：打开 100、关闭 100，`staleTargets/unresponsiveTargets/pendingCommands/windowBindings` 全 0；
- 100 次“读取挂起 → 取消 → 重启”：每次取消立即 `window-destroyed`，重启后 `getActiveTab` 成功，待回执与绑定全 0；
- stale blank：读取挂起 + 独立探针无响应 + 目标为 `about:blank` 时标记 stale，普通命令直接 `stale-target` 失败，`reload` 清除标记并恢复，孤儿归零。

真实 Relay 关闭用例：`browserRelayReclaim.real.e2e.test.ts`（opt-in，设置 `YUAN_OMP_BROWSER_REAL_ACCEPT=1`，无环境时显式 skip）。

- 启动本机 Chromium 的独立 CDP 端点（随机空闲端口，避免占用 9224）；
- 状态链路探测 `about:blank` 陈旧标签，经浏览器级 WebSocket 发送 `Target.closeTarget` 真实关闭，再重新探活；
- 结果：`staleBlankReclaimedTabCount≥1`，关闭后列表无空白页，二次查询 `staleBlankTabCount` 与 `staleBlankReclaimedTabCount` 均为空。

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/browser/__tests__/browserControl.e2e.test.ts --runInBand --forceExit
YUAN_OMP_BROWSER_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/browser/__tests__/browserRelayReclaim.real.e2e.test.ts --runInBand --forceExit
```

结果：控制通道 mock 6 用例通过 + Relay 真实关闭 1 用例通过（共 7）；未设置开关时 Relay 用例显式 skip。

## 7. BR7 真实 Playwright 浏览器验收

用例：`playwrightTool.real.e2e.test.ts`（opt-in，设置 `YUAN_OMP_BROWSER_REAL_ACCEPT=1`，无环境时显式 skip；开关开启但 CDP 未就绪时直接失败）。

- 启动本机 Chrome 的独立 CDP 端点，`playwright-core` 建立真实连接；
- 本地 HTTP 页面提供标题、按钮与可交互区域；
- 工具上下文注入真实 `Page`，不 mock `playwrightPageResolver` / `browserEnsure`，不使用 FakePage；
- 覆盖截图缩放 2400×1200→2000×1000、点击/拖拽坐标映射、快照标题与 heading、真实卡死页快速失败。

```bash
YUAN_OMP_BROWSER_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/browser/__tests__/playwrightTool.real.e2e.test.ts --runInBand --forceExit
```

结果：2 用例通过。

```text
[BR7] 真实页面延迟：screenshot=129ms snapshot=6ms
```

卡死页：页面脚本冻结渲染线程后，独立探针判定 `unresponsive`，用例断言 6s 内返回 reload/navigate 恢复指引。

## 8. 验证命令汇总

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/subagents/worker/subagentWorkerPoolCore.test.ts --runInBand --forceExit
pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/waitKernelCore.test.ts src/main/utils/aiRuntime/ide/chat/__tests__/waitKernelWake.p95.test.ts --runInBand --forceExit
pnpm exec jest src/main/utils/aiRuntime/ide/browser/__tests__/browserControl.e2e.test.ts --runInBand --forceExit
YUAN_OMP_BROWSER_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/browser/__tests__/browserRelayReclaim.real.e2e.test.ts src/main/utils/aiRuntime/ide/browser/__tests__/playwrightTool.real.e2e.test.ts --runInBand --forceExit
YUNA_S10_REAL=1 YUNA_S10_MODEL=deepseek-v4.1-flash pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/subagentRealWorkerProvider.e2e.test.ts --runInBand --forceExit
```

## 9. 残余风险

- S10 真实链路依赖本机已配置 provider 与网络；CI 默认跳过，需显式设置 `YUNA_S10_REAL=1` 与可用的调试 userData 配置。
- S10 归集成本使用测试单价验证归集与一致性，不是供应商真实计费。
- BR4 控制通道 100 次压测使用脚本化渲染层，只证明控制通道语义，不代表真实浏览器行为；真实部分仅 Relay 关闭空白页。
- BR4 Relay 与 BR7 真实浏览器用例均为 opt-in（`YUAN_OMP_BROWSER_REAL_ACCEPT=1`）且依赖本机 Chromium；未开启或缺失时显式 skip，不使用假页面替代，也不空跑计通过。
