# 29 链路：工单执行全流程

> 覆盖：派工启动 → prepare → 会话执行 → 后台工作 → 报告 → 结束
> 原型依据：`proto:prompts/work.md`（49 行）、`proto:prompts/handoff-worker.md`、`proto:src/executor/dsh.ts`

## 1. 采用什么设计

**Executor 是一个有完整工具、无面向人工具、受 Ticket scope 约束的独立会话；它自己判断范围、自己决定交回、自己选择交付物。**

```
Assignment 建好
     │
     ▼
【1】prepare 命令（首次，目录不存在时）
      git worktree / 依赖安装，10 分钟超时
     │
     ▼
【2】建 Executor Session（worker-<ticketId>）
      注入 assignment 文本 + 前置 Input
     │
     ▼
【3】模型执行循环
      ├─ 读原始来源、判范围（独立复核，不信 Router）
      ├─ 实现改动
      ├─ 跑检查
      ├─ 自审
      ├─ 提交、推送、开 PR
      └─ 长命令转后台，继续或结束轮次
     │
     ▼
【4】orchestrator_report（progress / ready / blocked / failed / dropped）
     │
     ▼
【5】按报告更新工单阶段
```

## 2. 采用什么方案

### 2.1 执行前：独立复核范围（不信 Router）

原文（`work.md#L1-L6`）：

> Proactive-rule tickets have narrower authority: only the accepted local change within the positively matched rules.
> **Independently recheck** the original implementation request, its specified target or existing design standard/verified correct prior state, and whether a design decision remains open; **acceptance by the orchestrator is not proof**.
> If direction is unresolved or code inspection reveals changed behavior, public interfaces or product decisions, **stop and report dropped without expanding scope**.

**三条复核项**：

| 复核 | 内容 |
|---|---|
| 原始实现请求 | 读源消息原文，不依赖 Router 的摘要 |
| 目标/参照 | 具体目标？还是已确立的参照？ |
| 设计决策 | 是否还有待定项？ |

**为什么必须复核**：Router 的 acceptance 只是「看起来符合规则」，不是「范围已确认」。Worker 看到代码后可能发现：

- 改动会触碰公开接口
- 改动会改变行为
- 实际需要设计决策

此时必须 `report dropped`，**不得自行扩大范围**。

### 2.2 范围判定：什么该交回

原文（`work.md#L9`）：

> Decide every person's message on this ticket's own threads yourself: do a request within the ticket's scope and acknowledge it with `orchestrator_ack`; hand a request beyond it or for another ticket back with `orchestrator_trigger_handback` and a one-sentence reason, unacknowledged; **never drop a request silently**, and leave ordinary discussion unanswered.

| 情形 | 动作 |
|---|---|
| 请求在范围内 | 执行 + `orchestrator_ack` 确认 |
| 请求超出范围 | `orchestrator_trigger_handback` + 一句理由（**不确认**） |
| 请求属于别的工单 | 同上 |
| 普通讨论 | 不回应 |

**三个铁律**：

1. **绝不静默丢弃请求**
2. 交回时**不确认**（避免用户以为已接单）
3. 普通讨论不回应（避免噪音）

### 2.3 无关 Thread 的处理

原文（`work.md#L8`）：

> A thread attached to this ticket after it started may turn out not to be about it: read its original messages first, and if it is unrelated, call `orchestrator_thread_unrelated` with the thread key and a one-sentence reason; **do not acknowledge it or reply there**.

**流程**：先读该 Thread 的原始消息 → 确认无关 → `orchestrator_thread_unrelated` → 不在那里发言。

### 2.4 PR 绑定（关键记账动作）

原文（`work.md#L11`）：

> Immediately after creating or adopting a ticket PR, call `orchestrator_report progress` with `pr_number` and its **actual URL** to bind its thread; **this is internal bookkeeping, not an IM delivery trigger**.

**为什么必须**：工单要跟随它开的 PR。如果 PR 的 Thread 没绑定，PR 上的后续评审评论就扇出不到该工单，Executor 收不到反馈。

**为什么用 progress 报告**：这只是内部记账，不需要通知用户、不触发 IM 投递。

