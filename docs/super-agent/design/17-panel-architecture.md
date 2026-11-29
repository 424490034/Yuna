# 17 面板信息架构

> 覆盖 solution.md：10.2 设计思路、10.8 界面信息架构、3A.7 面板原则
> 原型依据：`proto:docs/005-panel.md`、`proto:src/client/route.ts`、`proto:src/client/overview.tsx`

## 1. 采用什么设计

**六个标签页，按「一个概念只放一处」划分；首屏回答三个问题。**

```
Overview  ← 三个问题的汇总（唯一汇总页）
Source    ← 来源状态、setup 问题、非零计数
Trigger   ← Thread 列表 + Trigger 明细
Eval      ← Decision 与理由、命中规则
Execution ← 工单阶段、暂停控制、工单明细
Settings  ← Sources / Eval / Execution / Prompts / Deployment
```

出处：`proto:src/client/route.ts#L7`、`proto:docs/005-panel.md#Tabs`。

## 2. 采用什么方案

### 2.1 首屏三问（这是全部设计的原点）

打开面板，按序回答：

| 序 | 问题 | 承载内容 |
|---|---|---|
| 1 | **现在有需要我处理的事吗？** | 需要行动的工单、系统问题 |
| 2 | **系统健康吗、在做正确的事吗？** | 24 小时活动计数、Executor 负载 |
| 3 | **某件工作的历史是什么？** | Trigger → Eval → Ticket 的完整链路 |

出处：`proto:docs/005-panel.md#Three questions`。

### 2.2 六页职责与边界

| 页 | 显示 | 不显示 |
|---|---|---|
| **Overview** | 需行动工单、系统问题、24h 活动计数、Executor 负载；**每块都链到详情页** | 明细列表 |
| **Source** | Source 状态、setup 问题、非零计数；被过滤的 Trigger、被丢弃的消息（同 24h 窗口） | 工单 |
| **Trigger** | Thread 按「已订阅 / 评估中 / 24h 新 Trigger / 全部」筛选；每 Thread 内 Trigger 最新优先，附 Decision 与订阅 | 工单详情 |
| **Eval** | Decision 及其理由与命中规则 | Thread 上下文 |
| **Execution** | Executor 状态、暂停开关、工单按「Open / Pending / Working / Waiting / Ended」筛选；工单明细含动作、授权、等待的 Input、订阅、派工 | 来源信息 |
| **Settings** | Sources / Eval / Execution / Prompts / Deployment，每组含保存历史 | 运行数据 |

出处：`proto:docs/005-panel.md#Tabs`。

**关键约束**：Overview **不成为第二个详情页**，只做汇总与跳转。

### 2.3 七条设计原则（照录并解释）

| 原则 | 含义 | 实现要求 |
|---|---|---|
| **聚焦重要** | 每个元素回答三问之一，否则删除；数字只在改变人的行动时出现 | 无「纯展示」的统计 |
| **精确定义** | 分类有可校验定义，互斥且穷尽；标签说「在等谁、需要什么」，不暴露内部状态码 | 复用阶段表 |
| **一处一个概念** | Source 状态在 Source，Thread/Trigger 在 Trigger，Decision 在 Eval，工单在 Execution | Overview 只汇总 |
| **领域结构** | 用领域术语；内部标识只在折叠详情出现 | 「工单」不叫「session」 |
| **诚实状态** | 数字 = 它链接的列表长度；状态不互相矛盾 | 计数必须由同一查询派生 |
| **默认安静** | 健康状态不占额外空间；问题必须可行动；一次性网络错误不算 | 阈值 3 次 |
| **控件一致** | 用同一套设计令牌与控件行为；每个设置块一个保存条，仅在改动/保存中/失败时可见 | 复用 `--void-*` |

出处：`proto:docs/005-panel.md#Principles`。

### 2.4 「工单阶段」直接驱动界面

界面不需要自己算「要不要显示这个工单」——直接用阶段：

```ts
// 原型 stage.ts 的输出直接映射为界面行为
stage === 'person'  → 显示在「需要行动」区，附动作按钮
stage === 'working' → 显示在「进行中」
stage === 'idle'    → 显示在「等 Trigger」
stage === 'ended'   → 显示在「已结束」
```

出处：`proto:src/client/execution.tsx#L46-L48`（`ticket.stage === 'person'` 时渲染带提问的 `TicketLine`）。

**这是 solution.md 10.2.5 「三档人工介入姿态」的精确实现**：不需要模糊的「旁观/接管/授权」，阶段表已经决定了「谁需要动」。

### 2.5 折叠策略（信息密度分层）

