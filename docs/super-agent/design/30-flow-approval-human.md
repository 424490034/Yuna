# 30 链路：人工介入全流程

> 覆盖：审批门 → 结构化提问 → 接管 → 验收 → 停止/重试
> 原型依据：`proto:prompts/handoff-worker.md`、`proto:prompts/handoff-orchestrator.md`、`proto:src/core/stage.ts`、`proto:src/client/ticket.tsx`

## 1. 采用什么设计

**人工介入有四条独立通道，由工单阶段自动路由；每条通道的「谁发起、如何呈现、如何闭环」都不同。**

```
需要人
  ├─ ① 提问（attention）      Agent 主动问一个问题
  ├─ ② 验收（ready）          Agent 做完了，等人审
  ├─ ③ 受阻（blocked/failed） Agent 卡住，等人修
  └─ ④ 接管（面板动作）        人主动介入正在跑的工单
```

出处：`proto:src/core/stage.ts#L9-L21`。

## 2. 采用什么方案

### 2.1 通道一：结构化提问（human_action）

原文（`handoff-worker.md#L1`）：

> Use `orchestrator_report human_action` with **one concrete question** when the ticket owner must decide; when a specific human message raised it, such as a review comment asking for something you need a decision on, **pass that message's trigger ID as `question_for_trigger_id`** so the question is asked **where that person wrote**, never in another Source.

**四个要素**：

| 要素 | 要求 |
|---|---|
| 数量 | **恰好一个问题** |
| 内容 | 具体、可决策 |
| 位置 | 由 `question_for_trigger_id` 决定（在提问者发言处） |
| 跨源 | **绝不**发到另一个 Source |

**为什么强调「一个问题」**：多个问题会让人不知道先答哪个，且容易遗漏。

### 2.2 提问的生命周期（严格状态机）

原文（`handoff-worker.md#L3-L5`）：

> Omitting `human_action` **preserves** the pending request; `human_action:null` or a ready report **clears** it.
> Repeating the same question **reuses** its request; a different question **replaces** it with a new request.
> **Clear a resolved question explicitly** rather than treating later progress as its resolution.

| 操作 | 效果 |
|---|---|
| 省略 `human_action` | 保持待回答 |
| `human_action: null` | 清除 |
| ready 报告 | 清除 |
| 重复同一问题 | 复用同一请求（不新建） |
| 换一个问题 | 替换为新请求 |
| 问题已解决 | **必须显式清除**，不能靠后续 progress 隐式清除 |

**为什么「必须显式清除」**：如果靠 progress 隐式清除，模型可能误以为「我说了进展就是回答了」，导致人看到的问题与实际状态不符。

### 2.3 提问期间可以继续工作

原文（`handoff-worker.md#L1` 后半）：

> state may remain progress while you continue unambiguous authorized work.

**含义**：提问不阻塞。对于「已授权且无歧义」的部分，Worker 可以继续做。

**为什么**：等待人的回答可能很久。如果完全停下，浪费时间。

### 2.4 通道二：验收（ready）

```
Executor 完成 → report ready { pr_number, url, outcome }
    ↓
工单阶段 → person / review
    ↓
面板显示「Awaiting review」+ PR 链接
    ↓
人去 PR 评审 → 留下评论
    ↓
评论作为 Trigger → 扇出到该工单 → Executor 处理
```

出处：`proto:src/core/stage.ts#L15`、`proto:docs/003-execution.md#Pull requests`。

**验收不是终点**：验收后的评审评论会变成新 Trigger，工单可能重新进入 working。

### 2.5 通道三：受阻（blocked / failed）

```
Executor 遇到真实阻碍 → report blocked { blocker, attempted, missing_prerequisite }
    ↓
工单阶段 → person / blocked
    ↓
【关键】停止自动投递：CI 与机器人消息记录但不投递、不唤醒
    ↓
工具仍可用 → 人可直接在 Session 里继续
    ↓
人发消息 / 点重试 / 后续报告非 blocked → 解除
```

出处：`proto:docs/003-execution.md#Executor blocked or failed`。

**为什么停止自动投递**：受阻状态需要人的输入。继续投递 CI 结果只会唤醒它做无意义工作，且稀释「需要人」的信号。

### 2.6 通道四：接管（面板动作）

