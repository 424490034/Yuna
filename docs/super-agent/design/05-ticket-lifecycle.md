# 05 工单生命周期

> 覆盖 solution.md：3A.4 阶段表、6.3 Ticket
> 原型依据：`proto:src/core/stage.ts`（全文 26 行）、`proto:src/core/tickets.ts`

## 1. 采用什么设计

**工单阶段是一张自上而下、首个匹配即胜的判定表**。这是整个系统最关键的可复用设计——它把「现在需要谁做什么」变成一个可机械判定的问题。

```ts
export type TicketStage =
  | { stage: 'person'; action: 'delivery' | 'answer' | 'review' | 'blocked' | 'failed' }
  | { stage: 'working'; action?: 'queued' }
  | { stage: 'idle' }
  | { stage: 'ended' };
```

出处：`proto:src/core/stage.ts#L5-L6`。

## 2. 采用什么方案

### 2.1 阶段判定实现（照录，26 行全部逻辑）

```ts
export function ticketStage(ticket: Ticket): TicketStage {
  if (ticket.ended) return { stage: 'ended' };
  if (ticket.delivery) return { stage: 'person', action: 'delivery' };
  if (ticket.attention) return { stage: 'person', action: 'answer' };

  const assignment = latestAssignment(ticket);
  const report = assignment?.report?.state;

  if (report === 'ready') return { stage: 'person', action: 'review' };
  if ((report === 'blocked' || report === 'failed') && waitsForPerson(ticket))
    return { stage: 'person', action: report };
  if (!assignment || assignment.state === 'pending') return { stage: 'working', action: 'queued' };
  if (report === 'waiting' || assignment.state === 'ended') return { stage: 'idle' };
  return { stage: 'working' };
}
```

出处：`proto:src/core/stage.ts#L9-L21`。

**判定顺序即优先级**：

| 序 | 条件 | 阶段 | 面板标签 |
|---|---|---|---|
| 1 | `ended` 有值 | ended | 已结束 |
| 2 | `delivery` 有值（最近一次投递失败） | person / delivery | Input undelivered |
| 3 | `attention` 有值（有等待人工回答的问题） | person / answer | Awaiting answer |
| 4 | 最新报告 `ready` | person / review | Awaiting review |
| 5 | 最新报告 `blocked`/`failed` 且此后无人发消息 | person / blocked \| failed | Blocked · Failed |
| 6 | 无派工或派工 pending | working / queued | Queued |
| 7 | 报告 `waiting` 或派工已结束 | idle | Waiting for a Trigger |
| 8 | 其余 | working | Working |

### 2.2 重试资格

```ts
export function canRetry(ticket: Ticket): boolean {
  return !ticket.ended && (waitsForPerson(ticket) || !!ticket.delivery);
}
```

出处：`proto:src/core/stage.ts#L24-L26`。

只有两种情形可重试：**等人在 blocked/failed 后无新消息**，或**投递失败**。

## 3. 为什么这样设计

### 3.1 为什么用「首匹配即胜」而非状态机

状态机需要显式定义迁移边，边数随状态数平方增长，且容易出现「两条路径都能到同一状态但语义不同」的歧义。

判定表则是：**每张工单在任何时刻只能属于一个阶段**，且该阶段由当前事实唯一确定（纯函数）。好处：

- 无法进入非法状态（因为没有状态迁移，只有事实→阶段的映射）
- 重启后无需重放迁移历史，直接由事实重算
- 阶段之间天然互斥且穷尽（原型文档要求 `Categories have checkable definitions, are mutually exclusive and cover every case`）

出处：`proto:docs/005-panel.md` 原则 2。

### 3.2 为什么 person 阶段排在最前

所有 `person/*` 都排在 `working` / `idle` 之前。含义是：**只要需要人，就优先呈现**。

这与「人的注意力是最稀缺资源」一致——界面第一眼要回答「现在需要我做什么」。

### 3.3 为什么 `attention` 与 `ready` 是不同阶段

- `attention`：Agent **主动提问**，等人回答才能继续
- `ready`：Agent **做完了**，等人验收

