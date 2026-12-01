# 26 端到端链路：从点击界面到 Agent 开始开发

> 本文是**纵切总纲**。前面 01-25 篇是横向按设计点拆分，本篇把一条完整用户旅程从头串到尾。
> 目的：让读者能顺着一条真实链路走完「点击 → 前端 → 后端 → 模型理解 → 开始开发」的全过程。
>
> 原型依据：`proto:src/client/*`、`proto:src/app/http.ts`、`proto:src/app/tools/main.ts`、`proto:src/core/*`、`proto:src/executor/dsh.ts`

## 1. 一条链路的全景

```
【人】在 IM 群里 @Agent「把这个报错修一下」
  │
  ▼ ①
【Source】Feishu 适配器收到事件 → 转成 Trigger → sourceContext.receive(trigger)
  │
  ▼ ②
【Intake】幂等检查 → SourceScope 过滤 → 存 Trigger → 扇出给订阅工单 → 无主则入队 Eval
  │
  ▼ ③
【Passes】2 秒心跳或立即触发 → engine.evaluateDue()
  │
  ▼ ④
【Evals】同 Thread 的 Trigger 合成批次 → gate 判定强度
  │
  ├── explicit（白名单 + 寻址）→ 直接成为候选
  └── inferred → 成为候选，需 assessment
  │
  ▼ ⑤
【Effects: assessment】候选卡片 steer 进 Main Session 轮次
  │
  ▼ ⑥
【Main Session】模型读卡片 → 调 orchestrator_eval 取上下文 → 逐规则判定 → orchestrator_eval_decide
  │
  ▼ ⑦
【assessmentOutcome】校验五道门 → accept（含 title/scope/name/acknowledgement）
  │
  ▼ ⑧
【Engine.decide】一个事务内：建 Ticket + Mandate + 首次 Assignment + 订阅 + 确认回复 + 入队 launch
  │
  ▼ ⑨
【Effects: reply】确认消息经 Outbox 发回 IM
  │
  ▼ ⑩
【Effects: launch】DshExecutor：跑 prepare 命令 → 建 Executor Session → 投 assignment 消息
  │
  ▼ ⑪
【Executor Session】模型读 assignment → 开始读代码、改文件、跑测试
  │
  ▼ ⑫
【Report】轮次结束报 waiting / ready / blocked / failed / dropped
  │
  ▼ ⑬
【Tickets】按报告更新阶段 → 需要人则转 person/*，主 Session 收到 relay
  │
  ▼ ⑭
【Outbox】结果发回 IM；需要验收则在面板「Awaiting review」
```

## 2. 十四个环节的文档索引

| 环节 | 名称 | 详细设计文档 | 关键机制 |
|---|---|---|---|
| ① | Source 收事件 | [25-source-contract.md](25-source-contract.md) | kind/instance、读位置、幂等 id |
| ② | Intake 摄入扇出 | [02-intake.md](02-intake.md) | 幂等、过滤、扇出、无主入队 |
| ③ | Passes 调度 | [24-passes.md](24-passes.md) | 2s 心跳、并发合并 |
| ④ | gate 准入 | [03-policy-gate.md](03-policy-gate.md) | 三行三列、强度三级 |
| ⑤ | 候选投递 | [08-effects.md](08-effects.md) | assessment effect、limit 4 |
| ⑥ | assessment 研判 | [04-assessment.md](04-assessment.md) | 逐规则、五道门 |
| ⑦ | 结果校验 | [04-assessment.md](04-assessment.md) | assessmentOutcome |
| ⑧ | 建单事务 | [05-ticket-lifecycle.md](05-ticket-lifecycle.md) | 原子创建五项 |
| ⑨ | 确认外发 | [09-outbox.md](09-outbox.md) | 回执、有序、幂等 |
| ⑩ | 派工启动 | [10-executor.md](10-executor.md) | prepare、Session、槽位 |
| ⑪ | 执行开发 | [11-background.md](11-background.md) | 5s 转后台、30 分钟上限 |
| ⑫ | 报告 | [10-executor.md](10-executor.md) | 六种 ReportState |
| ⑬ | 阶段更新 | [05-ticket-lifecycle.md](05-ticket-lifecycle.md) | 首匹配即胜 |
| ⑭ | 结果回写 | [09-outbox.md](09-outbox.md) | 同工单同会话有序 |

## 3. 三个不同起点的链路

### 3.1 起点 A：IM 群消息（上文详述）

特征：人主动求助，走完整 gate + assessment。

### 3.2 起点 B：面板点击「重试」

```
【人】在面板工单详情点「Retry」
  │
  ▼ POST /orchestrator/api/tickets/:id/retry
【http.ts】'POST tickets/:id/retry' → runtime.engine.retryTicket(id)
  │
  ▼
【Engine.retryTicket】结束当前 Assignment → 建新 Assignment（同 Session 同目录）
  │
  ▼
【Effects: launch】启动新派工，带上未读 Input
```