### 2.5 完成的定义（ready 的严格标准）

原文（`work.md#L14-L16`、`#L49`）：

> Once the PR is self-reviewed, validated and ready for human review, report its actual URL, source trigger and accurate status; state the user-visible outcome separately from technical evidence.
> **Do not wait for approval or merge to report an available reviewed PR.**
> `ready` means reviewed implementation with relevant checks passed.

| 条件 | 要求 |
|---|---|
| 自审完成 | 已自查 |
| 检查通过 | 相关检查实际跑过 |
| 可人工评审 | PR 可被查看 |
| **不需要** | 等待批准、等待合并 |

**关键**：「有可评审的 PR」即 ready，不要等到合并。

### 2.6 未完成必须报 blocked

原文（`work.md#L36`、`#L16`）：

> An incomplete draft is blocked, even if some tests pass; state the draft PR number, concrete blocker and remaining work.
> For an incomplete draft report blocked and name what remains.

**规则**：即使部分测试通过，只要是草稿未完成 → `blocked`，并说明：

- 草稿 PR 号
- 具体阻碍
- 剩余工作

### 2.7 后台作业的处理（呼应全双工）

原文（`work.md#L40`）：

> A long command goes on as a background job: **keep working, or end your turn**, as the job's end wakes you with its result; **do not poll it**, and **do not report ready while a job whose result you need runs**.

| 要求 | 说明 |
|---|---|
| 长命令转后台 | 系统 5 秒自动转 |
| 继续工作或结束轮次 | 不要阻塞等待 |
| 不要轮询 | 完成时会唤醒 |
| 依赖结果的作业未完成 → 不能报 ready | 否则结果可能是失败 |

**例外**（`#L40` 后半）：ready/blocked/failed/提问之后留下的作业（如给人试用的服务器）继续运行，不唤醒，直到 Assignment 结束。

### 2.8 何时发消息给人

原文（`work.md#L42-L45`）：

| 目的 | 方式 |
|---|---|
| 回答人的明确提问 | `reply_to_trigger_id` + 简洁答案 |
| 普通进展 | **不用** `reply_to_trigger_id` |
| 新开的未完成 PR | **不用** `reply_to_trigger_id` 宣告 |
| 需要人决策 | `human_action`（见 [30](30-flow-approval-human.md)） |

### 2.9 dropped 的正确使用

原文（`work.md#L45`）：

> When the work ends with nothing for a human to do (not reproduced, not a defect, a decision already tracked elsewhere, no request), report `dropped`: **it closes the ticket without a message**, and a person's later message on its threads resumes it.

**四种典型 dropped 场景**：

1. 问题无法复现
2. 不是缺陷
3. 决策已在别处跟踪
4. 根本没有请求

**关键**：dropped **不发消息**（避免噪音），但工单保留订阅，人的后续消息可恢复。

### 2.10 报告字段的严格性

原文（`work.md#L46-L48`）：

> Call `orchestrator_report` with progress, ready, blocked, failed or dropped; include changes, tests actually run, risks, and the actual ticket PR number when available.
> **Omit pr_number or use null if no PR exists; never fill it with a placeholder such as 1.**
> A new PR must belong to this ticket branch and the deployment's GitHub account.

**禁止占位值**：没有 PR 就省略或 null，不能填 `1` 之类的假值。

## 3. 执行循环的完整时序

```
t0  Assignment pending
    ↓
t1  Effects: launch → DshExecutor
    ├─ 若目录不存在：跑 prepare（10 分钟超时）
    └─ 建 Session worker-T-001，注入 assignment + 未读 Input
    ↓
t2  Session 首轮
    ├─ 读 AGENTS.md
    ├─ 读原始来源（源 trigger 的 thread / root / parent）
    ├─ 独立复核范围 ← 可能 report dropped
    └─ 判范围
    ↓
t3  实现阶段
    ├─ 调查（读文件、搜索）
    ├─ 改代码
    ├─ 长命令 → 后台作业（5 秒自动）
    ├─ 跑检查
    └─ 自审
    ↓
t4  交付阶段
    ├─ commit / push
    ├─ 开 PR
    └─ orchestrator_report progress { pr_number, url }  ← 绑定
    ↓
t5  收尾
    ├─ 自审通过、检查通过 → orchestrator_report ready { pr_number, url, outcome }
    └─ 或未完成 → orchestrator_report blocked { draft_pr, blocker, remaining }
    ↓
t6  Tickets part 更新阶段
    ├─ ready → person/review
    ├─ blocked → person/blocked
    └─ dropped → 结束工单，不发消息
```

