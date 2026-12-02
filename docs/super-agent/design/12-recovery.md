# 12 失败与恢复

> 覆盖 solution.md：3A.5、阶段 4
> 原型依据：`proto:docs/003-execution.md#Failure and recovery`、`proto:docs/007-architecture.md#DshExecutor`

## 1. 采用什么设计

**四层失败处理，每层有明确的判定与动作。**

```
① 瞬态故障（provider / 网络）  → 自动重试 3 次
② 执行体失败（blocked/failed）  → 停下等人工，不再自动投递
③ 进程重启（host restart）     → 按工单序号恢复，带恢复提示
④ Source 失败（轮询/读取）      → 保留在 Thread 上，下次轮询重读
```

## 2. 采用什么方案

### 2.1 第一层：瞬态故障识别与重试

**什么算瞬态**（`proto:docs/003-execution.md#Executor blocked or failed`）：

```
- HTTP 408 / 429 / 5xx
- 连接被拒、重置、超时
- provider 的短暂不可用
```

**动作**：

| 场景 | 重试方式 |
|---|---|
| launch 失败 | 用 effect 退避重跑（5s 翻倍至 300s，三次） |
| worker 轮次失败 | 告知它「继续」，在 15 / 30 / 60 秒后 |
| prepare 命令失败 | **不重试** |

出处：`proto:docs/003-execution.md#Failure and recovery`、`#DshExecutor`。

**为什么 prepare 不重试**：prepare 失败通常是环境问题（依赖缺失、仓库不可访问），重试只会重复失败。

### 2.2 第二层：执行体停下（blocked / failed）

```
Executor 报 blocked 或 failed，或启动失败/报错（记 failed）
  ↓
工单不再接收自动 Input
  ↓
CI 与机器人消息「记录但不投递、不唤醒」
  ↓
工具仍可用 → 人可直接在 Session 里继续
```

出处：`proto:docs/003-execution.md#Executor blocked or failed`。

**解除条件**（任一）：

- 人发消息
- 后续报告不是 blocked / failed
- 人点重试

**关键特性**：这个状态**从存储的报告与 Input 推算得出**，所以重启后自动保持。（不需要额外持久化，见 `It is worked out from the stored Reports and Inputs, so a restart keeps it.`）

### 2.3 第三层：进程重启恢复

```
启动时：
  resume() 报告所有被中断的 Assignment
    ├─ 正在执行中被中断 → 带恢复提示重启
    ├─ 收到 Input 但未读 → 也重启，带上未读 Input
    └─ 之后已报告过 → 保留其 Session（不重启）
  → 按工单序号（最老优先）处理
```

出处：`proto:docs/003-execution.md#Restart`、`proto:docs/007-architecture.md#DshExecutor`。

**恢复提示的内容**（对 Executor 说的话）：

> 检查你的目录、git 历史与 GitHub，在重复任何外部动作之前。

出处：`proto:docs/003-execution.md#Restart`。

**为什么需要这句话**：进程崩溃时，Executor 可能已经推送了代码、开了 PR、发了评论。恢复后如果不先核查，会重复执行这些不可逆动作。

### 2.4 恢复的精确边界（最容易错的部分）

**什么会存活重启**：

| 项 | 存活 |
|---|---|
| Session | ✅ |
| 目录 | ✅ |
| 订阅 | ✅ |
| 待发消息 | ✅ |
| 「哪些消息已被 Session 读入历史」的记录 | ✅ |

**「已读」的精确定义**（`proto:docs/003-execution.md#Restart`）：

> 一个消息在**被某个 step 认领并且已进入历史（`user/message` 事件）**后算读；被 cancell 或报错打断的 step 认领但未入历史的不算。

- 被重启切断的 turn 取走的消息：只要后续有 Report 或 turn 结束，就算已读
- 被 cancel/error 打断且在入历史前的：算未读

**为什么这么精确**：如果「已读」定义模糊，重启后可能出现「消息被重复投递」或「消息永久丢失」。

### 2.5 重试时未读消息的重新投递

```
重试 / 重启 → 新 Assignment 拿到：
  ① 被替换的 Assignment 投递过、但 Executor 没取走的消息
  ② 若 Session 里还留着副本（重启或崩溃持久化的），新 Assignment 首条消息前先取走
  → 保证新投递是唯一副本
```

出处：`proto:docs/003-execution.md#Restart`。

**为什么要「取走旧副本」**：否则同一条消息可能既在 Session 历史里（旧副本）又被新 Assignment 投递一次（新副本），模型看到重复。

### 2.6 第四层：Source 失败