两者都是 person，但人的动作不同：前者是「回答问题」，后者是「审查结果」。面板必须区分，否则人不知道自己该干什么。

### 3.4 为什么 blocked/failed 要加 `waitsForPerson` 条件

```ts
if ((report === 'blocked' || report === 'failed') && waitsForPerson(ticket))
```

如果只有「最新报告是 blocked」，那么人一旦回了消息，工单仍然显示为 blocked —— 这会让人以为自己的消息没送达。

加 `waitsForPerson`（= 报告之后无人发消息）后：**人一发消息，阶段立即从 blocked 变为 working**，界面反馈与事实一致。

出处：`proto:src/core/model.ts#L349`。

## 4. 工单的完整生命周期

### 4.1 创建（只有 Eval 能创建）

accept 在一个事务内原子完成五件事：

```
1. 创建 Ticket（含 Mandate）
2. 创建第一个 Assignment（pending）
3. 建立 Subscriptions（跟随发起它的 Thread）
4. 发确认回复（acknowledgement）
5. 入队 launch effect
```

出处：`proto:docs/007-architecture.md#Engine` 的 `decide` 行。

### 4.2 结束

| 结束方式 | 触发 | outcome |
|---|---|---|
| ready 且无 PR | Executor 报 `ready` | completed |
| 无事可做 | Executor 报 `dropped` | dropped |
| PR 全部关闭 | Thread 关闭 → `followsDone` | merged / closed |
| 人 stop | 面板命令 | stopped |

**PR 结束规则的精确表述**（`proto:docs/003-execution.md`）：

> 工单开启的 PR 全部不再 open 时结束；若它未开启任何 PR，则它跟随的所有 PR 都必须已关闭。

结束**不中断**的情形：

- 已恢复/重试/恢复中的工作尚未完成
- Executor 已确认或回答了它拥有的跟进，但此后未做过非 progress 报告且未结束 turn

### 4.3 结束后的行为

- **保留全部订阅**（含已关闭/已合并 PR 的订阅）
- 人在其 Thread 上发消息 → **原地恢复同一 Mandate**，不经过 Eval
- 机器人/CI 消息 → 不唤醒（Executor 恢复时会自己重读 Thread）
- 被人 stop 的工单 → 什么都不接收，需新 accept

出处：`proto:docs/001-domain.md` 的 Subscription 行。

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 界面直接可用 | 阶段名就是面板标签，无需二次映射 |
| 互斥且穷尽 | 每张工单恰属一个阶段，无歧义 |
| 重启无损 | 纯函数，由事实重算 |
| 人的动作明确 | person/* 细分出「回答」与「验收」 |
| 重试安全 | 只有两种情况可重试，避免误重试 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 阶段判定表 | `agentSessionCore` 六态机（running/waiting_input/completed/failed/stopped/closed） | **新增** 工单阶段层，与现有会话状态并存（会话状态是技术态，工单阶段是业务态） |
| `canRetry` | 无 | **新增** |
| 结束规则（PR 全关） | 无 | **新增** `followsDone` 逻辑 |
| 原地恢复 | 无 | **新增**，接 `Intake` 的 resumes 条件 |
| 人 stop | 有 `stopped` 会话态 | **改造**：从「停会话」升级为「撤回 Mandate」 |

**关键区分**：Yuna 现有 `running / waiting_input / completed / failed / stopped / closed` 是**会话技术态**（这一轮 LLM 调用在干什么），工单阶段是**业务态**（这件工作卡在谁那里）。两者必须并存，不能合并——工单可以有多个会话，每个会话有自己的技术态。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 阶段实现 | 判定表（纯函数） | 状态机迁移 | 无需重放历史，天然互斥穷尽 |
| attention vs ready | 分两个阶段 | 合并为「需要人」 | 人的动作不同（回答 vs 验收） |
| blocked 判定 | 加 waitsForPerson | 只看最新报告 | 否则人回消息后仍显示 blocked |
| 结束后订阅 | 保留 | 清理 | 人可原地恢复同一授权 |
| 状态层次 | 工单态 + 会话态并存 | 合并为一套 | 一工单多会话，粒度不同 |