## 4. 为什么这样设计

### 4.1 为什么 Worker 要独立复核 Router 的判断

Router 只看到摘要（160 字），Worker 看到的是完整代码。两者信息量差几个数量级。

如果 Worker 无条件信任 Router：

- Router 说「改个标签」→ Worker 发现实际要改 API → 照做 → 破坏接口
- Router 说「小改动」→ Worker 发现涉及架构 → 照做 → 大规模改动

**独立复核是最后一道防线**。

### 4.2 为什么 dropped 不发消息

「无法复现」「不是缺陷」这类结论，人不需要被通知——他去 PR 里看不到东西，自然会问。

如果发消息「我查了，这不是缺陷」：

- 每条汇报都是对注意力的消耗
- 人说「我没让你查这个」时更尴尬

安静关闭 + 保留订阅，是更克制的方式。

### 4.3 为什么 PR 绑定要用 progress 而非 ready

`ready` 会触发「结果就绪」的通知流程，可能推送给用户。而 PR 刚创建时还没自审、没跑检查，不是「结果」。

用 `progress` 只做内部记账，不打扰任何人。

### 4.4 为什么 ready 不等合并

如果等合并才 ready：

- 工单长期停在 working，占用槽位
- 人不知道「已经可以看了」
- 合并可能等很久（评审、CI）

「可评审」是 Worker 能负责的终点；合并是人的决策。

### 4.5 为什么不许轮询后台作业

轮询的成本：

- 每个轮询是一次模型调用
- 长作业可能跑 10 分钟 → 大量无谓轮询
- 阻塞了其它可能的工作

系统设计是「作业完成时唤醒」，轮询是重复劳动。

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 范围不漂移 | Worker 独立复核，发现越界即 dropped |
| 请求不丢失 | 绝不静默丢弃，超出即交回 |
| 噪音低 | 普通讨论不回应，dropped 不发消息 |
| 反馈闭环 | PR 及时绑定，评审评论可达 |
| 槽位不浪费 | ready 不等合并 |
| 无重复劳动 | 不轮询后台作业 |
| 报告可信 | 禁止占位值，字段有明确语义 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| Worker 独立复核范围 | 无 | **新增**（提示词 + 可选代码校验） |
| `orchestrator_ack` / `handback` / `thread_unrelated` | 无 | **新增** 三个工具 |
| PR 绑定（progress + pr_number） | 无 | **新增** |
| ready 标准（可评审即 ready） | 无 | **新增** |
| 未完成报 blocked | 无 | **新增** |
| dropped 静默关闭 | 无 | **新增** |
| 后台作业不轮询 | 有 `asyncJobManagerCore` | **改造**：提示词明确禁止轮询 |
| 报告字段严格性 | 无 | **新增**（禁止占位） |

**Yuna 实现要点**：Worker 提示词（`work.md` 49 行）是整个执行链路的契约。建议**逐条翻译为 Yuna 的 worker 提示词段落**，不要简化——每一条都对应一个真实的失败模式。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 范围判定 | Worker 独立复核 | 信任 Router | 信息量差几个数量级 |
| 越界处理 | dropped + 不扩大 | 自行扩大范围 | 越界必须由人决定 |
| 请求超出 | 交回 + 不确认 | 静默丢弃 | 用户需知道没被接单 |
| dropped 通知 | 不发消息 | 发汇报 | 避免注意力消耗 |
| PR 绑定方式 | progress 报告 | ready 报告 | 只是记账，不打扰 |
| ready 时点 | 可评审 | 已合并 | 合并是人的决策 |
| 后台作业 | 等唤醒 | 轮询 | 轮询成本高 |
