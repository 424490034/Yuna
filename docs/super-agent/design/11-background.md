# 11 后台工作与全双工

> 覆盖 solution.md：8.5 全双工 ReAct、3A.5 并发恢复机制
> 原型依据：`proto:src/executor/background.ts`、`proto:docs/003-execution.md#Background work and worker slots`

## 1. 采用什么设计

**用「后台作业 + 槽位保持」实现全双工，而不是给工具加 start/stop 语义。**

文章 4.1 节描述的是「异步 ReAct Loop」：`start()` 立即返回，结果后续回投。原型的实现路径不同但效果等价：

| 文章描述 | 原型实现 |
|---|---|
| 模型调 `start()` 立即拿到 Started | 工具调用照常返回，但**长命令在 5 秒后自动转后台** |
| 循环不等该工具 | 该轮结束，工单保持 working 与槽位 |
| 后台结果作为新事件投递 | 后台作业完成时，在有后台作业的轮次中投递结果 |
| 模型可 `stop()` 终止 | 通过 kill job / 30 分钟上限 |

**为什么二者等价**：模型不必显式选择异步；系统自动在阈值处转后台，模型感知不到差别，只是「命令很快返回了一个 job id」。

出处：`proto:docs/003-execution.md#The Executor`、`#Background work and worker slots`。

## 2. 采用什么方案

### 2.1 后台工作的两个来源

| 来源 | 归属 | 生命周期 |
|---|---|---|
| **Shell 作业**（`ctx.jobs`） | Session 拥有 | 随 Assignment 结束而 kill |
| **子代理**（`ctx.subagents`） | 父 Agent | Assignment 结束时 drain |

出处：`proto:src/executor/background.ts#L1-L21`。

### 2.2 三种并发上限（关键数值）

| 上下文 | 转后台阈值 | 出处 |
|---|---|---|
| Executor Session（worker 预设） | **5 秒** | `proto:docs/003-execution.md#The Executor` |
| Main Session（router 预设） | **5 秒** | 同上 |
| Worker 子代理（standard 预设） | **60 秒** | `proto:docs/003-execution.md#The Executor` |

**为什么 Main Session 用 5 秒**：Main Session 只做路由，任何阻塞都会延迟新候选。原型另外加了守卫：拒绝 `sleep`、超过 30 秒的 shell 超时、超过 5 秒的 job 等待。

出处：`proto:docs/004-prompts.md#Principles of the built-in text`。

### 2.3 一轮结束时的行为

```ts
// 概念逻辑
if (轮次结束 && 仍有运行中的 shell 作业或子代理) {
  保持槽位
  保持 working（不报 waiting）
  Main Session 收不到 waiting 报告
} else {
  报 waiting
  释放槽位
}
```

出处：`proto:docs/003-execution.md#Background work and worker slots`。

**这是全双工的核心**：模型说完话、轮次结束了，但后台还在跑，工单**不会**误报「空闲」。

### 2.4 30 分钟上限

```
轮次结束后，后台工作最多 30 分钟完成
到限时：
  - kill shell 作业
  - 报告 waiting
  - 报告内容包含：Executor 最后的话 + 哪些作业被杀 + 哪些子代理仍活跃
  - 子代理允许继续
  - Executor 下次轮次读取被杀作业的结果
```

出处：`proto:docs/003-execution.md#Background work and worker slots`。

**为什么只 kill shell 不 kill 子代理**：子代理是有意义的推理工作，杀掉会浪费已完成部分；shell 作业（如起的服务器）可能无限运行，必须限时。

### 2.5 交接给人时的特殊处理

```
交接给人（ready / 提问 / blocked / failed）：
  ├─ 立即释放槽位
  ├─ 子代理停止
  └─ shell 作业可以继续（如为评审起的服务器）
       - 不占槽位
       - 豁免 30 分钟上限
       - 完成时不唤醒 Executor
       - Executor 下次轮次读取结果
```

出处：`proto:docs/003-execution.md#Background work and worker slots`。

**为什么 shell 可以继续**：典型场景是「我起了个预览服务器，请人看效果」。如果交接就杀掉，人打开链接会 404，无法评审。

### 2.6 停止与关闭的边界