| 层 | 内容 | 默认 |
|---|---|---|
| 一层 | 工单来源、当前阶段、最近动作摘要 | 展开 |
| 二层 | 授权（Mandate）、订阅的 Thread | 折叠 |
| 三层 | 派工历史、完整输出、工具调用 | 折叠 |

原型：`Assignments and secondary details are folded below the immediate actions`（`proto:docs/005-panel.md#Reading individual records`）。

## 3. 为什么这样设计

### 3.1 为什么否掉「聊天列表」

如果 Harness 做成「更多会话的聊天窗口」：

- 用户仍要点进每个会话推动工作 → 人没有上移到决策层
- 多任务并行时无法表达任务间关联
- 主动性在聊天流里只是一条条孤立消息

文章 8.2 节：`以聊天窗口为中心的交互在一定程度上是路径依赖的结果`。

### 3.2 为什么需要「六页」而不是「一页搞定」

单页会变成「什么都有，什么都不突出」。六页的划分依据是**概念归属**：

- 一个数据属于哪个概念，就只出现在那一页
- 跨页只能通过链接跳转

好处：任何时候找某个数据，位置是唯一的、可预测的。

### 3.3 为什么 Overview 不显示明细

如果 Overview 显示「最近 10 张工单」，它会逐渐演变成第二个 Execution 页，两处维护同一份逻辑，必然不一致。

原型的做法：Overview 每个块**只有一个数字 + 一个链接**。

### 3.4 为什么「诚实状态」要求计数等于列表长度

如果显示「3 个问题」但点进去只有 2 条，人会开始不信任所有数字。信任一旦失去，整个面板的价值就归零。

所以计数必须与列表用**同一个查询**派生，而不是各算各的。

### 3.5 为什么「默认安静」

人的注意力是唯一不可扩容的资源。健康状态占空间 = 稀释真问题。

原型的表述：`A healthy state takes no extra space.`

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 位置唯一 | 找任何数据只在一个地方 |
| 首屏高效 | 三问按序回答，人不用找 |
| 阶段驱动 | 界面无需自算「要不要人」 |
| 数字可信 | 计数与列表同源 |
| 噪音低 | 健康状态不占位 |
| 密度可控 | 三层折叠，默认只显示必要的 |

## 5. 工单明细页的信息组织

| 块 | 内容 |
|---|---|
| **立即动作** | 该工单当前可执行的操作（重试 / 回答 / 停止） |
| 发起 Trigger | 是哪条消息触发的 |
| Decision | 判定结果与理由 |
| 授权 | Mandate：范围、强度、Policy 版本 |
| 等待的 Input | 待投递的上下文 |
| 订阅 | 跟随的 Thread 列表 |
| 派工历史 | 折叠：每个 Assignment 的报告 |

出处：`proto:docs/005-panel.md#Reading individual records`。

**顺序依据**：先给动作（人能立即推进），再给依据（人需要判断时用），最后给历史（排障时用）。

## 6. Yuna 落点

| 原型页 | Yuna 落点 | 说明 |
|---|---|---|
| Overview | `features/harness/pages/OverviewPage` | 新增 |
| Source | `features/harness/pages/SourcePage` | 新增；复用渠道状态数据 |
| Trigger | `features/harness/pages/TriggerPage` | 新增 |
| Eval | `features/harness/pages/EvalPage` | 新增 |
| Execution | `features/harness/pages/ExecutionPage` | 新增；核心页 |
| Settings | `features/harness/pages/SettingsPage` | 新增；复用 `settingsRpc` |

**与 solution.md 10.8 的差异说明**：solution.md 原设计是「任务列表 + 详情 + 底部通道」三区，本篇建议改为**原型六页骨架**。理由：六页的「一个概念只放一处」执行得更彻底；三区在工单数量增长后会退化为「聊天列表 + 详情」的老问题。

**保留 solution.md 的一个设计**：底部「Router 统一发言区」。原型没有这个（它假设交互都在原始信道里发生），但 Yuna 需要——因为 Yuna 用户在 IDE 内交互，需要一个「对全局说一句话」的入口。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 主对象 | 工单 | 会话 | 会话是技术态，工单是业务态 |
| 信息架构 | 六页 | 单页 / 三区 | 单页无重点，三区会退化为聊天列表 |
| Overview | 只汇总 | 也显示明细 | 否则变成第二个详情页 |
| 阶段来源 | 复用阶段表 | 界面自算 | 保证与后端一致 |
| 底部通道 | 保留 | 与原型完全一致 | Yuna 用户在 IDE 内需全局入口 |
