# Wave 1 · 运行时门（进程级暂停门）证据

> 变更：`2026-10-21-ide-kernel-runtime-phase1`｜Wave 1（T1.1 ~ T1.4）
> 设计依据：`docs/omp1期/05-进程级暂停门.md`（D1 ~ D5）、`design.md` §1 Wave 1 对照基线表
> 搬运口径：**对等开发**（语义对齐外部成熟运行时的暂停门设计：幂等 pause、resume 返回时长、
> 两处动作边界驻留、abort 独立解锁、暂停期排队不注入）；仅本仓特有的「驻留计数」为附加字段。

---

## 1. 交付物

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/main/utils/aiRuntime/core/pause/agentPauseGate.ts` | 185 | 门核心：pause/resume/paused/pausedAt/订阅/驻留等待/驻留计数 |
| `src/main/utils/aiRuntime/core/pause/pauseAbortRelease.ts` | 47 | 独立解锁：门释放与单运行 abort 的竞速结算（abort 不解除全局门） |
| `src/main/utils/aiRuntime/core/pause/pauseBoundary.ts` | 96 | 边界驻留：模型调用前 / 工具启动前；工具集包装（外层，不占调度槽位） |
| `src/main/utils/aiRuntime/core/pause/pauseQueueSemantics.ts` | 62 | 排队语义：暂停期 steer 保持排队、恢复后按入队序投递 |
| `src/main/utils/nodeServer/server/ideAsync/chatPauseRpc.ts` | 84 | RPC 动作承载：pause / resume / pauseStatus |
| `src/main/utils/aiRuntime/core/pause/__tests__/agentPauseGate.test.ts` | 185 | 门核心单测（15 例） |
| `src/main/utils/aiRuntime/core/pause/__tests__/pauseBoundary.test.ts` | 155 | 边界驻留与排队语义单测（12 例） |
| `src/main/utils/nodeServer/server/ideAsync/__tests__/chatPauseRpc.test.ts` | 90 | RPC 动作单测（7 例） |

接线点（`src/main/utils/aiRuntime/ide/chat/ideChatService.ts`）：

| 接入点 | 位置 | 语义 |
|---|---|---|
| 模型调用前驻留 | `prepareStep` 函数体首行（早于 steer 出队） | 驻留期间 steer 不被取出 → 保持排队 |
| 工具启动前驻留 | `sendTools` → `pauseAwareTools`（`wrapToolSetWithPauseBoundary`） | 包装在并发调度器外层，驻留不占 shared 槽位 |
| 子代理模型调用前驻留 | 子代理 `prepareStep` 组合（`buildSubagentBudgetPrepareStep` 外层） | 子代理与主会话共用同一门 |
| 子代理工具启动前驻留 | 子代理工具集包装（子代理自身 controller） | abort 只解锁自身驻留 |

---

## 2. 逐任务对照检查（C1 ~ C7）

### T1.1 进程级暂停门核心

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | `pause()` 由宿主显式驱动；已暂停时返回 `false` 且不计数、不刷新 `pausedAt` |
| C2 | 输入输出口径一致 | ✓ | `pause()→boolean`、`resume()→number \| undefined`（毫秒）、`paused→boolean`、`pausedAt→number \| undefined`；附加 `activeHolds`/`listHolds()` 为本仓 UI 需求（`pauseStatus` 需展示驻留数），不改变既有字段口径 |
| C3 | 边界与失败语义一致 | ✓ | 监听者异常被吞（不破门）；恢复与「同刻再暂停」竞态时等待者**重新驻留**不穿透；abort 先到则本次等待立即解除且全局门保持暂停 |
| C4 | 持久化形态一致 | ✓ | 门状态为进程内存态（参考实现同款，无持久化、无超时、无自动恢复） |
| C5 | 与本仓既有模块无重复实现 | ✓ | 既有 `abortIdeChat`（单轮强制中止）、`agentInteractionCore`（审批/提问门）、`steeringInterruptCore`（steer 竞速）语义未改；新增能力仅在两个动作边界插入等待 |
| C6 | 非公开资产等效实现 | ✓ | 参考实现为公开设计语义，按行为口径对等开发，未复制任何非公开资产 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：首次/重复 pause、resume 时长、未暂停 resume、订阅通知/退订/监听者抛错、未暂停驻留零等待、驻留计数、恢复再暂停竞态、abort 独立解锁、abort 一个运行不影响其它、已中止信号进入驻留 |

### T1.2 动作边界驻留接入

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 仅两处边界：模型调用前（`prepareStep` 首行）、工具启动前（`execute` 包装） |
| C2 | 输入输出口径一致 | ✓ | 驻留返回 `void`；边界类型 `model-call` / `tool-start` 记入驻留明细 |
| C3 | 边界与失败语义一致 | ✓ | 在途流与已启动工具**不打断**（暂停不 abort/kill）；驻留期间不发起新模型调用与新工具 |
| C4 | 持久化形态一致 | ✓ | 无落库；驻留态为进程内存态 |
| C5 | 融合点无重复实现 | ✓ | 复用既有 `toolConcurrencyScheduler` 包装范式（只替换 `execute`），暂停包装置于其**外层**避免占用 shared 槽位 |
| C6 | 非公开资产等效实现 | ✓ | 不涉及 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：未暂停零等待、暂停中模型边界驻留、暂停中工具边界驻留、abort 解除工具边界驻留且门保持暂停、暂停期间工具 `execute` 不启动、恢复后执行、无 `execute` 条目原样保留、包装不改原对象 |

### T1.3 独立解锁与排队语义

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | abort 触发「唤醒本次驻留」；暂停期新 steer 保持排队 |
| C2 | 输入输出口径一致 | ✓ | 释放来源枚举 `resumed` / `aborted`；排队条目以单调 `sequence` 排序 |
| C3 | 边界与失败语义一致 | ✓ | abort **不解除全局门**（其它运行仍冻结）；恢复后按入队顺序投递（FIFO） |
| C4 | 持久化形态一致 | ✓ | 复用既有 `ideAsyncJobs` 队列（`followUpQueue`），未新建并行队列体系 |
| C5 | 融合点无重复实现 | ✓ | 排队语义落在既有 `takeSteerFollowUp`（出队）之前；派发泵的 FIFO 与队首重校验沿用既有实现 |
| C6 | 非公开资产等效实现 | ✓ | 不涉及 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：暂停中暂缓投递、恢复后按序投递、跳过暂停期已消费条目、abort 一个运行不影响其它运行驻留 |

### T1.4 RPC 暴露

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 三个动作 `chat:pause` / `chat:resume` / `chat:pauseStatus`，沿用既有 IDE 会话 RPC 动作分发（`chatRpc` switch） |
| C2 | 输入输出口径一致 | ✓ | `pause→{paused:true, pausedAt}`、`resume→{paused:false, durationMs}`、`pauseStatus→{paused, pausedAt, activeHolds, holds}`（与设计文档 §3.5 表一致） |
| C3 | 边界与失败语义一致 | ✓ | 重复 pause 幂等（`error:'already-paused'` 且 `ok:true`）；未暂停 resume 判失败（`error:'not-paused'`） |
| C4 | 持久化形态一致 | ✓ | 无状态持久化；门状态来自内存单例 |
| C5 | 融合点无重复实现 | ✓ | 动作实现独立文件 `chatPauseRpc.ts`；`chatRpc.ts` 仅加分发分支（未继续膨胀大文件） |
| C6 | 非公开资产等效实现 | ✓ | 不涉及 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：动作识别、首次/重复 pause、resume 时长、未暂停 resume 失败、pauseStatus 驻留明细 |

---

## 3. 门禁输出

| 门禁 | 命令 | 结果 |
|---|---|---|
| 单测（Wave 1 新增） | `npx jest src/main/utils/aiRuntime/core/pause src/main/utils/nodeServer/server/ideAsync/__tests__/chatPauseRpc.test.ts` | **3 套件 / 34 用例全绿** |
| 回归（IDE 会话域） | `npx jest src/main/utils/aiRuntime/ide/chat/__tests__ src/main/utils/aiRuntime/ide/__tests__` | **164 套件 / 1951 用例全绿** |
| 双同名回归 | `npx jest src/main/utils/aiRuntime/ide/__tests__/chatContextCore.test.ts src/main/utils/aiRuntime/ide/chat/__tests__/chatContextCore.test.ts` | **2 套件 / 153 用例全绿**（与阶段 0 基线一致） |
| 类型检查 | `pnpm run typecheck` | 退出码 0 |
| ESLint（改动文件） | `pnpm run lint:changed` | 退出码 0 |
| 规则门禁 | `pnpm run rules:check` | 通过 |
| 文档门禁 | `pnpm run docs:lint` | 通过 |

> 注：首次跑 IDE 会话域时出现 4 个套件失败（`runCommandCapabilityGate` 等），**单独复跑全绿**，
> 与本轮改动无因果关系（改动集中在新增目录 + `ideChatService` 三处接线），
> 属既有并行执行资源争用抖动（见执行报告「新发现缺口」）。

---

## 4. 与参考实现的差异说明（登记项）

| 项 | 参考实现 | 本仓 | 理由 |
|---|---|---|---|
| 驻留计数 | 无 | 增加 `activeHolds` / `listHolds()` | 设计文档 §3.5 要求 `pauseStatus` 返回驻留数供 UI 展示；不改变门既有语义 |
| 驻留记录维度 | 无 | 增加 `boundary` / `threadId` | 便于 UI 与排障定位「哪个会话在冻结」 |
| 门释放实现 | `Promise.withResolvers` | 自建 latch（`Promise` + 释放函数） | 仓库 TS lib 目标未包含 `PromiseWithResolvers` 类型 |
| RPC 层 | 无 HTTP 层（CLI 内部态） | 经 IDE 会话 RPC 暴露三动作 | 本仓为 IDE 应用，需渲染层可调用 |
