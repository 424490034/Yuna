# 01 领域模型

> 覆盖 solution.md：3A.1 概念表、6.1 Trigger、6.3 Ticket
> 原型依据：`proto:docs/001-domain.md`、`proto:src/core/model.ts`

## 1. 采用什么设计

十一个核心概念，各自守一组不可违反的规则。**不新增概念**——任何业务需求都变成某个概念的属性，或一段提示词。

```
Source ──Trigger──> Thread ──fan-out──> Ticket ──Assignment──> Executor
   │                   │                    │
   │                   └──Eval──> Decision   └──Channel──> Source（回写）
   └── 自有读位置与身份                        └──Mandate（授权）
```

| 概念 | 一句话定义 | 必须守住的规则 |
|---|---|---|
| **Source** | 事件流的来源（一个 kind 的实现 + 一个实例配置） | 持有自己的读位置与机器人身份；重启不得重放事件；机器人自己的消息在进入领域前丢弃 |
| **Trigger** | 一条不可变事件 | 必属至少一个 Thread；同一 Trigger 接受两次只创建一张工单（幂等单位） |
| **Thread** | 按时间排序的 Trigger 集合 | 同一时刻最多一个 Eval 在其上运行；可承载多张工单 |
| **Correlation** | 一个 Trigger 所属多个 Thread 之间的关系 | **只补充上下文，永不路由** |
| **Channel** | Thread 的写侧 | 一张 Thread 可有多个 Channel |
| **Policy** | 带版本的准入规则 + 各 Source 分片 | 版本变化要通知受影响工单，但不立即吊销授权 |
| **Eval** | 对一批 Trigger 的判定，两层：gate（确定性）+ assessment（模型） | 无状态；输入是批次 + Thread 快照 + 工单列表 + 当前 Policy |
| **Mandate** | accept 授予的内容：政策版本、范围、强度、命中规则、发送者身份 | **不可变**；范围变宽 = 新工单；只有「人的 stop」能撤回，或 Policy 不再持有它时撤销 |
| **Ticket** | 授权工作的单元 | 只有 Eval 能创建；**拥有自己的状态，不跟随 Executor Session**；open → ended，人发消息可回到 open（除非被人 stop） |
| **Assignment** | 工单与一个 Executor 实例的绑定 | 一张工单随时间可有多个；pending → running → ended，独立于工单；只有最终报告能结束工单 |
| **Subscription** | 工单与 Thread 的多对多关系（由 Thread 持有） | 匹配的 Trigger 扇出给所有订阅的工单，**不检查发送者**；扇出不授予权限；ended 工单保留订阅 |

## 2. 采用什么方案

### 2.1 类型定义（照录原型，标注 Yuna 需调整处）

```ts
/** 发送者引用：Source 自己的身份，不做跨 Source 映射 */
interface ActorRef { source: string; id: string }

/** Thread 引用：source + 该 Source 内的 id */
interface ThreadRef { source: string; id: string }

/** Thread 键：确定性可重算，不依赖内存状态 */
const threadKey = (ref: ThreadRef): string => `${ref.source}:${ref.id}`;

/** 不可变事件 */
interface Trigger {
  /** 幂等 id（同输入必得同 id） */
  id: string;
  /** 所属 Thread（至少一个） */
  threads: ThreadRef[];
  /** 事件时间（归一为 ISO） */
  at: string;
  /** 是否由人发出（机器人/CI 为 false，决定能否唤醒 ended 工单） */
  human?: boolean;
  /** 是否直接寻址到 Agent（mention / direct），gate 依赖 */
  addressed?: 'mention' | 'direct';
  /** 来源自有元数据，核心不解释 */
  meta?: Record<string, unknown>;
}
```

出处：`proto:src/core/model.ts#L23-L40`。

### 2.2 工单的字段分区

原型把工单字段分成五组，这个分区方式直接决定了**哪部分可以被谁改**：

| 分区 | 字段 | 写入者 |
|---|---|---|
| 出身 | `origin`（发起 Trigger、批次 Trigger 列表）、`mandate` | 只有创建时写（accept 事务内） |
| 执行 | `execution`（name/directory/assignment 文本） | Executor 通过 `prepare` 钩子写 |
| 跟随 | `follows`（Thread 列表，含 own 与 closed） | **只有 Tickets part 能写** |
| 交付 | `delivery`（最近一次投递失败）、`inputs`（待投递/已投递/已读） | Tickets part |
| 报告 | `latestReport`、`attention`、`ended` | Assignments part |

出处：`proto:docs/007-architecture.md#Model`；`proto:src/core/model.ts#L277-L315`。

