# IDE 后台任务投递「门闸」语义升级方案（绑定 + 抑制）

- 状态：方案设计（未实施）
- 范围：`src/main/utils/aiRuntime/ide/chat/`（`asyncJobManagerCore.ts`、`ideAsyncJobs.ts`、`ideChatService.ts`）、`src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`
- 前置：自动转后台（60s 阈值）+ 结果自动投递（现状已上线）
- 关联：`docs/ide-async-job-aside-identity-separation-design.md`（消息身份分离，另一条线，互不阻塞）

---

## 1. 背景

后台命令超过阈值后转为后台任务（async job）；任务结算（completed/failed）后，结果以一条 `role: 'user'` + `meta.asyncJob` 的 aside 消息落库，并**开新轮自动唤醒模型续跑**。

当前实现只有**一条**抑制路径：`job_status(jobId)` 读到终态任务时调用 `markDelivered` 消费掉自动投递。相比参考实现的作业门闸，缺少「绑定 + 抑制」的完整集合，导致三类问题：

1. **重复投递**：`job_status` **列表模式**会把已结算任务的 `resultText` 尾部展示给模型（模型已拿到结果），但**不消费** → 该结果之后仍会再自动投递一次。
2. **中止后仍被唤醒**：用户中止对话只取消**运行中**任务；**已完成但待投递**的结果在 `pumpFollowUps` 等到线程空闲后仍会投递并**新起一轮**——与「用户已中止」的意图冲突。
3. **轮询竞态**：模型正在用 `job_status` 盯某个运行中任务时，任务结算会同时走「自动投递（新轮）」与「模型下次轮询读取」两条路径 → 结果被消费两次。

## 2. 目标与非目标

**目标**
- 补齐参考实现的绑定与抑制门闸：owner 绑定、watch 抑制、快照消费、竞速补偿（acknowledge/resume）、中止清投递。
- 语义结果：**每个后台结果恰好被消费一次**；用户中止后不再自动唤醒；模型前台已取到的结果不再重复投递。

**非目标**
- 不改投递阈值（`YUAN_AUTO_BACKGROUND_THRESHOLD_MS`）、不改 retention（5min）/投递重试（backoff/死信上限）、不改 aside 消息身份模型（另见身份分离方案）。
- 不新增阻塞式 `wait_job` 工具（模型仍用 `job_status` 轮询；参考实现的前台 `wait` 属另一维度，本次不改）。

## 3. 参考实现的作业门闸模型

外部参考实现把后台任务结果建模为「自动投递到**拥有它的会话**」，并提供一组显式门闸：

| 门闸 | 语义 |
| --- | --- |
| owner 绑定 + 死信 | 结果只投递给注册了 sink 的**拥有者会话**；无存活 sink → **死信丢弃**（绝不错投到别的会话） |
| `watch` | 模型**前台等待**某任务时，抑制其自动投递（模型将前台拿到结果，避免重复） |
| `acknowledge` | 自动转后台**竞速前先抑制**，防止前台已完成却仍投递 |
| `consume`（含**快照消费**） | 前台快照（列表 / 等待）读到的**已结算**结果 → 标记消费，抑制其自动投递 |
| `resume` | 若竞速结果**真的转后台**了，撤销抑制，保证恰好投递一次 |
| 中止清投递 | 会话中止 / 销毁时**丢弃待投递**的异步结果，防唤醒已取消的轮 |

核心不变量：**自动投递与前台读取互斥且合并为「恰好一次」**。

## 4. 现状（yuna）

| 能力 | 现状 | 位置 |
| --- | --- | --- |
| owner 绑定 | 按 `threadId` 投递；线程不存在抛 `thread-not-found` → 重试 → 死信 | `chatRpc.ts dispatchFollowUpEntry` |
| 自动投递 | 结算 → 投递队列 → 等线程空闲 → 落 aside + 开新轮 | `asyncJobManagerCore.settle`、`ideAsyncJobs.pumpFollowUps` |
| 单查消费 | `job_status(jobId)` 读终态 → `markDelivered` | `ideChatService.ts` `job_status` 工具 |
| **列表消费** | ❌ 列表模式不消费 | `ideChatService.ts` `job_status` 工具（列表分支） |
| **watch** | ❌ 无 | — |
| **acknowledge/resume 竞速** | ⚠️ register 仅在阈值后发生，无前置抑制 | `ideChatService.ts` run_command 后台注册处 |
| **中止清投递** | ⚠️ 中止只 `cancelAllForThread`（取消 running）；`dropFollowUpsForThread` 仅线程删除时调用 | `ideChatService.ts` 中止分支、`chatRpc.ts` 线程删除 |
| 空闲判定 | `pumpFollowUps` 轮询等线程空闲 | `ideAsyncJobs.ts` |

