# 10 Executor 执行器

> 覆盖 solution.md：6.3 Ticket、阶段 4
> 原型依据：`proto:src/executor/dsh.ts`、`proto:docs/003-execution.md`

## 1. 采用什么设计

**一张工单 = 一个 Executor Session + 一个工作目录 + 一串 Assignment。**

```
Ticket: T-001
  ├─ workerSessionId: worker-T-001      会话（可跨 Assignment 复用）
  ├─ directory: <execRoot>/<短名>        目录（prepare 命令创建一次）
  └─ assignments:
       ├─ A1 (ended)    ← 第一次执行
       └─ A2 (running)  ← 重试后的新派工，同会话同目录
```

**关键：Session 与目录属于工单，不属于 Assignment。** 重试时新 Assignment 复用同一 Session 与目录。

出处：`proto:docs/003-execution.md#Ticket stages`、`proto:docs/007-architecture.md#DshExecutor`。

## 2. 采用什么方案

### 2.1 三个入口

```ts
class DshExecutor {
  start(ticketId, assignmentId)      // 入队 launch effect
  deliver(ticketId, inputIds)        // 入队 delivery effect
  stop(ticketId)                     // 经 Store.afterCommit 取消轮次
}
```

出处：`proto:docs/007-architecture.md#DshExecutor`。

**为什么 `stop` 要走 `afterCommit`**：如果工单结束的事务回滚了，就不该停掉正在运行的 worker。把「停」挂到事务提交后，保证只有真正结束才停。

### 2.2 WorkerSlots：槽位分配

```ts
class WorkerSlots {
  // 规则：
  // 1. 上限 = 配置的 maxWorkers
  // 2. 人的消息 / 状态请求可用「额外一槽」
  // 3. 唤醒优先于新启动
}
```

出处：`proto:docs/003-execution.md#Concurrency`、`proto:docs/007-architecture.md#DshExecutor`。

**槽位持有时机**：

| 时机 | 是否持槽 |
|---|---|
| launch 开始（含 prepare 命令执行期间） | 是 |
| delivery 唤醒空闲 worker | 是 |
| 整个活跃轮次期间 | 是 |
| 一轮结束仍有后台作业/子代理 | **是**（保持 working） |
| 交接给人（ready / 提问 / blocked / failed） | **立即释放** |

### 2.3 prepare 命令

```
第一次派工前，若工单目录不存在：
  → 在执行根目录下用 sh 执行 prepare 命令
  → 超时 10 分钟
  → 失败则工单失败并记录输出
  → 重试或人在 Thread 发消息会再次尝试
```

典型 prepare 命令用 `git worktree` 创建检出；PR 归属判定：**分支路径最后一段匹配工单短名**。

出处：`proto:docs/003-execution.md#Preparing a Ticket directory`。

### 2.4 执行环境变量

每个 prepare 命令与 Executor 指令共享同一套变量（**不含凭据**）：

| 变量 | 由谁注册 | 值 |
|---|---|---|
| `DSH_SUPERAGENT_DIR` / `_NAME` / `_TICKET` | Executor | 工单目录、短名、id |
| `DSH_SUPERAGENT_BLOCKED_COMMANDS` | Executor | 禁止执行的命令 |
| `DSH_SUPERAGENT_GITHUB_REPOSITORY` | GitHub | `owner/name` |
| `DSH_SUPERAGENT_GITHUB_ACCOUNT` / `_COMMIT_EMAIL` | GitHub | 机器人账号与提交邮箱 |
| `DSH_SUPERAGENT_GITHUB_NUMBER` / `_PR_HEAD` | GitHub | 触发工单的 Issue/PR 与其 head ref |

出处：`proto:docs/003-execution.md#Execution variables`。

**重要边界（原型明确说明）**：

> These wrappers and directories establish defaults, not a security boundary. A worker can still execute a program by absolute path.

即：这些是**约定与便利**，不是沙箱。

### 2.5 报告（Report）机制

Executor 向工单汇报的唯一结构化出口：

```ts
type ReportState = 'progress' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'dropped';
```