**为什么这样分**：不同 part 只改自己那一组，避免跨 part 写同一对象。`follows` 单独隔离是因为「工单跟随哪些 Thread」同时影响扇出与结束判定，是并发高风险区。

### 2.3 三个核心派生谓词

原型的规则分散在多个方法里，靠三个纯函数保持一致：

```ts
/** 是否在等一个人：最新 Assignment 报告 blocked/failed，且此后无人发消息 */
function waitsForPerson(ticket: Ticket): boolean;

/** 一张工单是否还活着（未结束） */
const liveTicket = (t: Pick<Ticket, 'ended'>): boolean => !t.ended;

/** 一个 Decision 是否真正解决了请求：stop / unavailable 不算 */
const settled = (d: Pick<Decision, 'kind' | 'reason'>): boolean =>
  !['stop', 'unavailable'].includes(d.kind);
```

出处：`proto:src/core/model.ts#L318-L349`。

**为什么**：这三条谓词被阶段判定、重试资格、通知过滤等多处复用。写成纯函数后，规则变更只改一处，不会出现「阶段判定说在等人、通知逻辑说没事」这种自相矛盾。

## 3. 为什么这样设计

### 3.1 为什么核心单元是 Ticket 而不是 Session

文章说「Router 层 / Worker 层」，直觉会以为核心是会话。原型否定了这点：

- 一张工单可以被**移交、恢复、由多个 Executor 执行**（`proto:docs/001-domain.md` 的 `Rejected concepts`：`Ticket state that follows the DSH Session → A Ticket can be handed off, resumed, or run by several Executors`）
- 会话是「一次执行的技术载体」，工单是「一件被授权的工作」

**若以 Session 为核心**：会话一结束，工作状态就丢失，无法回答「这件事做到哪了」。**以工单为核心**：会话可换、可重启，工单状态独立存活。

### 3.2 为什么 Mandate 不可变

授权记录的是「当时依据什么规则、以什么身份、什么强度批准了这件事」。如果可变，事后追责就失去依据。

范围要变大怎么办？**不修改 Mandate，开新工单**。这样「谁在什么条件下批准了更大范围」永远有记录。

### 3.3 为什么人不是领域概念

原型明确：`A person is not a domain concept`。人在系统里只以两种形式出现：

- Trigger 的 `actor`（Source 给的身份标识）
- Policy 里某个 Source 的白名单条目

**为什么**：同一个人在不同 Source 上是不同账号，做跨 Source 身份映射会引入一个庞大且易错的实体。原型选择把它降级为「提示词里的一段文字」（`identities` 技能），由模型自己读。

## 4. 有何好处

| 好处 | 具体体现 |
|---|---|
| 规则可机械校验 | 每个概念都有「守什么规则」的清单，测试可直接逐条断言 |
| 并发安全 | 单写者 + 字段分区，任意两个 part 不会争同一字段 |
| 重启无损 | 工单状态独立于会话，重启后按工单恢复 |
| 权限不漂移 | 订阅扩范围不影响授权 |
| 概念可数 | 只有 11 个，新人一天能读完 |

## 5. Yuna 落点

| 原型概念 | Yuna 现状 | 改造动作 |
|---|---|---|
| Trigger | 无统一抽象；各入口自行构造消息 | **新增** `superagent/triggerCore.ts` |
| Thread | `threadId` 是会话 id，语义混淆 | **新增** `threadKey` 派生，与会话 id 解耦 |
| Ticket | 无 | **新增**，持久化到 Store |
| Mandate | 无 | **新增**，随工单持久化 |
| Assignment | 有 `agentSessionCore` 六态机，但绑定会话 | **改造**：从「会话状态」提升为「工单的派工记录」 |
| Subscription | `ideChatThreadEventBus` 一对多订阅 | **改造**：从「事件监听」升级为「工单订阅关系」，加持久化与退订 |
| Executor | `runIdeChatTurn` | **复用**，外层包一层工单执行编排 |
| Source | 渠道适配器 + cron + IDE 对话 | **改造**：统一产出 Trigger |

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃的方案 | 理由 |
|---|---|---|---|
| 人是否建模 | 不建模 | 建 Principal / Membership 实体 | 跨 Source 身份映射成本远超收益 |
| 订阅是否授权 | 不授权 | 订阅即授权 | 否则讨论范围扩大等于权限扩大 |
| 工单状态来源 | 自有状态机 | 跟随会话状态 | 工单可移交/恢复，会话不可 |
| 范围变更 | 开新工单 | 原地扩 Mandate | 授权记录必须不可变 |