```
GitHub Source 独立读每个 Issue/PR/Thread：
  - 单次读失败 → 错误保留在该 Thread 上，下次轮询重读
  - 连续 3 次失败 → 该 Source 报错（健康项）
  - 任意一次成功 → 计数归零
  - 404 也重试（可能是临时失去私有仓库访问权）
  - 连续读失败一天后丢弃该通知项
  - 读位置保持在原处 → 后续通知/轮询会读到漏掉的
```

出处：`proto:docs/003-execution.md#Source failure`。

**关键设计：读位置不前进**。失败时不推进游标，保证不漏事件（代价是可能重复读，但幂等 id 保证不重复建单）。

### 2.7 暂停处理（Pause）

```
暂停时：
  - 停止派发、新 Eval、Eval 超时、Input 投递、回复
  - 已启动的 launch 等待恢复
  - Sources 继续记录 Trigger
  - 运行中的 Executor turn 不被打断

恢复时：
  - 人的消息到已结束工单：暂停期间等待，恢复后首个 pass 恢复工单
  - 进行中的 Eval 不因暂停而过期；其 deadline 顺延暂停时长
```

出处：`proto:docs/003-execution.md#Pause processing`。

## 3. 为什么这样设计

### 3.1 为什么分四层而不是统一重试

四类失败的**正确处理方式完全不同**：

| 失败类型 | 重试有效吗 | 为什么 |
|---|---|---|
| 瞬态网络 | 有效 | 下一次大概率成功 |
| 执行体受阻 | 无效 | 需要人提供新信息 |
| 进程重启 | 需特殊处理 | 要核查外部副作用 |
| Source 读取失败 | 有效但要保位置 | 不能跳事件 |

如果统一重试，会出现「受阻的工单被反复重试消耗算力」或「重启后重复推送代码」。

### 3.2 为什么 blocked/failed 后不再自动投递

执行体报 blocked 意味着它**明确需要人的输入**。如果继续投递 CI 结果等自动消息：

- 会唤醒它做无意义的工作
- 会稀释「需要人」这个信号

所以记录但不投递，直到人介入。

### 3.3 为什么恢复提示要强调「先核查再重复」

这是对**不可逆外部动作**的保护。内部动作（读文件、跑测试）重复无害；外部动作（push、开 PR、发评论）重复会造成污染。

### 3.4 为什么「已读」要定义得这么细

「消息是否已读」直接决定：

- 重启后是否重复投递（影响模型是否看到重复内容）
- 工单结束时未读消息是否回到 Eval（影响是否漏工作）

定义模糊会导致其中一种错误。原型的精确定义把所有边界情况都覆盖了。

### 3.5 为什么暂停不影响进行中的 turn

打断正在推理的模型会浪费已消耗的 token，且可能产出半截结果。暂停的语义应该是「不再发起新的」，而不是「中断已有的」。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 瞬态故障自愈 | 三次重试覆盖大多数网络抖动 |
| 受阻不空转 | 明确停下等人，不消耗算力 |
| 重启安全 | 恢复提示防止重复外部动作 |
| 不丢消息 | 读位置不前移 + 未读重投 |
| 不重复消息 | 取走旧副本 |
| 暂停可控 | 只停新发起，不中断已有 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 瞬态故障识别 | 有 `providerStopRecoveryCore`、溢出签名表 | **复用**，补充 408/429/5xx 分类 |
| blocked/failed 停投递 | 无 | **新增**（`waitsForPerson` 已设计） |
| 重启恢复 oldest-first | 有 `asyncJobReviveCore` | **改造**：按工单恢复，加恢复提示 |
| 「已读」精确记录 | 无 | **新增** |
| 未读重投 + 取走旧副本 | 无 | **新增** |
| Source 读位置不前移 | 渠道有类似机制 | **复用思路**，扩展到全部 Source |
| 暂停语义 | 有 `agentPauseGate` | **改造**：区分「停新发起」与「中断已有」 |

**Yuna 可复用**：`providerStopRecoveryCore` 已有防御上限 8/2 与重采样机制，`continuationCore` 已有恢复链。这两块与新方案同源，不需要重写。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 失败处理 | 四层分类 | 统一重试 | 四类失败的正确处理方式不同 |
| blocked 后投递 | 停止自动投递 | 继续投递 | 避免稀释「需要人」信号 |
| prepare 失败 | 不重试 | 重试 | 环境问题重试无效 |
| 读位置 | 失败不前移 | 前进 | 宁可重复也不漏 |
| 暂停时 turn | 不中断 | 中断 | 中断浪费 token 且产半截结果 |