| 状态 | 含义 | 工单影响 |
|---|---|---|
| `progress` | 有进展但未完 | 保持 working |
| `waiting` | 本轮结束，等 Trigger | 转 idle |
| `ready` | 结果就绪待审 | 转 person/review |
| `blocked` | 受阻需人 | 转 person/blocked |
| `failed` | 失败 | 转 person/failed |
| `dropped` | 无需处理 | **结束工单** |

**轮次结束时**（`proto:docs/007-architecture.md#DshExecutor`）：

> A turn end normally reports waiting, except after readiness or while human action is required. Errors report failed.

即：turn 正常结束默认报 `waiting`，除非已在 ready 状态或需要人介入。

### 2.6 提问必须结构化

**不能**从报告的自由文本推断「是否在等人」。必须用结构化字段（`attention`）显式提问。

出处：`proto:docs/001-domain.md` 的 `Rejected concepts`：`Inferring "waiting on a person" from a report's free text → The classification needs structured facts`。

## 3. 为什么这样设计

### 3.1 为什么 Session 属于工单而非 Assignment

如果每个 Assignment 新建 Session：

- 重试后模型丢失全部上下文，要从头理解任务
- 目录也要重建（git worktree 重拉，慢且可能失败）

让 Session 与目录挂在工单上后，重试 = 在**同一会话同一目录**里继续，只是新开一个 Assignment 记录。这正是原型 `proto:docs/003-execution.md#Retry` 的表述：

> A retry ends the current Assignment and starts a new one in the same Executor Session, directory, branch and pull request.

### 3.2 为什么要给人留额外一槽

若无额外槽，当 maxWorkers 个工单都在跑时，人无法推进任何现有工单——他的消息只能排队等。

额外一槽保证：**新工作永远不能阻止人继续既有工作**。这是「人的优先级高于系统自主性」的具体实现。

### 3.3 为什么交接给人时立即释放槽位

交接后工单在等人，不占用算力。如果继续持槽，maxWorkers 会被大量「等待人」的工单占满，新工作无法启动。

### 3.4 为什么提问必须结构化

自由文本推断不可靠：

```
报告文本："这个改动会影响设置页，需要确认一下样式是否合适"
```

这是提问？还是陈述？模型自己都可能判断错。用 `attention` 字段显式提问后，工单阶段判定是纯机械的，不依赖文本理解。

### 3.5 为什么 prepare 失败会失败工单

prepare 通常做 `git worktree`、依赖安装等。失败意味着**环境不可用**，继续执行只会产出无效结果。明确失败并记录输出，比让 worker 在坏环境里乱跑更安全。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 重试不丢上下文 | Session/目录属于工单 |
| 人优先 | 额外槽位保证人不被系统阻塞 |
| 槽位不浪费 | 交接即释放 |
| 阶段可机械判定 | 报告结构化 |
| 环境失败早暴露 | prepare 失败即工单失败 |
| 隔离默认值清晰 | 环境变量是约定而非沙箱（明确声明） |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 一工单一会话一目录 | 无工单概念 | **新增** `superagent/executorCore.ts` |
| WorkerSlots | `spawnPolicyCore` 有并发上限（4，留 1） | **改造**：改为槽位管理，加入「人的额外槽」 |
| prepare 命令 | 无 | **新增** |
| 执行环境变量 | 有 `getBinaryEnv` 等 | **新增** 工单相关变量注入 |
| Report 结构化 | `agentSessionCore` 有 status | **改造**：从「会话状态」扩展为「工单报告」 |
| attention 结构化 | 无 | **新增** |
| 重试复用会话 | 无 | **新增** |

**Yuna 可复用部分**：`runIdeChatTurn` 已经是成熟的单轮执行体，Executor 只需在其外层包一层「工单上下文 + 目录 + 报告解析」，不需要重写循环。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| Session 归属 | 工单 | Assignment | 重试不需重建上下文与目录 |
| 人类槽位 | 额外一槽 | 与人共享上限 | 新工作不能阻塞人 |
| 等人工单槽位 | 释放 | 保持占用 | 否则上限被「等人」占满 |
| 提问方式 | 结构化字段 | 文本推断 | 文本推断不可靠 |
| 隔离强度 | 约定（非沙箱） | 真沙箱 | 明确声明，避免误解 |