| 动作 | HTTP | 效果 |
|---|---|---|
| 重试 | `POST tickets/:id/retry` | 结束当前 Assignment，起新的（同 Session 同目录） |
| 停止 | `POST tickets/:id/stop` | 撤回 Mandate，工单永久结束 |
| 请求状态 | `orchestrator_ticket_request_status` | 问等待中的 Executor 它的状态 |
| 发注记 | `orchestrator_ticket_note` | 给 Executor 一条事实（不授予权限） |
| 直接进 Session | 面板「Open Session」 | 人直接在 Executor Session 里打字 |

出处：`proto:src/app/http.ts#L193-L194`、`proto:src/app/tools/main.ts#L161-L177`。

**「直接进 Session」的语义**：人可以像和 Agent 聊天一样，直接对正在执行的 Worker 说话。此时 Worker 的响应不经过 Router。

### 2.7 停止与重试的区别

| 维度 | 停止（stop） | 重试（retry） |
|---|---|---|
| Mandate | **撤回** | 保留 |
| 工单状态 | 永久 ended | 继续（新 Assignment） |
| 能否恢复 | 否（需新 accept） | 是 |
| 谁可用 | 人 | 人 |

出处：`proto:docs/002-authorization.md#Resume and stop`。

**关键**：停止是撤回授权，不是暂停。要再做同样的事，必须重新走 Eval。

### 2.8 人的优先级（槽位）

```
WorkerSlots 规则：
  maxWorkers = N
  人的消息 / 状态请求 → 可用 N+1 槽
  唤醒优先于新启动
```

出处：`proto:docs/003-execution.md#Concurrency`。

**保证**：即使 N 个工单都在跑，人也能立即推进任何一个——他的消息不会排队等槽位。

### 2.9 面板如何呈现「需要人」

```tsx
// 原型 execution.tsx
{data.items.map(ticket => ticket.stage === 'person'
  ? <TicketLine key={ticket.id} ticket={ticket} question />   // 带提问
  : <TicketLine key={ticket.id} ticket={ticket} />)}
```

出处：`proto:src/client/execution.tsx#L46-L48`。

**四种 person 子阶段的界面差异**：

| 子阶段 | 界面标签 | 主按钮 |
|---|---|---|
| `person / delivery` | Input undelivered | Retry |
| `person / answer` | Awaiting answer | （跳转到提问处回答） |
| `person / review` | Awaiting review | （打开 PR / 打开会话） |
| `person / blocked` | Blocked | Retry / 打开会话 |
| `person / failed` | Failed | Retry |

### 2.10 Main Session 在人工介入中的角色

原文（`handoff-orchestrator.md` 相关，`docs/004-prompts.md#Principles`）：

> The main Session receives follow-up notices but **may act on them only to stop work**.

**含义**：

| 场景 | Main Session 能否 |
|---|---|
| 人发消息后的跟进 | 只能「停止工作」 |
| accept / attach / ignore / requeue | **被拒绝**（由 Executor 所有） |
| 转发提问 | 能（原样转发，不改写） |

**为什么限制**：如果 Main Session 能 accept 跟进，它会与 Executor 争抢同一消息的所有权，导致重复工作。

## 3. 一次提问的完整时序

```
t0  Executor 遇到需要人决策的点
    → orchestrator_report { state: 'progress', human_action: { question: '改成蓝色还是保持灰色？', question_for_trigger_id: 'trg-88' } }
    ↓
t1  Assignments part 记录 attention
    → 工单阶段变为 person / answer
    → 因为 state 是 progress，工单继续 working（可做已授权部分）
    ↓
t2  reportRelay 立即转发问题（不经排队）
    → Router 原样转发到 trg-88 所在会话
    ↓
t3  用户在 IM 里回答「蓝色」
    → 成为新 Trigger
    ↓
t4  Trigger 扇出到该工单（人是它的 Thread 的订阅者）
    → 作为 Input 投递
    ↓
t5  Executor 收到回答，继续工作
    → 必须**显式清除** human_action（null 或 ready）
    ↓
t6  工单阶段回到 working
```

**关键节点**：

- t1 的 `state: progress` 让工单**不阻塞**
- t2 的 `reportRelay` 是**立即转发**（问题优先于普通进展）
- t5 的**显式清除**防止问题残留

出处：`proto:docs/007-architecture.md#Notices`：

> `reportRelay` forwards questions immediately, keeps ordinary progress on its Ticket, and relays other reports.

## 4. 为什么这样设计

### 4.1 为什么提问必须结构化

如果 Worker 在 summary 里写「我需要确认一下样式」：

- Router 不知道该不该转发
- 人可能看不到（summary 很长）
- 无法追踪「这个问题回答了没有」