| 常量 | 值 | 含义 |
|---|---|---|
| `KILL_WAIT_MS` | 10 秒 | 等被杀作业结束（收集其终止，避免唤醒 worker） |
| `DRAIN_LIMIT_MS` | 10 秒 | 释放子代理的时限 |
| `COLLECT_WAIT_MS` | 10 分钟 | 单次等待作业结束的时长 |

出处：`proto:src/executor/background.ts#L23-L27`。

**Assignment 结束时**：

```
kill shell 作业（不唤醒 Session）
释放子代理
丢弃它们唤醒的完成轮次
→ 之后才启动替换的 Assignment 与等待的 Input
```

出处：`proto:docs/003-execution.md#Background work and worker slots`。

**顺序很重要**：必须等旧 Assignment 的清理完成后，才启动新的。否则新旧两个执行体会同时操作同一目录。

## 3. 为什么这样设计

### 3.1 为什么用「自动转后台」而非「显式异步工具」

显式异步（`start()` / `stop()`）要求模型每次判断「这个命令会不会很久」。模型判断经常出错：

- 判断为快 → 实际慢 → 阻塞
- 判断为慢 → 实际快 → 无谓地增加轮次

自动转后台把判断交给系统（5 秒阈值），模型只需处理「拿到 job id 后该做什么」。这是**把模型不擅长的事移出模型**。

### 3.2 为什么阈值是 5 秒

5 秒是「人感知到的即时」与「有意义的工作」之间的经验分界。低于 5 秒的命令，等待成本低；高于 5 秒，阻塞会明显延迟新消息处理。

对 Main Session 尤其关键：它每阻塞 1 秒，所有新候选就延迟 1 秒。

### 3.3 为什么后台还在跑就不能报 waiting

如果报了 waiting：

1. 工单阶段变成 idle
2. Main Session 认为这张工单没事了
3. 30 分钟后作业完成，结果无处投递

保持 working 意味着：**工单在逻辑上仍在执行，只是模型暂时没有说话**。

### 3.4 为什么子代理允许超过 30 分钟

子代理是「另一个完整的推理想程」。中断它损失的是已消耗的推理成本。shell 作业中断只损失进程。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 对话不被阻塞 | 前台随时响应新消息 |
| 模型不判断时长 | 系统统一阈值 |
| 状态诚实 | 后台在跑则保持 working |
| 有明确上限 | 30 分钟防止无限占用 |
| 评审可用 | 交接后 shell 继续，预览链接有效 |
| 清理有序 | 旧 Assignment 清理完才起新的 |

## 5. 与 Yuna 现有 asyncJobs 的对比

| 维度 | Yuna `asyncJobManagerCore` | 原型 Background |
|---|---|---|
| 触发方式 | 60s 阈值 或 显式 `async:true` | 5s 自动 |
| 槽位概念 | 无 | 有（保持/释放） |
| 工单联动 | 结算后开新轮 | 保持 working，不误报 |
| 上限 | 无 | 30 分钟 |
| 交接语义 | 无 | 交接释放槽位，shell 可续 |

**结论**：Yuna 的后台作业能力已有骨架（状态机 + 结果回投），缺的是**与工单状态的联动**（保持 working）与**槽位管理**。改造重点是这两项，不是重写作业管理器。

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 5 秒转后台 | `DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS = 60_000` | **改值**为 5000，并区分角色（Main/Executor 5s，子代理 60s） |
| 后台保持槽位 | 无 | **新增**：作业未结束时工单保持 working |
| 30 分钟上限 | 无 | **新增** |
| 交接释放槽位 | 无 | **新增** |
| 交接后 shell 豁免 | 无 | **新增** |
| 清理顺序 | 无 | **新增**：旧 Assignment 清理完才起新的 |
| Main Session 守卫 | 无 | **新增**：拒 sleep、限 shell 超时 30s、限 job 等待 5s |

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 异步实现 | 自动转后台 | 显式 start/stop | 模型判断时长不可靠 |
| 转后台阈值 | 5 秒 | 60 秒 | Main Session 阻塞代价高 |
| 后台时状态 | 保持 working | 报 waiting | 否则结果无处投递 |
| 上限 kill 范围 | 只 kill shell | 也 kill 子代理 | 子代理中断损失推理成本 |
| 交接后 shell | 继续 | 立即 kill | 预览服务器需继续可访问 |