## 5. 方案设计

### A. 消费/抑制粒度补齐

**A1 — 列表模式消费已结算任务**
- `job_status` 列表分支：对列出的、状态非 `running` 的任务调用 `markDelivered(id)`（幂等；`running`/已消费返回 false 无副作用）。
- 结果：列表展示过已结算结果后，其自动投递被抑制（消除重复）。
- 位置：`ideChatService.ts` `job_status` 工具列表分支；复用现有 `markDelivered`。

**A2 — watch 语义（轮询抑制）**
- 新增管理器 API：`watchJob(jobId)` / `unwatchJob(jobId)` / `isDeliverySuppressed(jobId)`。
- `job_status(jobId)` 命中**运行中**任务 → `watchJob(id)`（登记为模型正在盯）；命中**终态** → `markDelivered(id)`（消费即抑制，并清除 watch）。
- watch 带**有界窗口**（默认取 retention，5min）：到期自动 `unwatchJob`，避免模型盯一眼后不再读导致结果永不投递（防止结果丢失）。
- 投递判定统一走 `isDeliverySuppressed`（含 consumed / watch 两源）。
- 位置：`asyncJobManagerCore.ts`（新增 watch 表 + 窗口定时器 + 判定收口）、`ideChatService.ts` `job_status` 单查分支。

### B. 自动转后台竞速对齐

**B1 — acknowledge / resume**
- run_command 后台注册前：`acknowledgeDeliveries([jobId])`（先抑制）。
- 若命令**实际前台完成**（竞速 winner 为 `string`）→ `consumeJobResultWhenSettled(jobId)`（结算即消费）。
- 若命令**真的转后台**（注册成功）→ `resumeDeliveries([jobId])`（撤销抑制，恢复恰好一次自动投递）。
- 语义：无论快慢，结果都恰好被消费一次。
- 位置：`asyncJobManagerCore.ts`（新增三 API）、`ideChatService.ts` run_command 后台注册段。

### C. 中止 / 删除清投递

**C1 — 中止丢弃待投递 async_result**
- 新增 `dropAsyncResultsForThread(threadId)`：仅丢弃该线程**待投递/排队的 `async_result` 条目**（保留 `steer` 条目；任务行仍保留结果，可经 `job_status` 查回）。
- 挂接点：对话中止分支（用户中止 / 对账强制清理）→ 调用 `dropAsyncResultsForThread(threadId)`。
- 线程删除：现有 `dropFollowUpsForThread` 继续保持（清空整队）。
- 位置：`ideAsyncJobs.ts`（新增函数）、`ideChatService.ts` 中止分支。
- 取舍：中止即不唤醒（与参考实现一致）；已产出的结果仍可通过 `job_status` 主动查询。

### D. 投递目标绑定 + 死信

**D1 — 线程删除直接死信**
- `dispatchFollowUpEntry` 命中「线程不存在」时，除抛错触发重试外，补一条「线程已删 → 直接死信」的判定：对该 threadId 的待投递条目一次性丢弃，避免无意义重试占用投递泵（`thread-not-found` 重试 100 次死信是最终兜底，此处提前收敛）。
- 位置：`chatRpc.ts dispatchFollowUpEntry`、`ideAsyncJobs.ts`（死信清理）。

### E. 线程可唤醒判定纳入抑制感知

**E1 — `pumpFollowUps` 感知抑制**
- `pumpFollowUps` 等线程空闲前，先判定队头条目对应的任务是否**已被抑制**（consumed/watch）→ 直接出队跳过，不进入等待/投递。
- 对齐参考实现的 `waitForOwnerJobs(excludeSuppressed)`：被抑制的投递不可能再唤醒会话。
- 位置：`ideAsyncJobs.ts pumpFollowUps`。

### F. 模型可见性（工具描述）

**F1 — `job_status` 描述对齐**
- 描述补明：结果**自动投递**（无需轮询）；**单查终态**与**列表**均会消费该结果（消费后不再自动投递）；`running` 会登记 watch（盯住期间不自动投递）。
- 位置：`ideChatService.ts` `job_status` 工具 `description`。