结构化 `human_action` 后：

- 位置明确（`question_for_trigger_id` 指定）
- 内容明确（一个问题）
- 状态可追踪（pending / cleared）

### 4.2 为什么提问期间可以继续工作

等待人的回答可能很久（几分钟到几小时）。如果完全停下：

- 槽位被占用
- 已授权的工作被延误

「继续无歧义的部分」让时间不被浪费。

**风险控制**：只有「无歧义且已授权」的部分可以继续。有歧义的部分必须等回答。

### 4.3 为什么 blocked 后停止自动投递

见 [12-recovery.md](12-recovery.md) 3.2 节。核心：继续投递会稀释「需要人」的信号。

### 4.4 为什么「直接进 Session」是必要通道

有些介入无法用结构化工具表达：

- 「你这思路不对，换个方向」
- 「先别改这个文件」
- 「我来说清楚需求」

这些需要人直接对话。面板提供「打开 Session」入口，人可以直接对 Worker 说话。

### 4.5 为什么 stop 要撤回 Mandate

Mandate 是「授权做这件事」。停止意味着「不再授权」。

如果只是暂停而保留 Mandate，之后任何触发都可能让它自行恢复——这不是人的意图。

### 4.6 为什么人的消息有额外槽位

见 [10-executor.md](10-executor.md) 3.2 节。核心：新工作不能阻塞人推进既有工作。

## 5. 四种介入通道的对比

| 维度 | 提问 | 验收 | 受阻 | 接管 |
|---|---|---|---|---|
| 谁发起 | Agent | Agent | Agent | 人 |
| 触发时机 | 需要决策 | 工作完成 | 无法继续 | 任意时刻 |
| 界面标签 | Awaiting answer | Awaiting review | Blocked / Failed | — |
| 工单是否继续 | 可继续（无歧义部分） | 停下 | 停下 | 取决于动作 |
| 人要做的事 | 回答一个问题 | 审查 PR | 修复阻碍 | 重试/停止/对话 |
| 闭环方式 | 显式清除 human_action | 评审评论 → 新 Trigger | 人发消息 / 重试 | 动作完成 |

## 6. 有何好处

| 好处 | 体现 |
|---|---|
| 问题不丢 | 结构化 human_action + 显式清除 |
| 问题不混 | 一个问题 + 指定位置 |
| 时间不浪费 | 提问期间可继续无歧义工作 |
| 信号不稀释 | 受阻后停止自动投递 |
| 授权可控 | stop 撤回 Mandate |
| 人优先 | 额外槽位 |
| 深度介入 | 可直接进 Session 对话 |

## 7. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `human_action` 结构化提问 | 有 `ask_user_question` 工具 | **改造**：改为报告字段，非独立工具 |
| `question_for_trigger_id` 定位 | 无 | **新增** |
| 提问状态机（省略/清除/复用/替换） | 无 | **新增** |
| 提问期间可继续 | 无 | **新增** |
| 面板「打开 Session」 | 有 IDE 会话 | **复用** |
| `orchestrator_ticket_note` | 无 | **新增** |
| 人的额外槽位 | `spawnPolicyCore` 有并发上限 | **改造**：加额外槽 |
| Main Session 只能 stop | 无限制 | **新增**权限收窄 |

**Yuna 关键改造**：现有 `ask_user_question` 是**工具**（调用即阻塞等待回答）。原型改为**报告字段**（不阻塞，工单继续）。这是语义的根本差异，需要重做。

**为什么报告字段更好**：

| 工具方式 | 报告字段方式 |
|---|---|
| 调用后阻塞 | 不阻塞 |
| 问题在对话流里 | 问题在工单状态里 |
| 难以追踪「已回答」 | 显式清除语义 |
| 无法指定提问位置 | `question_for_trigger_id` 精确定位 |

## 8. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 提问形式 | 报告字段 | 独立工具 | 不阻塞、可追踪 |
| 提问数量 | 恰好一个 | 允许多个 | 避免遗漏与混乱 |
| 提问期间 | 可继续无歧义工作 | 完全停下 | 不浪费槽位与时间 |
| 清除方式 | 显式 | progress 隐式 | 防止状态不符 |
| 受阻后投递 | 停止 | 继续 | 避免稀释信号 |
| 停止语义 | 撤回 Mandate | 暂停 | 人意图是不再授权 |
| Main Session 权限 | 只能 stop | 可 accept 跟进 | 避免与 Executor 争抢 |