**特征**：跳过 gate 与 assessment（已有 Mandate，只是重试），直达执行。

### 3.3 起点 C：cron 定时触发

```
【定时器】到点
  │
  ▼
【Source】cron kind 产出 Trigger（human=false）
  │
  ▼
【Intake】扇出 + 入队 Eval
  │
  ▼
【gate】human=false 且非白名单寻址 → 通常 inferred 或 not admitted
  │
  ▼ 若 inferred + auto 模式
【assessment】模型判定「这件事现在值得做吗」
```

**特征**：非人触发，必须过 assessment（除非配置为 explicit 入口）。

## 4. 关键关卡与断点

整条链路有 **6 个可能断掉的地方**，每处的行为都不同：

| 关卡 | 断掉条件 | 表现 | 恢复方式 |
|---|---|---|---|
| ② 过滤 | Source 未监听该范围 | 落库 `filtered` + 原因码，面板可见 | 改 Source 配置 |
| ④ gate | 强度为 not admitted | 不成为候选，记 disposition | 把人加入白名单 |
| ⑥ assessment | 模型判 ignore | 记 Decision + 理由 | 面板「重新评估」 |
| ⑦ 校验 | 五道门之一不过 | 降级为 ignore 或抛错 | 修正 assessment |
| ⑩ launch | prepare 失败 | 工单 failed，记录输出 | 重试或人发消息 |
| ⑫ 报告 | blocked / failed | 工单转 person/*，停止自动投递 | 人发消息或重试 |

**设计原则**：每一处断掉都必须**可观测**（面板能查到）且**可恢复**（有明确动作）。

## 5. 各环节的时序与异步边界

| 环节 | 同步/异步 | 说明 |
|---|---|---|
| ① → ② | 同步 | Source 调 receive 立即返回 `stored`/`duplicate`/`filtered` |
| ② → ③ | 异步 | receive 内 `request()` 触发 pass，但不等待 |
| ③ → ④ | 同步 | `evaluateDue` 在 pass 内同步执行 |
| ④ → ⑤ | 异步 | 只入队 assessment effect |
| ⑤ → ⑥ | 异步 | steer 进 Main Session 的轮次 |
| ⑥ → ⑦ | 同步 | 工具调用内完成 |
| ⑦ → ⑧ | 同步 | `decide` 一个事务 |
| ⑧ → ⑨⑩ | 异步 | 提交后由 Effects 执行 |
| ⑩ → ⑪ | 异步 | 启动 Session 后投递 |
| ⑪ → ⑫ | 异步 | 轮次结束后 |
| ⑫ → ⑬ | 同步 | report 在 Engine 内 |
| ⑬ → ⑭ | 异步 | 入队 reply |

**规律**：**所有跨边界动作都是异步的（入队），所有领域内逻辑都是同步的。** 这是 Engine 全同步设计的必然结果。

## 6. 一次典型链路的时间尺度（原型实测值）

| 环节 | 耗时 | 依据 |
|---|---|---|
| Source 收事件 | 毫秒级 | 事件驱动或轮询间隔内 |
| Intake | 毫秒级 | 纯内存 + 一次写库 |
| Passes 检查 | ≤2 秒 | 心跳间隔；但 receive 会立即触发 |
| gate | 微秒级 | 纯查表 |
| assessment | 数秒 | 一次模型调用 |
| 建单 | 毫秒级 | 单事务 |
| 确认外发 | 秒级 | 一次网络发送 |
| prepare 命令 | 秒到分钟 | 看 git worktree/依赖安装 |
| Executor 首轮 | 数十秒 | 模型首 token + 工具调用 |
| **全链路（不含开发）** | **约 5-15 秒** | 事件到确认回复 |

出处：文章 7.2 节实测「单次请求耗时 2.5-3.9 秒」（含批处理），加上 prepare 与首轮时间。

## 7. 本文与其它文档的关系

```
00-overview（索引）
  └── 26（本文，纵切总纲）
        ├── 横向设计点 01-25（每个环节的深入细节）
        └── 落点映射 20-21（每个环节在 Yuna 的落点）
```

**读法建议**：

- 想理解整体流程 → 读本文
- 想实现某个环节 → 读对应编号文档
- 想知道在 Yuna 改哪里 → 读 20/21

## 8. 后续文档（27-30）

本文是链路总纲，后续四篇深入四条**具体业务链路**：

| 编号 | 链路 |
|---|---|
| [27](27-flow-ui-to-backend.md) | 面板一次点击的完整前后端链路（含 HTTP 契约、错误处理、乐观更新） |
| [28](28-flow-task-understanding.md) | Agent 如何理解任务（候选卡片 → assessment → 建单的语义细节） |
| [29](29-flow-execution.md) | 工单执行全流程（prepare → 会话 → 工具 → 后台 → 报告） |
| [30](30-flow-approval-human.md) | 人工介入全流程（审批门、提问、接管、验收） |