## 6. 风险与回归面

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| **结果丢失（最高）** | A2 watch 窗口过短 + 模型不再读 → 结果永不投递 | watch 窗口取 retention；窗口到期自动解抑 「补投递」；单测覆盖「watch 过期后正常投递」 |
| 列表消费副作用 | 模型仅「扫一眼」列表也算消费，后续不再投递 | 与参考实现一致（列表本就展示结果尾部）；`job_status` 描述显式声明 |
| 中止丢结果 | 中止后待投递结果被丢弃 | 任务行保留结果，`job_status` 可查回；文档与描述声明 |
| 竞速 acknowledge 泄漏 | acknowledge 后未 resume → 死抑制 | B1 三分支（前台完成 / 转后台 / 异常）均显式处理；异常分支 resume |
| 抑制/消费状态泄漏 | watch 定时器/consumed 长期不清 | 复用 retention 回收路径；`dispose` 清理新增表 |
| 既有语义回归 | `markDelivered` 语义被扩展 | 现有单测保持通过；新增用例覆盖新分支 |

## 7. 落地步骤

1. **管理器层（`asyncJobManagerCore.ts`）**：新增 `watchJob/unwatchJob/isDeliverySuppressed/acknowledgeDeliveries/consumeJobResultWhenSettled/resumeDeliveries`；投递判定统一走 `isDeliverySuppressed`；watch 窗口定时器；`dispose` 清理。
2. **接线层（`ideAsyncJobs.ts`）**：`pumpFollowUps` 抑制感知（E1）；新增 `dropAsyncResultsForThread`（C1）；线程删除死信清理（D1）。
3. **工具层（`ideChatService.ts`）**：`job_status` 列表消费（A1）+ 单查 watch/消费（A2）+ 描述（F1）；run_command 竞速三分支（B1）；中止分支调用 `dropAsyncResultsForThread`（C1）。
4. **RPC 层（`chatRpc.ts`）**：线程删除死信收敛（D1）。
5. **测试（jest）**：管理器六 API 单测；`ideAsyncJobs` 抑制感知 + drop；`job_status` 列表/单查消费；中止清投递不唤醒；watch 过期补投递。
6. **门禁**：`pnpm exec jest <改动相关>` + `pnpm run typecheck` + `pnpm exec eslint <改动文件>` + `pnpm run rules:check`。
7. **逐门闸对照核验（交付后强制追加）**：实现完成后，对**每一个**门闸（owner 绑定 / watch / acknowledge / consume（含快照消费）/ resume / 中止清投递 / 抑制感知）逐一对照参考实现，产出**逐门闸对照表**，每项必须标注三态之一：
   - **完整搬运**：与参考语义逐点一致（附参考侧证据点 → Yuna 侧证据点）；
   - **部分搬运**：列出**差异点**、差异根因与影响面；
   - **自主发挥**：Yuna 特有的新增 / 省略 / 改写，须说明**理由**及**是否偏离参考语义**（偏离须显式声明并给出取舍）。
   对照表作为验收证据一并交付；**凡「自主发挥」项必须在最终报告中单列，不得隐含在「完整搬运」里**。

## 8. 验收标准

- [ ] 后台任务完成后仍**自动投递并续跑**（原行为不变）。
- [ ] `job_status` **列表**展示过已结算结果 → 该结果**不再**自动投递（无重复）。
- [ ] 模型 `job_status` 盯住某运行中任务期间，该任务结算**不自动投递**；模型读到终态即消费；watch 窗口过期后若仍未消费则**补投递一次**。
- [ ] 用户**中止**对话后，已完成但待投递的结果**不唤醒**新一轮；结果仍可经 `job_status` 查回。
- [ ] 线程删除后，待投递条目被收敛（不死循环重试）。
- [ ] 自动转后台竞速：前台完成 / 转后台两条路径，结果均**恰好消费一次**。
- [ ] 全部质量门禁通过（jest / typecheck / eslint / rules:check）。
- [ ] **逐门闸对照表已产出**：每个门闸标注「完整搬运 / 部分搬运 / 自主发挥」；**所有自主发挥项已单列并说明理由与是否偏离参考语义**。

## 9. 未决/待确认

- A2 watch 窗口默认值：取 retention（5min）还是独立配置？
- C1 是否需要在 renderer 侧给用户一个「已中止、有 N 条后台结果待查看」的提示（当前仅 `job_status` 主动查询）？
