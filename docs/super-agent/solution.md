---
pulse_change: super-agent-kernel
workflow: solution
solution_version: 1
status: draft
---

# Yuna IDE 内核改造为 Super-agent 技术方案

> **本文是决策总纲**（目标、差距、架构选型、阶段划分、验收标准）。
> **实施细节见颗粒化设计文档**：[design/00-overview.md](design/00-overview.md) —— 共 49 篇（索引 1 + 端到端链路 5 + 横向设计点 43），每个功能点单独一篇，含「采用什么设计 / 什么方案 / 为什么 / 有何好处 / 原型证据 / Yuna 落点」。与文章的逐节对照见 [design/article-alignment-audit.md](design/article-alignment-audit.md)。
> **端到端链路**（从点击界面到 Agent 开始开发）见 [design/26-flow-end-to-end.md](design/26-flow-end-to-end.md)。
> **开发执行流程**：[dev/00-dev-flow.md](dev/00-dev-flow.md) —— 契约先行 + 三泳道并行 + 7 阶段 66 个 WP，含逐 WP 的依赖、产出、验收与并行调度表。
> **实机测试方案**：[test/00-test-plan.md](test/00-test-plan.md) —— 160 个用例，**全部真实调用模型**，覆盖 design 47 篇的每个功能点，含测试基建、执行脚本与证据留存规范。
> 四者冲突时：决策看本文，设计与实现看 design 目录，排期与分工看 dev 目录，验收标准看 test 目录。

## 1. 背景与目标

### 1.1 缘起

DeepSeek Harness 团队提出的 Super-agent 架构（双层 Router/Worker、事件驱动 Trigger、订阅直通 Thread、全双工 ReAct、计算/状态/环境分离、外部 Watchdog）定义了一种"持续在线、跨会话连续、并发响应环境事件"的 Agent 形态。本文评估 Yuna IDE 现有内核与该形态的差距，并给出改造方案。

**本文的关键输入**：除了架构文章本身，还研读了官方原型仓库 `deepseek-ai/dsh-superagent-prototype`（下文简称「原型」）。该仓库把文章的设计落成了可运行代码与完整文档，多处与我们此前的假设不同，已在正文逐条标注。凡标注「**原型实测**」的段落，均以该仓库代码/文档为依据。

### 1.1.1 原型给出的最重要修正

在深入原型之前，本文档曾按文章的抽象描述设计了 Trigger / Thread / Router / Worker 四层结构。原型表明真实设计比这更收敛，且有四处关键差异：

| 我们曾假设 | 原型实际做法 | 影响 |
|---|---|---|
| Router 与 Worker 是「双层架构」两个会话角色 | 术语是 **Main Session（orchestrator）+ Executor Session（worker）**，本质相同，但 Main Session 明确「只路由、不做技术决策」 | 语义更窄，避免 Main Session 变成第二个执行者 |
| 核心单元是 Thread | 核心单元是 **Ticket（工单）**：一个授权的工作单元，拥有自己的 Executor Session 与目录 | 这是最关键的修正 —— 界面与数据模型都应以 Ticket 为中心 |
| 订阅关系在做「路由」 | 订阅只做 **fan-out（上下文投递）**，**永不路由**；路由由 Correlation 之外的单一路径完成 | 订阅与授权彻底分离，权限由 Mandate 承担 |
| 一个 Trigger 只对应一个任务 | 一个 Trigger 可 **fan-out 到多个订阅的 Ticket**，同时进入 Eval 判断是否开新工单 | 并发与关联性是天然支持的 |

### 1.2 核心结论

Yuna 的内核**已具备 Super-agent 所需的绝大部分零件**，但缺少把这些零件组织成"同一个连续实体"的那一层：

| 能力 | 现状 | 判定 |
|---|---|---|
| 线程级并发（同线程串行、跨线程并行） | `runningTurns` 以 threadId 为隔离键，每线程持有独立 AbortController | 已有 |
| 线程级事件总线（一对多订阅） | `subscribeIdeChatThreadEvents` 已是一对多订阅表 | 已有 |
| 外部渠道接入（IM/群聊） | OpenClaw Gateway + 自研渠道适配器，消息直接进入统一 chat 运行时 | 已有 |
| 后台作业与结果回投 | `asyncJobManagerCore` 状态机 + 结算后自动开新轮 | 已有 |
| 进程级看门狗与自愈 | Gateway heartbeat / liveness / 重启治理 / 父进程看门狗 | 已有 |
| 定时任务 | `IdeSchedulerService` 30s 心跳 | 已有 |
| **常驻 Router 层** | 无；每个入口直接 `dispatchTurn → runIdeChatTurn` | **缺失** |
| **Trigger 统一抽象** | 无；各入口各自构造消息 | **缺失** |
| **Thread 多对多订阅路由** | 仅 threadId → sinks，无 worker 订阅语义 | **部分** |
| **全双工 ReAct** | 工具串行 await，60s 才转后台 | **部分** |
| **计算/状态/环境分离** | JSONL 单机权威，Electron 退出即停 Gateway | **缺失** |

### 1.3 根因

当前所有输入路径的终点都是同一个函数，中间没有任何一层做"该不该做、该交给谁、和哪些正在进行的任务有关"的判断：

```
IM 渠道  → ChannelTurnRunner.resolveThread → runIdeChatTurn
IDE 对话 → chat:send → dispatchTurn      → runIdeChatTurn
定时任务 → IdeSchedulerService        → dispatchTurn → runIdeChatTurn
后台结算 → 后续轮派发出口              → dispatchTurn → runIdeChatTurn
```

证据：[chatRpc.ts](/d:/code/me/yuan-platform/src/main/utils/nodeServer/server/ideAsync/chatRpc.ts#L6720) `dispatchTurn`、[ChannelTurnRunner.ts](/d:/code/me/yuan-platform/src/main/utils/nodeServer/server/channels/ChannelTurnRunner.ts#L50)、[IdeSchedulerService.ts](/d:/code/me/yuan-platform/src/main/utils/nodeServer/server/scheduler/IdeSchedulerService.ts#L52)。

文章的关键论断是：**连续性与吞吐量的权衡必须靠分层解决，不能靠提示词工程解决**。Yuna 目前只能靠提示词内的自动升级判定（`decision.route === 'team'`）弥补，等于把 Router 职责塞进每个 Worker 的提示词里。

### 1.4 目标

在不破坏现有 IDE 对话体验的前提下，把内核改造为：

1. **连续**：用户在不同信道（IDE 面板、IM、GitHub）与同一个 Agent 交互，无需思考"哪个会话有哪段上下文"。
2. **高效**：多个复杂任务并行推进，前台对话不被后台任务阻塞。
3. **主动**：持续观察环境事件（消息、CI、cron），主动推进值得处理的事项。
4. **持久**：计算、状态、执行环境三者解耦，IDE 窗口关闭后 Agent 仍在运行。

### 1.5 已确认的决策（用户口径）

| 议题 | 决策 |
|---|---|
| 存储/计算/环境 | **完整存算分离**：计算无状态化、会话状态入库、执行环境留在端侧由轻量 daemon 接入 |
| Router 与 Worker 模型 | **默认共用同一模型**，但可配置，参照 IDE 已有的辅助任务模型设置（`agent.auxiliaryModelPolicy`）分档语义 |
| **前端界面** | **不在现有 UI 内开发**，新增 Harness 专属前端界面：视觉完全继承 IDE 主题令牌，入口与 IDE 入口在 Dock 中并列齐平（见第 10 章） |
| 交付形态 | 先出完整技术方案文档，评审通过后再排期实施 |

## 2. 范围与非范围

### 2.1 范围

- 新增 Trigger 统一抽象层与 Thread 键推导规则。
- 新增常驻 Router 层（独立会话、受限工具集、批处理分派）。
- 将线程事件总线升级为 Thread ↔ Worker 多对多订阅路由。
- 全双工 ReAct：`start()/stop()` 异步工具语义。
- 计算/状态/执行环境三层解耦（完整存算分离）。
- 外部 Watchdog 会话（任务级进展监控）。
- Router / Worker 模型分档配置项。
- **Harness 专属前端界面**：新增 `surface=harness` 独立窗口与独立 HTML 入口。

### 2.2 非范围

- **不在现有 agent / editor 布局内新增 Harness 功能**：现有界面保持原有职能不变，仅作为「人与单个会话交互」的入口之一。
- 不做公网暴露；云端服务仅本机/局域网或私有部署。
- 不改造 OpenClaw 正向链路（`GatewayManager` 客户端行为不变）。
- 不改动现有单轮 Agent Loop 的停止条件语义（`agentLoopCore` 无步数上限口径保留）。
- 不重写会话 JSONL 格式（升级为可迁移的增量扩展，不做破坏性重构）。
- 不引入新的第三方 Agent 框架。

## 3. 现状与约束（代码依据）

### 3.1 单轮主循环

- 入口 `runIdeChatTurn`，由 chatRpc 以 fire-and-forget 方式启动，不阻塞 HTTP 响应。
- 循环不自写 while，交由 AI SDK `streamText` 多步引擎驱动；默认无步数上限（`stopWhen: createAgentLoopStopCondition`，主轮 `Infinity`），受 deadline / abort 硬门约束。
- 单轮工具集默认上限 50 步（`DEFAULT_AGENT_MAX_STEPS`），设置域显式配置 `maxToolRounds` 时收缩为兜底。
- 工具执行是**顺序同步 await**（`executeToolCalls` 的 `for + await`），工具返回前该步阻塞。

证据：[ideChatService.ts#L20874](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/ideChatService.ts#L20874)、[ideChatService.ts#L23416](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/ideChatService.ts#L23416)、[ideChatService.ts#L2429](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/ideChatService.ts#L2429)、[agentLoopCore.ts#L52](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/core/agentLoopCore.ts#L52)、[turnPrimitives/index.ts#L177](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/turnPrimitives/index.ts#L177)。

### 3.2 会话与线程模型

- 以文件 JSONL 为权威存储，路径 `<root>/<workspaceKey>/<threadId>.jsonl`；每条 entry 带 `parentId` 链支持分支。
- 写入为"内存权威 + 防抖落盘 + 按文件串行锁"。
- 会话六态机：`running / waiting_input / completed / failed / stopped / closed`；重启时孤儿 running 收敛为 failed。
- 同 threadId 串行、跨 threadId 并行；每线程另有 FIFO 待发队列 `pendingQueues`。

证据：[sessionJsonlCore.ts#L28](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/session/sessionJsonlCore.ts#L28)、[chatRpc.ts#L1002](/d:/code/me/yuan-platform/src/main/utils/nodeServer/server/ideAsync/chatRpc.ts#L1002)、[chatRpc.ts#L5155](/d:/code/me/yuan-platform/src/main/utils/nodeServer/server/ideAsync/chatRpc.ts#L5155)。

### 3.3 事件总线

- `ideChatThreadEventBus` 提供 threadId → sinks 的一对多订阅（快照遍历、异常隔离）。
- 事件推送先通知线程订阅者，再经 `pushIdeChatEvent` 发窗口；无窗口时回退宿主，再无则静默丢弃（关键约束）。

证据：[ideChatThreadEventBus.ts#L20](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/ideChatThreadEventBus.ts#L20)、[ideChatThreadEventBus.ts#L51](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/ideChatThreadEventBus.ts#L51)。

### 3.4 后台作业

- `asyncJobManagerCore` 维护 `running / completed / failed / cancelled` 状态机，结算后由投递队列"恰好一次"回投会话。
- `run_command` 默认前台等待，超 60s 自动转后台（阈值常量 `DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS`），也可 `async:true` 立即后台化。
- `asyncJobRpc` 仅暴露 `snapshot` / `cancel`，worker 型作业不可取消。

证据：[asyncJobManagerCore.ts#L138](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/asyncJobManagerCore.ts#L138)、[asyncJobManagerCore.ts#L210](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/asyncJobManagerCore.ts#L210)、[asyncAutoBackground.ts#L8](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/chat/asyncAutoBackground.ts#L8)。

### 3.5 Subagent

- 运行时实例按 threadId 分桶；深度上限 3、并发上限 4（预留 1 槽，有效 3）。
- 上下文隔离（独立 messages 拷贝 + 独立 system prompt）；剥离 Task 族与命令执行工具，禁止嵌套 spawn。
- 定位是**单任务内部拆解**，不是常驻 Worker 池。

证据：[spawnPolicyCore.ts#L60](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/subagents/spawnPolicyCore.ts#L60)、[spawnPolicyCore.ts#L63](/d:/code/me/yuan-platform/src/main/utils/aiRuntime/ide/subagents/spawnPolicyCore.ts#L63)。

### 3.6 渠道与外部接入

- OpenClaw Gateway 由主进程 `utilityProcess.fork` 拉起，是内嵌 agent 运行时。
- 渠道消息 → 统一 `ChannelMessageHandler`（8 秒批处理 + 去重 + 串行队列）→ `ChannelTurnRunner` → 同一 chat 运行时。
- 渠道会话与 IDE thread 是同一实体（binding store 持久化映射，TTL 30 天）；使用虚拟窗口 id `channel-win:*`，无需真实 IDE 窗口即可跑轮次。
- GitHub 目前只是 MCP 只读工具，**不是事件渠道**；邮件无实现。

证据：[process-launcher.ts#L177](/d:/code/me/yuan-platform/src/main/utils/openclaw/gateway/process-launcher.ts#L177)、[ChannelTurnRunner.ts#L50](/d:/code/me/yuan-platform/src/main/utils/nodeServer/server/channels/ChannelTurnRunner.ts#L50)。

### 3.7 常驻与自愈

- Gateway 有进程级 watchdog（延迟 30s 启动 + TCP/WS 探针）、心跳（60s 间隔 / 30s 超时 / 连续 4 次丢失）、重启治理（10 分钟内最多 4 次、指数冷却、熔断 10 分钟）、启动编排 3 次重试 + `doctor --fix`。
- 子进程有父死自退看门狗（250ms 轮询 ppid）。
- **主进程退出即停 Gateway，无外部守护接管**；`perfWatchdog` 是性能告警，不做进程重启。

### 3.8 存算分离已有地基

- `src/server` 已存在独立 Headless 服务：Express HTTP、健康检查、鉴权（OIDC / LDAP / 会话 / 设备令牌）、`bridgeSecure`（配对握手 / attestation / 断线重连 / JSON-RPC 通道）、备份与清理。
- 该服务当前只承载下载中心能力，但**鉴权与安全传输基建可直接复用**，是"完整存算分离"的现成起点。

证据：`src/server/auth/**`、`src/server/bridgeSecure/**`、[headless-server.md](/d:/code/me/yuan-platform/docs/headless-server.md)。

### 3.9 模型配置基线

- 已有 `agent.auxiliaryModelPolicy`（`judge` / `auxiliary` 两档，模式 `allow` / `session-provider` / `off`），主进程与渲染层共用同一份归一语义。

证据：[auxiliaryModelPolicy.ts](/d:/code/me/yuan-platform/src/shared/ide/auxiliaryModelPolicy.ts)。

### 3.10 硬约束

| 约束 | 来源 | 影响 |
|---|---|---|
| 无窗口时 `pushIdeChatEvent` 静默丢弃 | `ideChatService` 事件推送链 | 无头运行必须有承载身份，不能依赖窗口 |
| 同 thread 有 `chat-in-flight` 硬门 | `chatRpc` | Worker 订阅直通必须遵守同线程串行 |
| WS live 20k 尾部截断，不得作正文源 | `ideChatService` | 状态权威必须走持久化存储，不依赖流式缓存 |
| 主进程逻辑 TDD；严禁 mock / 占位 | 项目规则 | 新增核心逻辑必须配套单测 |
| 注释溯源禁令 + localhost 禁用 | `pnpm run rules:check` | 新增文件需通过规则校验 |

## 3A. 原型实测：领域模型与我们的映射

> 本章依据 `deepseek-ai/dsh-superagent-prototype` 的 `docs/001-domain.md`、`002-authorization.md`、`003-execution.md`、`005-panel.md`、`007-architecture.md`。

### 3A.1 原型的概念表（照录，用于对齐术语）

| 概念 | 定义 | 关键约束 |
|---|---|---|
| Source | 事件流；kind 是复用实现，instance 是一次配置 | 自带读位置与身份；重启不得重放事件 |
| Trigger | 一条不可变事件 | 属于一个或多个 Thread；同一 Trigger 接受两次只创建一张 Ticket（幂等单位） |
| Thread | 按时间排序的 Trigger 集合 | 同一时刻最多一个 Eval 在其上运行；可承载多张 Ticket |
| Correlation | 一个 Trigger 所属 Thread 之间的关系 | **只补充上下文，永不路由** |
| Channel | Thread 的写侧 | 一张 Thread 可有多个 Channel |
| Policy | 带版本的准入规则 + 各 Source 的分片 | 版本变化要通知受影响 Ticket，但不立即吊销 Mandate |
| Eval | 对一批 Trigger 的判定，分两层：**gate（确定性）+ assessment（模型）** | 无状态；输出 Decision |
| Mandate | accept 授予的内容：政策版本、范围、强度、命中规则、发送者身份 | 不可变；只有「人的 stop」能撤回 |
| Ticket | **授权工作的单元** | 只有 Eval 能创建；拥有自己的状态，不跟随 Executor Session |
| Assignment | Ticket 与一个 Executor 实例的绑定 | 一张 Ticket 随时间可有多个 |
| Subscription | Ticket 与 Thread 的多对多关系（由 Thread 持有） | 匹配的 Trigger **扇出**给所有订阅的 Ticket，不检查发送者 |

### 3A.2 与本文设计的术语映射

| 本文术语 | 原型术语 | 说明 |
|---|---|---|
| Router 层 | **Main Session**（`orchestrator`） | 只路由：转发 Trigger 与路由事实，不做技术决策 |
| Worker 层 | **Executor Session**（`worker`） | 一张 Ticket 一个 Session + 一个目录 |
| 任务（Task） | **Ticket** | 本文统一改用 Ticket |
| 事件（Trigger） | Trigger | 一致 |
| Thread 订阅 | Subscription | 一致，但语义更严格：只扇出上下文 |
| 准入判定的「程序层」 | **gate** | 确定性代码：谁可以发起工作、强度如何 |
| 准入判定的「语义层」 | **assessment** | 模型判定，逐条规则判断 |

**本文后续章节沿用原型术语**：Main Session / Executor Session / Ticket / Source / Eval / Mandate / Subscription。

### 3A.3 三条被原型验证/推翻的设计判断

**验证 1：Fast/Slow Path 两级过滤是正确的。**
原型的 gate 是纯确定性代码（检查发送者白名单、admission table 单元格），只有通过 gate 的候选才进入 assessment（模型）。与我们第 8.1 节的两级过滤一致。

**推翻 1：订阅不能用来路由。**
原文说「订阅直通已订阅的 Worker」。原型明确：**Subscription 只做 fan-out，永不路由**（`Rejected concepts`：`Correlation that routes → Subscriptions route` 被打回，改为「路由由单一决策点完成」）。这意味着我们的「fast path 直通」必须重新定义为「上下文投递」而非「任务派发」。

**推翻 2：核心单元不是 Thread，是 Ticket。**
这是最重要的修正。Thread 只是 Trigger 的时间容器，真正承载「谁在做什么、做到哪一步」的是 Ticket。界面、状态机、并发控制全部应以 Ticket 为中心。

### 3A.4 Ticket 阶段表（照录，界面直接复用）

每个 open Ticket 有且仅有一个阶段，自上而下第一个匹配者胜：

| 阶段 | 条件 | 面板标签 |
|---|---|---|
| person / delivery | 向 Executor Session 投递 Input 失败 | Input undelivered |
| person / answer | 存在待人工回答的问题（Attention） | Awaiting answer |
| person / review | 最新 Report 是 `ready` | Awaiting review |
| person / blocked, failed | 最新 Report 是 `blocked` 或 `failed`，且此后无人发消息 | Blocked · Failed |
| working / queued | 无 Assignment，或有 pending 的 | Queued |
| idle | 最新 Report 是 `waiting`，或 Assignment 已结束 | Waiting for a Trigger |
| working | 其余 | Working |

`person` 阶段意味着「没有人的输入就无法继续」。人工介入全部由这张表驱动：需要人的阶段才呈现动作按钮，其余阶段人无需介入（见 10.2.5）。

### 3A.5 原型的并发与恢复机制（可直接对齐实现）

| 机制 | 原型做法 | 对本文的修正 |
|---|---|---|
| 并发控制 | **WorkerSlots**：按配置上限分配槽位；**人的消息可用额外一槽**，且唤醒优先于新启动 | 保留「人优先」语义，比我方设计更细 |
| 后台工作 | 一轮结束仍有 shell 作业/子代理时，Ticket **保持槽位**并维持 working；**30 分钟上限**后杀 shell 作业并报 waiting | 明确 30 分钟硬上限 |
| 命令转后台阈值 | Executor 预设 **5 秒**（非我们设想的 60s）；子代理为 60s | **需修正我方 60s 假设** |
| 失败重试 | 瞬态 provider/网络失败重试 3 次；失败的 turn 在 15/30/60 秒后收续跑消息 | 与我们 continuation 机制同源 |
| 持久副作用 | **Effects 表**：命令在事务内 `enqueue`，提交后才执行；同 kind/key 只有一个行；失败指数退避 | 这是 Outbox + 效果队列，我方需对齐 |
| 重启恢复 | 按 Ticket 序号（oldest first）恢复中断的 Assignment，带恢复提示「先核查目录/git/远端再重复外部动作」 | 比我们的「孤儿 running 收敛为 failed」更精细 |
| 单实例 | `lockSync(stateDir)` 目录锁，防并发迁移/写 | 见第 3A.6 |

### 3A.6 关于「多主机」问题的探索结论

这是用户让我自行探索的问题。原型的答案很明确：

**原型是严格单实例架构。**

- `Runtime` 构造时先 `lockSync(machine.stateDir, { stale: 30_000 })`，再打开 SQLite；第二个进程拿不到锁即失败。
- 状态目录 `stateDir` 内含数据库、锁、命令 shim、agent git 配置、Ticket 工作目录。
- 部署文档要求**独立的 DeepSeek Harness profile**（`superagent`），「与你自己工作的 profile 分开，因为插件会改变进程级 PATH 与 git 设置，且需要独立重启与升级」。
- `scripts/dsh-superagent` 明确「拒绝重复实例，包括在本脚本之外启动的」。
- 没有任何 VM / remote / multi-machine 的概念。

**结论**：原型没有解决「多主机」，因为它不需要 —— 它是一个「一个仓库、一个团队、一台机器」的部署。

**据此确定首期方案：完全对齐原型，单实例部署；多主机列为后续扩展。**

1. 首期直接复用原型的「单实例目录锁」作为自我保护，不做主机/子机。
2. 数据模型预留 `nodeId` 入参（Ticket id / threadKey / 订阅表列），首期恒为单值；扩展时只需改入参取值与加分区过滤，不需重构。
3. 扩展多主机时，Ticket 归属必须**显式分区**，不能依赖隐式路由 —— 因为原型的 Single Main Session 假设在一台机器上。

### 3A.7 面板设计（原型已验证的界面原则）

原型面板 `005-panel.md` 提出的原则，可直接采纳为本文第 10 章的设计依据：

1. **打开面板按序回答三个问题**：① 现在有需要我处理的事吗？② 系统健康吗、在做正确的事吗？③ 某件工作的历史（Trigger → Eval → Ticket）是什么？
2. **先列需要人的，健康状态不占空间**（`Quiet by default`）。
3. **一个概念只放一处**：Source 状态在 Source，Thread/Trigger 在 Trigger，Decision 在 Eval，Ticket 在 Execution；Overview 只做汇总与跳转，不变成第二个详情页。
4. **诚实状态**：数字必须等于它链接的列表长度，状态之间不得互相矛盾。
5. **标签说「在等谁、需要什么」**，不暴露内部状态码。
6. **默认安静**：健康状态不占额外空间；一次性网络错误不足以成为问题。
7. **使用同一套设计令牌与控件行为**（对应我们的 `--void-*` 约束）。

**与我们第 10 章的差异**：原型用**六个标签页**（Overview / Source / Trigger / Eval / Execution / Settings）而非我们设计的「任务列表 + 详情 + 底部通道」三区。原型更偏「审计与运维」，我们更偏「任务调度」。建议：**保留原型的六页信息架构作为骨架**（因为它把「一个概念只放一处」执行得很彻底），把「主对象」从 Thread 换成 Ticket。

## 4. 需求澄清结果

| 议题 | 结论 |
|---|---|
| 是否另起一套 Agent 内核？ | 否，复用现有 `runIdeChatTurn` 与线程并发模型，只在其上增加路由层 |
| 核心单元是什么？ | **Ticket（工单）**，非 Session。Session 是实现细节，Ticket 是授权工作单元（原型实测修正） |
| Main Session 是否执行具体任务？ | 否，只路由：转发 Trigger 与路由事实，不做技术决策；工具集排除执行类 |
| Executor Session 是否直接与用户交互？ | 否，报告与问题经 Main Session 转发到原会话 |
| 订阅是否用于路由？ | **否，订阅只做 fan-out（上下文投递）**；权限由 Mandate 承担（原型实测修正） |
| 是否区分模型档位？ | 默认共用，可配置；沿用 `auxiliaryModelPolicy` 的分档与归一语义 |
| 存算分离做到什么程度？ | 完整：计算无状态化、状态入库、环境端侧 daemon |
| 是否保留现有 IDE 会话视图？ | 保留，但会话降级为实现细节；新增以 Ticket 为中心的调度视图 |

## 5. 目标架构

### 5.1 分层职责（按原型术语重述）

```
┌──────────────────────────────────────────────────────────┐
│ Source 层（已存在，需补齐）                                │
│ GitHub · IM/群聊 · IDE 对话 · cron · CI                   │
│ 职责：翻译事件 → Trigger，维护自己的读位置与身份            │
└────────────────────────┬─────────────────────────────────┘
                         │ Trigger（不可变，幂等）
┌────────────────────────▼─────────────────────────────────┐
│ Engine（核心，新增）                                       │
│ Intake → Evals → Tickets → Assignments → Replies          │
│ 唯一写入者：Trigger / Thread / Decision / Ticket / Assignment│
└────────────────────────┬─────────────────────────────────┘
          │ gate + assessment          │ Assignment
┌─────────▼──────────┐      ┌──────────▼──────────────────┐
│ Main Session        │      │ Executor Session（执行）     │
│ (Router, 常驻)      │      │ 一 Ticket 一 Session 一目录  │
│ assessment + 路由   │      │ 完整工具 + 后台作业          │
└────────────────────┘      └─────────────────────────────┘
                         │
┌────────────────────────▼─────────────────────────────────┐
│ 底座：Store(SQLite) · Effects(持久副作用) · Outbox(外发)   │
└──────────────────────────────────────────────────────────┘
          ┌───────────────────────────────────┐
          │ Watchdog（External Control Loop）  │
          │ 独立 Session · 定时巡检进展 · 偏离 │
          └───────────────────────────────────┘
```

**关键结构性差异（相对早期设计）**：

1. **Main Session 之上没有第三层**。Engine 是纯同步的领域核心（不在 Eval 里跑 LLM），Main Session 是一个常驻 Session，负责把候选卡片 steer 进自己的 turn 做 assessment 与路由。文章称这一层为 Router 层。
2. **订阅不参与派发**。Trigger 进来先存一次，再 fan-out（扇出）给订阅了其 Thread 的 Ticket（这些 Ticket 的 Executor 自行判断范围内的跟进），**同时**进入 Eval 判断是否开新 Ticket。两条路径并行。
3. **权限与上下文彻底分离**：Subscription 只给上下文，Mandate 才给权限。
4. **Watchdog 在主系统之外**。它不共享 Engine 状态机，用定时消息驱动，既能读健康项做基础设施巡检，也能用模型判断工单是否「有实质进展」（见 [design/14-watchdog.md](design/14-watchdog.md)）。

> 早期曾有一版「交互信道层 / 路由层 / 执行层 / 底座」的四层表述，已被本节的五层结构取代，不再保留。主要差异：旧版把「任务分派」与「订阅直通」画成同一条边（暗示订阅承担派发职责），新版明确订阅只做上下文扇出。

### 5.3 新增模块清单（对齐原型分层）

| 模块 | 位置（建议） | 职责 | 原型对应 |
|---|---|---|---|
| Trigger 归一化 | `superagent/triggerCore.ts` | 各来源事件 → 统一 Trigger | `src/sources/*` 的翻译层 |
| Thread 键推导 | `superagent/threadKeyCore.ts` | 稳定 threadKey | `src/core/model.ts` 的 `threadKey` |
| **Engine** | `superagent/engine.ts` | 唯一写入者；`Intake/Evals/Tickets/Assignments/Replies` 五个 part | `src/core/engine.ts` |
| gate（准入） | `superagent/gateCore.ts` | 白名单 + admission table，确定性代码 | `src/policy.ts` 的 `gate` |
| assessment（研判） | `superagent/assessorCore.ts` | 模型逐规则判定 | `src/app/assessment.ts` |
| 订阅表（fan-out） | `superagent/subscriptionRegistry.ts` | Ticket ↔ Thread 多对多，**只投递不路由** | `src/core/tickets.ts` |
| **Effects（持久副作用队列）** | `superagent/effectsCore.ts` | 事务内入队、提交后执行、指数退避 | `src/app/effects.ts` |
| **Outbox（外发）** | `superagent/outboxCore.ts` | 消息回执 + 有序发送 + 丢弃记录 | `src/app/outbox.ts` |
| Main Session 编排 | `superagent/orchestratorSession.ts` | 常驻会话、候选 steer、批处理 | `src/app/notices.ts` |
| Main Session 工具集 | `superagent/orchestratorTools.ts` | 仅路由/查询/回复，**无执行工具** | `src/app/tools/main.ts` |
| Executor 编排 | `superagent/executorCore.ts` | 一 Ticket 一 Session 一目录 + WorkerSlots | `src/executor/dsh.ts` |
| 链式召回 | `superagent/chainRecallCore.ts` | Inline & Spill 多跳检索 | `src/app/resources.ts` |
| Watchdog 会话 | `superagent/watchdogSession.ts` | 任务级进展巡检 | 文章第 6 节（原型未实现） |
| 模型档位配置 | `src/shared/ide/superAgentModelPolicy.ts` | Main/Executor 模型分档 | `Sessions.ensure` 按角色取模型 |
| 云端会话服务 | `src/server/agent/**` | 无状态计算 + 状态存储 | 原型为单机 |
| 端侧 daemon | `src/daemon/**` | 执行环境接入、无会话状态 | `SETUP_FIELDS` 与 execution environment |

## 6. 数据模型设计

### 6.1 Trigger（对齐原型）

```ts
/** 环境事件统一抽象（不可变，幂等） */
interface Trigger {
  /** 全局唯一 id（同输入必得同 id，供幂等） */
  id: string;
  /** 来源类别 */
  source: 'ide' | 'channel' | 'github' | 'ci' | 'cron' | 'async-job' | 'watchdog';
  /** 来源实例标识（渠道账号 / 仓库 / 任务 id） */
  sourceId: string;
  /** 触发者标识（用户 / 机器人 / 系统） */
  author: string;
  /** 事件所属对象 id（消息 id / PR 号 / 评论 id / 任务 id） */
  objectId: string;
  /** 可推导的线程键（来源 + 会话容器） */
  threadKey: string;
  /** 是否直接寻址到 Agent（mention / direct），gate 依赖此字段 */
  addressed?: 'mention' | 'direct' | undefined;
  /** 原始结构化载荷（Source 自有语义，核心不解释） */
  payload: Record<string, unknown>;
  /** 到达时间戳 */
  receivedAt: number;
}
```

**关键约束（原型实测）**：
- Trigger 的幂等单位为「同一 Trigger 被接受两次只创建一张 Ticket」。
- Trigger 与 Thread 的 `meta` 属于 Source，核心不解释其内容。

### 6.2 Thread 键推导规则

| 来源 | threadKey 构成 | 说明 |
|---|---|---|
| GitHub PR | `github:pr:<repo>:<number>` | 同一 PR 的评论/CI 结果归为同一 Thread |
| GitHub Issue | `github:issue:<repo>:<number>` | Issue 与 PR 分离 |
| IM 话题 | `channel:<type>:<accountId>:<chatId>:<topicId>` | 有话题按话题，无话题按 chatId |
| 邮件串 | `mail:<accountId>:<threadId>` | 标准邮件串标识 |
| IDE 会话 | `ide:thread:<threadId>` | 沿用现有 threadId，保持兼容 |
| cron 任务 | `cron:<taskId>` | 同一任务的多次运行归为相邻 Trigger |
| CI 运行 | `ci:<repo>:<runId>` 或挂到 PR Thread | 有 PR 关联时并入 PR Thread |

规则要点：threadKey 必须**确定性可重算**，不得依赖内存状态；同一对象在不同进程重启后必须算出相同 key。

### 6.3 Ticket（核心工作单元，原型实测修正）

**这是本次最重要的数据模型修正**：核心单元是 Ticket，不是 Session。Session 是实现细节。

```ts
/** 工单：授权工作的单元 */
interface Ticket {
  /** 工单 id */
  id: string;
  /** 创建它的 Trigger，以及该 Eval 批次内的全部 Trigger */
  origin: { triggerId: string; triggerIds: string[] };
  /** 授权（不可变） */
  mandate: Mandate;
  /** 执行面：Executor 选择的结果 */
  execution: { name: string; directory: string; assignment?: string };
  /** 它所跟随的 Thread（own 表示它开启了该 Thread） */
  follows: Array<{ thread: string; own: boolean; closed?: { at: string; outcome: string } }>;
  /** 待投递/已投递/token 化后的输入 */
  inputs: Input[];
  /** 最后一次 Assignment 的报告 */
  latestReport?: { state: ReportState; at: string; text?: string };
  /** 投递失败记录（成功投递/新 Assignment/工单结束即清除） */
  delivery?: { error: string; at: string };
  /** 结束记录（有值即已结束） */
  ended?: { at: string; by: string; reason: string; outcome: string };
  /** Executor Session id（一 Ticket 一 Session） */
  workerSessionId: string;
}

/** 授权：accept 授予的内容，不可变 */
interface Mandate {
  /** 政策版本 */
  policyVersion: string;
  /** 范围 */
  scope: string;
  /** 强度：明确 / 推断 */
  strength: 'explicit' | 'inferred';
  /** 命中的规则 */
  matchedRules: string[];
  /** 发送者在该 Source 上的身份 */
  sender: string;
  /** gate 准入依据 */
  basis: { via: 'addressed' | 'followup' | 'admission' | 'bot'; row?: string };
}

/** 报告状态（Executor 向 Ticket 汇报的唯一结构化出口） */
type ReportState = 'progress' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'dropped';

/** 输入：投递给 Ticket 的上下文 */
interface Input {
  id: string;
  kind: 'trigger' | 'policy-change' | 'resume' | 'text';
  /** 是否由人撰写（waitsForPerson 依赖） */
  fromPerson?: boolean;
  at: string;
}
```

**与 Session 的关系**：`Ticket.workerSessionId` 指向一个 Executor Session。Ticket 有自己的状态机（见 3A.4），**不跟随 Session 状态**。这是原型的核心判断：「一张 Ticket 可以被移交、恢复、由多个 Executor 执行」。

### 6.4 订阅表（只投递，不路由）

```ts
/** Ticket ↔ Thread 多对多；由 Thread 持有，权威存储在 Store */
interface SubscriptionRegistry {
  /** threadKey → 订阅该 Thread 的 Ticket id 集合 */
  byThread: Map<string, Set<string>>;
  /** ticketId → 该 Ticket 订阅的 Thread 集合 */
  byTicket: Map<string, Set<string>>;
}
```

**语义硬约束（原型实测）**：
- 匹配的 Trigger **扇出**给所有订阅的 Ticket，**不检查发送者**。
- 扇出不授予任何新权限；每个 Ticket 仍受自身 Mandate 限制。
- 幂等：接受两次同一 Trigger 只创建一张 Ticket。

### 6.5 Main Session 记忆（链式召回）

```ts
/** 记忆项：链式召回的最小单元 */
interface MemoryItem {
  /** 对象 id（Trigger / Thread / Ticket 共用 id 空间） */
  id: string;
  /** 对象类型 */
  kind: 'trigger' | 'thread' | 'ticket';
  /** 摘要（注入上下文的短文本） */
  summary: string;
  /** 内联的下一跳关联对象 id */
  nextIds: string[];
  /** 完整内容的引用路径（Spill 到窗口外） */
  ref?: string;
}
```

## 7. 接口定义

### 7.1 Main Session 工具集（严格受限，对齐原型）

| 工具名 | 作用 | 说明 |
|---|---|---|
| `orchestrator_route` | 一次调用对多个等待中的候选做 accept/attach/stop/ignore | 各条目独立处理，一项被拒不阻断其余 |
| `orchestrator_eval` | 取候选的判定上下文 | 只返回上下文，不重复准入说明 |
| `orchestrator_eval_read` | 读 Thread/仓库上下文 | 只读，触发链式召回 |
| `orchestrator_eval_decide` | 提交判定结果 | 推断类需过 assessment |
| `orchestrator_prompts_save` | 保存提示词覆盖 | 仅显式人工请求时 |
| `orchestrator_read` | 读 prompts / 资源 | 只读 |

**硬约束（原型实测）**：
- Main Session 工具集**不含** `ask_user_question`、`present`、`plugin_manager` 等面向人的工具。
- 有守卫拒绝 `sleep`、超过 30 秒的 shell 超时、超过 5 秒的 job 等待 —— 因为阻塞的步骤会延迟新候选。
- 路由说明（routing note）上限 30 词。

### 7.2 渠道 → Router 入口

```
POST /ai/superagent/trigger
body: { source, sourceId, author, objectId, payload, rawText }
resp: { accepted: boolean, dispatch: 'ignore' | 'worker' | 'router', threadKey }
```

### 7.3 全双工工具语义

在现有工具层之上新增异步包装，不改变既有同步工具行为：

```ts
/** 异步启动工具：立即返回已启动通知，结果后续作为事件回投 */
interface AsyncToolStartResult {
  /** 后台作业 id */
  jobId: string;
  /** 固定返回 started 语义 */
  state: 'started';
}

/** 异步停止工具 */
interface AsyncToolStopResult {
  /** 目标作业 id */
  jobId: string;
  /** 是否成功终止 */
  stopped: boolean;
}
```

### 7.4 模型档位配置

沿用 `auxiliaryModelPolicy` 的分档归一语义，但**采用原型的「空值即默认」方案**（无额外 `enabled` 开关，避免出现「启用了但三个都空」的无意义状态）：

```ts
/** 单角色模型配置 */
export interface RoleModel {
  /** provider 标识 */
  provider: string;
  /** 模型 id */
  model: string;
  /** 推理强度（可选） */
  reasoningEffort?: string;
}

/** Super-agent 角色模型配置：每项可空，空表示用 profile 默认模型 */
export interface SuperAgentRoleModels {
  /** Main Session（orchestrator）模型 */
  orchestrator: RoleModel | null;
  /** Executor（worker）模型 */
  worker: RoleModel | null;
  /** Watchdog 模型（本期未实现时保持 null） */
  watchdog: RoleModel | null;
}

/** 缺省：全部共用 profile 默认模型 */
export const DEFAULT_SUPER_AGENT_ROLE_MODELS: SuperAgentRoleModels = {
  orchestrator: null,
  worker: null,
  watchdog: null,
};
```

**关键实现约束（原型实测）**：

1. **只在新建会话的首请求前注入**，已有请求头或模型选择事件的会话不覆盖。
2. **不得调用会改全局默认的选择方法**——原型注释明确「Avoid selectModel because it mutates the global DSH default；inject the selection for the initial request only」。
3. **通过追加「模型选择」事件注入**，与用户手动切模型走同一路径。
4. **注入只影响初始请求**，一旦产生请求头或模型选择事件即停止注入，允许用户后续手动覆盖。

详见 [design/23-role-models.md](design/23-role-models.md)。

**Yuna 特别注意**：project_memory 已记录「Provider runtime synchronization must include `reconcileDefaultModelToStoreDefault()` to auto-correct main model binding」——新增角色模型配置必须存于独立设置键，避免被 reconcile 逻辑覆盖。

## 8. 关键流程

### 8.1 Trigger 生命周期（五段）

1. **归一化**：入口事件 → `Trigger`（补齐 source / threadKey / objectId）。
2. **准入过滤**：程序层 Fast Path（来源白名单、群组范围、机器人/用户白名单、去重）→ 语义层 Slow Path（LLM 判定是否需要行动，策略以提示词维护）。
3. **归属路由**：算 threadKey → 查订阅表。
   - 命中 → Fast Path，程序扇出给订阅该 Thread 的全部工单，不经 Main Session 转发。
   - 未命中 → Slow Path，进入 Router 判定。
4. **Router 决策**：忽略 / 派给已有 Worker / 新建 Worker。
5. **执行与回报**：Worker 独立推进，关键结论汇报 Router，Router 统一外发。

### 8.2 订阅扇出（含冲突自解）

> 文章原词为「订阅直通」。原型明确订阅不承担路由，只做上下文投递，因此本文统一改称「扇出（fan-out）」，详见 [design/06-subscription.md](design/06-subscription.md) 第 5 节。

- 一个 Worker 可订阅多个 Thread；一个 Thread 可被多个 Worker 订阅。
- 多个 Worker 因共享工作环境（如同一 PR）发生交集时，该 Thread 新事件同时扇出给所有订阅者，无需点对点通信即可自行发现冲突。
- Worker 若发现新事件超出当前任务范围，可**取消订阅并交回 Router**。此反馈回路是必需项——缺失会导致误订阅的 Worker 永久接收无关消息。

### 8.3 批处理合并

Router 单会话在上一轮推理期间到达的 Trigger 自动积压，下一轮一次性注入。因 Router 每步是"长输入、短输出"，合并后 Prefill 阶段并行计算，单次请求耗时增长远慢于批处理规模，从而摊薄单个决策成本。

落地方式：复用 `IdeSchedulerService` 的 30s 心跳骨架改为 Router 驱动循环，或直接以 Router 会话的轮末钩子在下轮组装时合并 `pendingTriggers`。

### 8.4 Inline & Spill 与链式召回

- **Inline**：近期很可能用到的信息直接内联（紧密关联对象 id、时空相邻内容、内容前 N 字）。
- **Spill**：超窗口预算或低频内容留在窗口外，窗口内保留引用 + 摘要，模型按需调用工具读取。
- **链式召回**：每次召回的对象结果本身内联下一跳关联对象 id，模型可沿引用图逐跳展开。

### 8.5 全双工 ReAct

```
模型调用 start(tool, args)
  → 立即返回 { state: 'started', jobId }
  → 循环不等待该工具，继续处理新输入
  → 后台完成后，结果作为新事件消息投递进会话
模型可调用 stop(jobId) 主动终止超长后台命令
```

与现有 `asyncJobManagerCore` 的衔接：作业状态机与"结算后回投"链路已具备，主要改造点是把"60s 阈值兜底"升级为"模型可主动选择"，并把异步工具纳入 Router/Worker 工具集。

### 8.6 Watchdog

- 独立会话，定时消息驱动，构成主系统外的 Control Loop。
- 职责一：基础设施故障（接口报错、状态恢复失败）——复用现有 Gateway 自愈能力。
- 职责二：**任务级语义巡检**——由模型判断各 Worker 是否有实质进展、方向是否偏离目标；发现异常时介入修复。
- Watchdog 自身是具备完整工具能力的会话，维护者可用自然语言询问故障原因、在线调整主系统行为。

## 9. 存算分离设计（完整）

### 9.1 三层解耦

| 层 | 现状 | 目标 |
|---|---|---|
| 计算（Agent Loop） | Electron 主进程内 | 云端无状态弹性容器，可水平扩展/重启/替换 |
| 状态（Session） | 单机 JSONL 文件 | 持久化存储服务（SQLite/Postgres），计算侧无本地会话状态 |
| 环境（代码仓/工具链） | 与 Agent 同机 | 留在端侧，由轻量 daemon 按需接入执行命令 |

### 9.2 迁移路径

**阶段 A：抽取存储接口**  
把 `sessionJsonlCore` 的读写抽象为 `SessionStore` 接口（`load / append / list / subscribe`），JSONL 作为首个实现。计算侧只依赖接口，不依赖文件路径。

**阶段 B：计算进程外置**  
把 `runIdeChatTurn` 及其依赖从 Electron 主进程剥离到独立的 Agent 运行时进程，通过 RPC 与 Electron 通信。Electron 退化为客户端。复用 `src/server/bridgeSecure` 的配对/attestation/重连通道。

**阶段 C：端侧 daemon**  
在用户机器部署轻量 daemon（无会话状态），只负责执行命令与返回结果。云端 Agent Loop 按需连接，读取执行环境上下文。daemon 侧不保存任何会话/凭据明文。

**阶段 D：状态服务化**  
会话状态迁入独立存储服务，支持多实例共享、跨设备连续。

### 9.3 与现有代码的衔接点

- `src/server` 已具备鉴权、配对、attestation、断线重连——阶段 B 可直接复用。
- `sessionJsonlCore` 的 `SessionStore` 接口抽取是阶段 A 的核心交付物。
- `pushIdeChatEvent` "无窗口静默丢弃"的约束，在阶段 B 后由"无头身份 + 事件外发通道"承接。

### 9.4 安全与隐私

- 云端 Agent Loop 被攻破时，端侧 daemon 必须限制影响面：daemon 侧强制命令白名单与能力分域。
- 凭据不得进入模型上下文：daemon 侧提供"凭据代理"——模型只能执行使用凭据的命令，无法读取凭据明文。
- 跨设备连接强制双向 attestation（复用 `bridgeSecure/attestation`）。

## 10. Harness 专属前端界面（独立开发）

### 10.1 定位与必要性

Super-agent 的核心改造是**让 Session 不再是用户的认知负担**。如果 Harness 的界面仍嵌在现有 agent 布局的会话列表里，那就等于把「一个会话一个入口」的旧心智模型又带回来了——用户依然要在会话之间切换，只是底层改成了 Router/Worker。

因此 Harness 必须有独立界面，且该界面的**主对象是任务（Task）而不是会话（Session）**。现有 IDE 界面保持原职责（人写代码、与单个会话对话），Harness 界面承担跨信道、跨任务的统一调度视图。

### 10.2 设计思路（页面为什么这样设计）

这是本章最关键的部分：先讲清「用户打开这个界面时，看到的是什么、为什么」。

#### 10.2.1 首先否掉的是"聊天列表"

直觉方案是把 Harness 做成"更多会话的聊天窗口"。但这恰恰是要摆脱的东西。文章第 8.2 节已经指出：**以聊天窗口为中心的交互是路径依赖的结果**。如果新界面还是聊天列表，那么：

- 用户仍需逐条点进会话去推动工作 → 人没有上移到决策层；
- 多任务并行时，聊天列表无法表达"任务之间的关联"（同一 PR 上的两个任务、被同一事件触发的三个 Worker）；
- 主动性无处呈现 —— 后台自己推进的动作，在聊天流里只是一条条孤立消息。

#### 10.2.2 用户的第一眼不该是对话，而是"系统正在做什么"

IDE 界面的第一眼是输入框（等你说话）。Harness 界面的第一眼应该是**当前正在推进的事**。因为 Super-agent 的默认状态是"已经在干活"，人打开界面是为了**验收与传统筹**，而不是从零下达指令。

由此确定三层信息密度，从粗到细：

| 层级 | 回答的问题 | 视觉载体 |
|---|---|---|
| 第一层：全局态势 | 现在有几件事在跑？有没有卡住的？ | 顶栏状态条 + 任务卡片的阶段色带 |
| 第二层：单任务 | 这件事做到哪一步了？涉及哪些信道？ | 任务详情：阶段 + 订阅 Thread + 时间线 |
| 第三层：证据 | 具体调了什么工具？输出了什么？ | 可折叠的实时输出区 |

**默认只展示第一层和第二层**。第三层永远折叠 —— 这是「Worker 的冗长推理不直接外发」在界面层的对应设计。

#### 10.2.3 主轴是时间，不是会话

单个任务的详情页里，最核心的视图是**时间线**：一条 Thread 上先来了什么事件、Agent 做了什么决策、派给了哪个 Worker、产出了什么结论。

这是会话界面结构上做不到的事 —— 会话界面里，跨信道的因果链被切碎在不同会话里。时间线把「环境事件 → 决策 → 动作 → 结论」还原成一条线，人才能一眼判断「它做对了没有」。

#### 10.2.4 底部通道：人对全局说一句话，但 Router 不「拆解任务」

底部那个 Router 通道，不是普通聊天框。它的语义是：**人对着全局说一句话，由系统按消息的归属决定去向**。

但它**不是**「Router 拆解后分发给多个 Worker」。文章 2.1 节强调 Router「无需介入单任务内部的拆解」；原型进一步规定，落到某工单 Thread 上的人消息由**该工单的 Executor** 决定是否属于自己（`workerDecides` 规则，见 [design/37-tool-contracts.md](design/37-tool-contracts.md) 3.3 节），Main Session 对已有工单的跟进只能 stop。

因此底部通道的两种语义：

| 这句话指向什么 | 去向 | 谁处理 |
|---|---|---|
| **已有工单**（提到某 Thread、某 PR、或回复某工单的上下文） | 作为 Trigger 挂到对应 Thread，扇出给订阅它的工单 | 各 Executor 自行判断范围；超出范围的交回 |
| **新任务** | 进入 gate → assessment | Main Session 只做研判与建单，不做拆解 |

典型用法：

- 人：「这个 PR 的评审先停一下」→ 挂到该 PR 的 Thread → 扇出给订阅工单 → Main Session 的 stop 工具执行
- 人：「这几件事都改方案 B」→ 挂到对应 Thread → 各工单的 Executor 分别判断「方案 B 对我的范围意味着什么」

这与「逐个会话去改」是本质区别：**交互次数从 O(任务数) 降到 O(1)**，但「理解这句话对每个任务意味着什么」仍由各 Executor 在自己的完整上下文里完成，而不是 Router 代劳。

#### 10.2.5 人工介入由 Ticket 阶段驱动，不设「逐步确认」模式

文章 8.2 节提出「过渡期内人仍需中途参与」。原型给出的答案不是让人预设「每步都来问我」，而是：**由 Worker 的报告决定什么时候需要人**（阶段表见 3A.4）。

| Worker 报告 | 阶段 | 人要做的 |
|---|---|---|
| `attention`（结构化提问） | person / answer | 回答那一个问题 |
| `ready` | person / review | 评审 PR |
| `blocked` / `failed` | person / blocked | 修复阻碍或重试 |
| `progress`（无提问） | working | **不需要人** |
| `waiting` | idle | **不需要人** |

**不设「接管 = 下一步动作前暂停等确认」模式**，理由：

1. 原型未实现此机制，它与「Worker 自主执行 + 独立复核范围」的设计相冲突
2. 「逐步确认」会把人拉回执行层，与文章开篇「人的角色上移到决策与验收」的方向相反
3. 真正需要把关的操作（如发消息、改代码）已有结构性约束：Mandate 范围、交回机制、代码守卫

**人要深度介入时的三条通道**（都已有设计）：

- 直接进 Executor Session 对话（面板「打开会话」）
- 停止工单（撤回 Mandate）
- 重试工单（新 Assignment）

「授权边界」这一概念由 Mandate 的 scope 承担（建单时就定好，不可变，范围变宽需开新工单），不是界面上的一档开关。

### 10.3 视觉与主题：完全继承 IDE

Harness 界面**不新建任何配色体系**，直接复用 IDE 现有的主题令牌与外观管线，确保两个窗口在明暗切换、字体、圆角、间距上完全一致。

| 复用什么 | 来源 | 说明 |
|---|---|---|
| 基础色/字/边框令牌 | `--void-*`（`features/yuna/styles/index.css` 内按 `data-color-scheme` 定义明暗两套） | 直接消费，不新增变量 |
| 派生面板令牌 | `--color-bg-surface` / `--surface-panel-bg` / `--surface-card-bg` 等（`features/yuna/styles/tokens.css`） | 卡片、面板、浮层统一取用 |
| 明暗与外观模式 | `data-color-scheme` / `data-ui-style` 根属性 + `applyAppearanceSettingsToDom` | 与 IDE 同一套初始化逻辑 |
| 全局样式层 | `index.css` / `tokens.css` / `theme-dark.css` / `theme-light.css` / `motion.css` | 入口按 IDE 的引入清单加载 |
| 字体 | `@fontsource/inter` + `--void-ui-font-family` | 同一字体栈 |

设计约束（写入 DoD）：

- **禁止硬编码颜色**，一律消费 `--void-*` 令牌；新增样式追加到 `index.css` 或 harness 专属样式文件，且只用令牌。
- Harness 的入口需与 `ideEntry.tsx` 执行**同一套主题初始化**（快照 → 根属性 → `applyAppearanceSettingsToDom`），避免两个窗口明暗不同步。
- 窄屏/仪表盘密度下复用既有 `--void-radius-*` 与间距，不自造视觉值。

### 10.4 入口：与 IDE 入口齐平

IDE 的入口是桌面 Dock 里的一个应用项（`DockInitMenuOptions` 中 `DockInitMenuNames.IdeApp`，点击走 `window.electron.ide.openWindow()`）。Harness 入口与它**并列齐平**，同一位置、同一形态、同一交互方式：

| 环节 | IDE 现有实现 | Harness 对齐实现 |
|---|---|---|
| Dock 枚举 | `DockInitMenuNames.IdeApp = 'IDE-APP'` | 新增 `DockInitMenuNames.HarnessApp = 'HARNESS-APP'` |
| Dock 名称 | `DockInitMenuNameDict` 中「Yuna IDE」 | 新增「Yuna Harness」 |
| Dock 图标 | `DockInitMenuLogo` 中 `win/yuna-code` | 新增同风格图标，`SystemDockType.YuanApp` |
| Dock 项 | `DockInitMenuOptions` 中 IdeApp 项 | 紧随其后并列新增 Harness 项 |
| 点击动作 | `window.electron.ide.openWindow()`（`useSystemStart`） | `window.electron.harness.openWindow()` |
| 主进程处理 | ide 窗口单例复用（已开则聚焦） | 同一语义：单例复用，已开则聚焦 |
| 窗口形态 | 独立窗口 `surface=agent` | 独立窗口 `surface=harness` |

要点：入口齐平意味着用户**不需要知道底层架构差异** —— 在他的桌面认知里，Harness 就是和 IDE 平级的另一个应用图标。这也为后续「Harness 独立常驻」留出空间。

### 10.5 双向互跳

两个界面职责不同但对象同源：IDE 面向「某个会话/某段代码」，Harness 面向「某个任务」。互跳的价值是**让人在合适的视角之间切换，而不丢失上下文**。

#### 10.5.1 跳转方向与语义

| 方向 | 触发 | 携带参数 | 落地行为 |
|---|---|---|---|
| IDE → Harness | 会话头部「查看所属任务」/ 右键菜单 | `threadId`（或 `threadKey`） | 打开 Harness 并选中该 Thread 所属的任务 |
| IDE → Harness | 后台作业卡片「查看任务」 | `jobId` | 打开 Harness 并选中该作业所在任务 |
| Harness → IDE | 任务详情「打开会话」 | `threadId` | 打开 IDE 并切到该会话 |
| Harness → IDE | 时间线中某条可归属的 Worker 动作 | `threadId` | 打开 IDE 并切到该会话 |

**定位粒度：会话级**。跳转只保证「切到正确会话」，不做消息级精确定位（不携带 `entryId`）。理由：消息 id 在时间线与会话 entry 两个视图间的稳定映射成本高于收益，而人的实际需求是「回到那段上下文」，会话级已满足。

**关键约束**：Harness → IDE 只允许携带 `threadId`（会话级身份），**不携带 worker 内部 id**。Worker 若不对应人类可读的会话，则不提供跳转入口 —— 这延续了「界面不暴露 worker threadId」的原则。

#### 10.5.2 复用现有跨窗口通道

项目已有成熟的传参机制，互跳完全复用，不新造协议：

| 环节 | 现有实现 | 互跳复用方式 |
|---|---|---|
| 通道常量 | `IpcMainKey.IdeWindowOpenParams`（`ide-window-open-params`） | 复用，同一通道承载跳转意图 |
| 主进程 → 窗口推送 | `YUNA_IDE_OPEN_PARAMS_CHANNEL`（`yunaAppWindow.ts#L819`） | 复用，新增跳转参数分支 |
| 已开窗口时推送 | `focusYunaWindowById(yunaWinId, opts)` | 扩展 `opts`，支持跳转意图 |
| 渲染层订阅 | `shell.subscribeIdeOpenParams(cb)`（`preload.ts#L287`） | 复用，Harness 入口同样订阅 |
| 打开窗口 | `shell.openWindow(params)` | 扩展 `params`，携带跳转意图 |

#### 10.5.3 参数结构（扩展而非新建）

在现有 `IdeOpenWindowParams` 上做**可选字段扩展**，保持向后兼容：

```ts
/** 跨界面跳转意图（可选字段，缺省为普通打开） */
interface SurfaceJumpIntent {
  /** 目标界面 */
  target: 'ide' | 'harness';
  /** 目标会话 id（两个方向共用，Harness 侧用于反查所属任务） */
  threadId?: string;
  /** 目标任务 id（仅 IDE → Harness 方向有效） */
  taskId?: string;
}

/** 扩展后的打开参数 */
interface IdeOpenWindowParams {
  /** 原有字段保持不变 */
  projectPath?: string;
  filePath?: string;
  /** 跳转意图（新增可选字段） */
  jump?: SurfaceJumpIntent;
}
```

#### 10.5.4 落地要点

1. **窗口单例复用**：互跳不新建窗口。目标窗口已开则聚焦 + 推送跳转参数；未开则创建并随 URL/首帧参数携带。
2. **未就绪窗口的意图暂存**：目标窗口刚创建时渲染层尚未订阅，主进程需暂存跳转意图，待渲染层 `ready` 后补推（复用现有打开参数补推机制）。
3. **不可跳转的降级**：`threadId` 在对面找不到对应对象时，打开目标界面但不定位，给一条轻提示，不报错。
4. **不递归**：跳转只允许单跳，目标界面**不再自动回跳**，避免两个窗口来回抢占焦点。

### 10.6 落地方式：复用现有 surface 范式

项目已有成熟的独立窗口范式，Harness 界面完全复用，不新造机制：

| 环节 | 现有范式 | Harness 采用 |
|---|---|---|
| 窗口 surface | `YunaWindowSurface = 'agent' \| 'editor' \| 'browser'` | 扩展为含 `'harness'` |
| 窗口种类 | `YunaWindowKind`（host/layout/browser/terminal/edgeBrowser） | 新增 `kind: 'harness'`（自身即页面宿主，对齐 edgeBrowser） |
| 页面入口 | 每个入口一个 html + entry（如 `file-browser.html`） | 新增 `harness.html` + `harnessEntry.tsx` |
| 构建注册 | `vite.config.ts` 的 `rolldownOptions.input` 逐入口登记 | 登记 `harness` 入口，独立分包 |
| URL 构造 | `buildYunaWindowUrl` 的 `surface` query 参数 | 传 `surface=harness` |
| 加载地址 | `createIdeBaseUrl` 按环境切 dev/生产 | 复用同一基址，仅换 html 文件名 |

### 10.7 改动清单（精确到文件）

| 文件 | 改动 | 说明 |
|---|---|---|
| `src/main/utils/routerWin/ide/yunaAppWindow.ts` | `YunaWindowSurface` 增加 `'harness'`；`YunaWindowKind` 增加 `'harness'`；`resolveWindowTitle` 增加标题分支；`resolveChildKey` 覆盖 harness 分支 | 窗口注册与复用逻辑复用现有 |
| `src/main/utils/routerWin/ide/yunaWindowUrl.ts` | 无结构改动（`surface` 已是字符串透传） | 仅上游传值变化 |
| `src/main/utils/nodeServer/server/asyncWindow/manage.ts` | `parseLayoutSurface` 白名单增加 `'harness'` | surfaceStatus / 窗口管理可识别 |
| 主进程 harness 窗口入口（新增） | 对齐 `ide.openWindow` 的单例复用语义 | 已开则聚焦，未开则建 |
| `src/renderer/src/features/wallpaper/themes/macos/consts/dock.ts` | `DockInitMenuNames` 增 `HarnessApp`；`DockInitMenuNameDict` / `DockInitMenuLogo` / `DockInitMenuOptions` 各增一项 | 入口与 IDE 并列齐平 |
| `src/renderer/src/features/wallpaper/themes/macos/hooks/useSystemStart.ts` | `handleDockInitAppStart` 增加 Harness 分支 | 点击调用 `window.electron.harness.openWindow()` |
| `src/main/preload.ts` | `openWindow` 参数类型扩展 `jump` 字段；新增 `harness.openWindow` 桥接 | 互跳意图复用同一通道 |
| `src/main/consts/index.ts` | `IpcMainKey` 无需新增（复用 `IdeWindowOpenParams`） | 通道复用，不新增常量 |
| `src/main/utils/routerWin/ide/yunaAppWindow.ts` | `focusYunaWindowById` 的 `opts` 支持跳转意图；新增未就绪窗口意图暂存与补推 | 互跳核心逻辑 |
| 渲染层 `subscribeIdeOpenParams` 消费方 | IDE 侧新增「查看所属任务」入口；Harness 侧新增「打开会话」入口 | 双向跳转触发点 |
| `src/renderer/packages/ide/harness.html` | 新增 | 对齐 `file-browser.html` 的极简结构 + `#root` |
| `src/renderer/packages/ide/harnessEntry.tsx` | 新增 | 独立挂载，**不加载 monaco/xterm/antd-x 重依赖**；主题初始化对齐 `ideEntry.tsx` |
| `src/renderer/packages/ide/src/features/harness/**` | 新增目录 | 界面实现（组件 / hooks / types / utils 分层） |
| `vite.config.ts` | `input` 增加 `harness` 入口 | 独立分包，避免被 monaco 分组吞并 |

要点：`isEditorSurfaceWindow` 等既有判定**不改**——harness 走独立分支，避免污染 editor/agent 身份语义（这是现存已知风险点）。

### 10.8 界面信息架构

> 早期草案是「任务列表 + 详情 + 底部通道」三区。经 [design/17-panel-architecture.md](design/17-panel-architecture.md) 论证，改为**六页骨架**（一个概念只放一处），并保留底部 Router 通道。逐页设计见 [design/33-panel-pages.md](design/33-panel-pages.md)。

```
┌──────────────────────────────────────────────────────────────┐
│ 顶栏：标签页（Overview · Source · Trigger · Eval · Execution · Settings）│
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  Overview    需要人的工单 · 系统问题 · 24h 漏斗 · Executor 负载  │
│  Source      各来源状态 · setup 问题 · 被过滤 / 被丢弃          │
│  Trigger     Thread 列表（已订阅 / 评估中 / 24h / 全部）+ 明细   │
│  Eval        Decision 列表 · 理由 · 命中规则 · 审计折叠          │
│  Execution   状态头 · 筛选 Pills · 工单列表 · 工单详情            │
│  Settings    Sources / Eval / Execution / Prompts / Deployment  │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│ 底部：Router 统一发言区（人与全局的通道）                         │
└──────────────────────────────────────────────────────────────┘
```

设计要点：

1. **主对象是工单**，不是会话。工单行统一三行高度，动作按钮按阶段显示（person/* 才有）。
2. **Overview 只汇总不列明细**，每块一个数字 + 一个链接，指向对应页。
3. **人工介入由工单阶段驱动**（见 10.2.5）：person/answer 显示「去回答」，person/review 显示「打开 PR」，person/blocked 显示「重试」。不设「接管开关」。
4. **底部 Router 通道**：人可以在这里说「这几件事都改方案 B」，系统按归属扇出到对应工单（见 10.2.4），不需要逐个会话去改。
5. **折叠分层**：一层（来源/阶段/最近动作）展开，二层（授权/订阅）折叠，三层（派工历史/工具输出）折叠。

### 10.9 与后端接口的对应

| 界面区 | 消费接口 | 说明 |
|---|---|---|
| Overview | `GET /ai/superagent/overview` | 问题清单 + 漏斗 + 负载 |
| Source | `GET /ai/superagent/sources` | 各源状态与配置 |
| Trigger | `GET /ai/superagent/threads` / `threads/:key` | Thread 列表与明细 |
| Eval | `GET /ai/superagent/decisions` | Decision 与审计 |
| Execution 列表 | `GET /ai/superagent/tickets?stage=` | 按阶段筛选 |
| 工单详情 | `GET /ai/superagent/tickets/:id` | 含授权、Input、订阅、派工 |
| 工单动作 | `POST tickets/:id/retry` / `stop` | 需二次确认 |
| 底部 Router 通道 | `POST /ai/superagent/trigger`（source=ide, author=user） | 与其它信道同一条链路 |
| 暂停处理 | `POST /ai/superagent/executor/pause` | 全局暂停/恢复 |

完整契约（22 路由 + DTO）见 [dev/01-contract.md](dev/01-contract.md)。

**关键约束**：界面**不得直连 Worker 线程**。所有交互必须经过 Router 层，否则又会退化成多会话并行的混乱。这一约束应在代码层强制（界面只持有 Router 通道句柄，不暴露 worker threadId）。

### 10.10 与存算分离的关系

Harness 界面是**纯客户端**：

- 阶段 A/B 完成后，界面通过 RPC 连接云端 Agent 运行时，本地不持有会话状态。
- IDE 窗口关闭后，Harness 界面可独立打开并继续查看任务；甚至可通过 Web 端访问（复用 `src/server` 的鉴权与静态服务能力）。
- 因此 Harness 界面不应依赖任何 Electron 专有 API（`window.yunaShell` 等需抽象为可替换的 transport 层），以便后续在没有 Electron 的环境下复用。

## 11. 分阶段实施

> 按依赖顺序排列，每阶段可独立交付价值、独立验收。

### 阶段 1：Trigger 与 Thread 抽象（地基，不改行为）

- 新增 `triggerCore` / `threadKeyCore`，各入口改为产出 Trigger 再走原路径。
- 行为完全不变，为后续路由提供统一输入。
- 验收：所有既有入口（IDE / 渠道 / cron / 后台结算）回归通过；threadKey 推导单测覆盖全部来源。

### 阶段 2：订阅表（只投递，不路由）

- 建立 Ticket ↔ Thread 多对多订阅表，权威存储在**独立 SQLite 索引库**（复用 `node:sqlite` + WAL + 跨进程锁基建）。
- 实现 fan-out 语义：匹配的 Trigger 扇出给所有订阅的 Ticket，**不检查发送者、不授予新权限**。
- 实现「解除订阅 / 交回」反馈回路：Executor 可对自己 Ticket 的订阅中判定为无关的 Thread 退订（但不可退订自己开启的 Thread 与 Source 强制跟随的 Thread）。
- **临时实现声明**：本阶段「谁该订阅哪个 Thread」的判定为**简化逻辑**（如按 threadKey 前缀硬匹配），仅用于打通链路；**阶段 3 由 gate + assessment 替换，不作为稳定契约**。
- 验收：同一 PR 的多条事件扇出给同一 Ticket；多 Ticket 共享 Thread 时可各自判定；订阅表在进程重启后可从 Store 重建。

### 阶段 3：Eval（gate + assessment）与 Ticket 生命周期

- **gate**：确定性准入（白名单、admission table、机器人列表），产出强度（explicit / inferred）与依据（basis）。
- **assessment**：Main Session 逐条规则判定，产出 Decision（accept / stop / ignore / unavailable）。
- accept 原子性创建 Ticket + Mandate + 首个 Assignment + 订阅 + 确认回复。
- **替换阶段 2 的临时订阅判定逻辑**。
- 验收：推断类候选在 `observe` 模式下只记录不执行；`auto` 模式下正判定才 accept；Main Session 上下文中不含执行工具；阶段 2 临时判定逻辑已全部移除。

### 阶段 4：Effects / Outbox / 全双工 / Watchdog

- **Effects 持久副作用队列**：命令在事务内入队，提交后执行，同 kind/key 单行，失败指数退避。
- **Outbox**：消息回执 + 同 Ticket 同会话有序发送 + 丢弃记录（含原因）。
- 异步工具语义落地：**Executor 预设 5 秒转后台**（原型实测值，非 60s）；一轮结束仍有后台工作时保持槽位，30 分钟上限后杀 shell 作业。
- Watchdog 会话上线，任务级进展巡检。
- 验收：前台对话不被后台任务阻塞；Outbox 同会话消息严格有序；进程重启后 Effects 待执行项不丢；Watchdog 能识别停滞 Ticket 并介入。

### 阶段 5：状态与执行解耦（首期单机内）

- 按 9.2 阶段 A→D 推进，但**首期部署形态为单实例**（见 14.1）：抽 `SessionStore` / `TicketStore` 接口 → 计算与 UI 解耦（Engine 可无 UI 运行）→ daemon 能力分层 → 状态服务化留接口。
- 首期目标不是跨机器，而是：**IDE 窗口关闭后 Engine 仍在运行**（进程常驻或独立进程），以及**计算可重启而不丢工单**。
- 能力顺序：先 `command`，再 `fileSystem`，最后 `lsp`（见 14.3）。
- 验收：IDE 窗口关闭后，渠道消息与 cron 工单仍正常推进；Engine 进程可重启而不丢 Ticket 状态；`stateDir` 目录锁生效，第二个实例启动即失败并给出明确提示；数据模型已预留 `nodeId` 入参（供后续多主机扩展），但首期恒为单值。

### 阶段 6：Harness 专属前端界面

- 新增 `surface=harness` 独立窗口、`harness.html` + `harnessEntry.tsx` 入口、`features/harness` 界面实现（详见第 10 章）。
- 视觉继承 IDE：消费 `--void-*` 令牌与同一套外观初始化，不新建配色体系。
- 入口与 IDE 齐平：Dock 中并列新增 `HarnessApp` 项，点击走 `harness.openWindow()` 单例复用。
- 双向互跳：复用 `IdeWindowOpenParams` 通道，IDE ↔ Harness 携带会话/工单身份互相定位，单跳不递归。
- 界面以 **Ticket** 为主对象：六页信息架构（Overview / Source / Trigger / Eval / Execution / Settings，原型已验证），Ticket 阶段自动决定是否需要人。
- 硬约束：界面只持有 Main Session 通道句柄，不暴露任何 Executor Session id。
- 验收：可在 Harness 界面看到跨信道 Ticket 的完整历史；六页信息架构「一个概念只放一处」；明暗切换与 IDE 完全一致；双向互跳能正确定位且不丢上下文。

## 12. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| Main Session 单会话成为吞吐瓶颈 | 事件密集时积压 | 批处理合并（文中实测 1→40 条/分仅从 2.5s 升至 3.9s）；规模扩大后再水平切分 |
| Main Session 误判准入 | 工单错配 | gate 为确定性代码（不依赖模型）；推断类默认 `observe` 模式只记录；Watchdog 巡检偏离 |
| 订阅表内存态丢失 | 事件错乱 | 订阅以独立 SQLite 索引库为权威（非内存态），进程重启后从 Store 重建 |
| 订阅被误当成路由 | 权限越界 | 结构约束：Subscription 与 Mandate 分离，扇出不授予任何权限（单测断言） |
| 全双工改造破坏现有同步工具 | 回归风险 | 异步工具为新增包装，不改既有同步工具行为 |
| Effects 事务内外不一致 | 状态与副作用错位 | 统一「事务内入队、提交后执行」，禁止事务内直接做外部动作 |
| 存算分离引入安全暴露面 | 隐私泄漏 | daemon 能力分域（command/fileSystem/lsp）+ 命令守卫 + 凭据代理 |
| 第二实例并发写坏状态 | 数据损坏 | `stateDir` 目录锁（对齐原型 `lockSync`）；第二实例启动即失败并给出明确提示 |
| 单实例无法多人共享 | 使用受限 | 首期接受（对齐原型，一个团队一台机器）；多主机作为后续扩展，数据模型已预留 `nodeId` |
| 无窗口事件静默丢弃 | 无头场景丢消息 | 无头身份 + 显式事件外发通道，不依赖窗口 |
| 模型档位配置分散两处 | 语义漂移 | 沿用 `auxiliaryModelPolicy` 归一语义，主进程与渲染层共用同一份共享定义 |
| Harness 界面误连 Executor Session | 退化回多会话混乱 | 界面层只持有 Main Session 通道句柄，Executor Session id 不下发到渲染层（结构化约束 + 单测断言） |
| Harness 界面污染 editor/agent 身份语义 | 工作区语义错乱 | harness 走独立分支，不改 `isEditorSurfaceWindow` 等既有判定 |
| Harness 界面依赖 Electron 专有 API | 后续无法 Web 化 | 入口抽象为可替换 transport 层，不直连 `window.yunaShell` |

## 13. 验收标准（DoD）

> 核对状态（2026-12-01，阶段 6 收口）：
> ✅ 已达成并验证；🔸 部分达成（有缺口，缺口已登记 tech-debt.md）；⏸ 本期延后（登记 tech-debt.md）。
> 判定证据 = 阶段 1-4 jest 单测（40 套件 491 用例）+ 阶段 5 实机验证 + 阶段 6 视觉/走查核对。

- [x] ✅ 全部既有入口收敛为 Trigger，幂等语义成立（同一 Trigger 接受两次只创建一张 Ticket）。证据：`intakeCore` triggerId 派生 + `storeStatements` 唯一约束单测；TC-S-17 表结构与装配实机核验（端到端需真实 IM 渠道，见 tech-debt）。
- [x] ✅ threadKey 推导规则确定性可复算，单测覆盖全部来源。证据：[idsCore.test.ts](../../src/main/utils/aiRuntime/superagent/idsCore.test.ts) 覆盖 human / channel / cron / worker 等来源。
- [x] ✅ Main Session 工具集中无任何执行类工具，且无面向人的工具（结构化断言，非提示词约束）。证据：[mainTools.test.ts](../../src/main/utils/aiRuntime/superagent/tools/mainTools.test.ts) 断言工具名集合；实机 grep 全部为 `orchestrator_*`。
- [x] ✅ gate 为确定性代码，不发起模型调用；推断类在 `observe` 模式下只记录不执行。证据：`gateCore` 单测 + S1 走查 problems 引擎实机验证（禁用渠道+暂停 → `no-source/no-allowed/executor-paused`）。
- [x] ✅ Subscription 只做 fan-out，不授予任何权限（Mandate 独立承担授权）。证据：`subscriptionCore` 单测断言扇出不改 Mandate。
- [x] ✅ 订阅支持多对多，且支持 Executor 对自己 Ticket 的无关 Thread 退订；索引落在独立 SQLite 库。证据：`subscriptionRegistry`/`subscriptionCore` 单测 + 实机 `orchestrator_thread_unsubscribe` 路由。
- [x] ✅ 阶段 2 的临时订阅判定逻辑在阶段 3 已完全移除，无残留分支。证据：grep 无临时判定分支；engine 走 gate + assessment 双路径（`engine.ts` L242-246）。
- [x] ✅ Effects 在事务内入队、提交后执行；进程重启后待执行项不丢。证据：`effectsCore` 单测 + TC-S-09/10 迁移实机（重启后 effects 表保留）。
- [x] ✅ Outbox 同 Ticket 同会话消息严格有序；丢弃消息保留原因与所属 Ticket。证据：`outboxCore` 单测（五场景）+ 实机 outbox 表。
- [x] ✅ 全双工工具有 start/stop 语义，异步结果可回投且"恰好一次"；Executor 后台阈值 5 秒、30 分钟上限。证据：`backgroundCore`/`deliveryCore` 单测。
- [ ] ⏸ Watchdog 能对停滞 Ticket 产出可解释的介入记录。**未实现**：仅常量占位（[httpRead.ts L79](../../src/main/utils/nodeServer/server/ai/superagent/httpRead.ts) 固定 `state:'ready'/level:'L1'`），无停滞识别逻辑；UI 级别枚举与 DTO 已预留（`WATCHDOG_LEVELS`）。已登记 tech-debt.md。
- [x] ✅ 存算分离后，IDE 关闭不影响渠道/cron 工单推进。证据：I1-β 实机（主窗口关闭后 nodeServer 进程驻留、轮询持续、restarts 不增长）。
- [x] ✅ `stateDir` 目录锁生效：第二个实例启动即失败并给出明确提示，不损坏既有状态。证据：`storeLock` 单测 + I3 实机（第二实例拒绝 + TC-S-13 stale 30s 锁丢失）。
- [x] ✅ 数据模型预留 `nodeId` 入参（Ticket id / threadKey / 订阅表列），首期恒为单值，为多主机扩展留钩。证据：[idsCore.ts](../../src/main/utils/aiRuntime/superagent/idsCore.ts) `deriveThreadKey(src, nodeId?)`。
- [ ] ⏸ daemon 三类能力（command/fileSystem/lsp）按能力开关独立声明，可单独关闭。**未实现**：无 daemon 进程拆分，设置分组为动态 KV 无能力开关字段。首期单实例内嵌执行（I1-β 已满足关窗推进），独立 daemon + RPC 归入 B5.3 延后项。已登记 tech-debt.md。
- [x] 🔸 模型档位默认为共用，启用后可逐角色覆盖。**默认共用已达成**（worker 经 `workerProvider` 走 IDE 会话模型，orchestrator 同源），逐角色覆盖无 UI 与设置字段。已登记 tech-debt.md。
- [x] ✅ Harness 界面为独立 surface + 独立入口，不加载 monaco/xterm/antd-x 重依赖。证据：harness 入口独立 HTML；依赖清单核验。
- [x] ✅ Harness 界面不暴露任何 worker threadId，交互全部经 Router 层。证据：契约层只下发 ticketId；`tickets/by-session` 以会话键反查。
- [x] ✅ Harness 界面视觉零硬编码颜色，全部消费 `--void-*` 令牌；明暗切换与 IDE 同步。证据：WP-C2 grep 硬编码 0 + 33 令牌明暗双主题定义 + 双窗口切换实机同步 PASS。
- [x] ✅ Harness 入口在 Dock 中与 IDE 入口并列，点击行为为单例复用（已开则聚焦）。证据：`harness.openWindow` 单例逻辑 + 实机。
- [x] 🔸 双向互跳复用 `IdeWindowOpenParams` 通道，不新增 IPC 常量；目标窗口未就绪时意图可补推；单跳不递归。**Harness→IDE 方向已验证**（I4-a 实机 `yuna-shell:focusThread` 事件到达）；IDE→Harness 入口未实装（需共享组件改造）。已登记 tech-debt.md。
- [x] 🔸 Harness → IDE 跳转不携带 worker 内部 id，无人类可读会话的 Worker 不提供跳转入口；定位粒度为会话级（不携带 `entryId`）。**协议已满足**（`tickets/by-session` 会话级定位、无 entryId/workerId 字段）；入口侧依赖上一条的 IDE→Harness 未实装项。
- [x] ✅ 新增核心逻辑配套 jest 单测，`pnpm run typecheck` 与 `pnpm run rules:check` 全绿。证据：40 套件 491 用例全绿；typecheck 41 文件零错误；rules:check 5 项全过。

## 14. 已确认事项（第二轮决策）

| 序号 | 议题 | 决策 |
|---|---|---|
| 1 | 部署形态 | **首期严格单实例**（对齐原型），不做主机/子机。单机自带 StateDir 目录锁防多实例。多主机作为**后续扩展**，设计留出分区钩子但不实现。 |
| 2 | 订阅表权威存储 | **独立索引库**（不用会话 JSONL 元数据扩展）；优先复用项目已有的 SQLite 基建，不引入新的重型依赖。 |
| 3 | 端侧 daemon 能力边界 | **含文件读写 + LSP**，即 daemon 提供完整执行环境能力，不只是命令执行。 |
| 4 | 互跳触发入口密度 | **仅当会话确实属于某工单时才显示「查看所属工单」入口**。 |
| 5 | 阶段 2 判定逻辑 | 明确标注为**临时实现**，阶段 3 由 gate + assessment 替换；写入阶段 2 验收标准，不作为稳定契约。 |

### 14.1 部署形态：首期单实例，多主机留扩展（第 1 条展开）

**首期决策：完全对齐原型，单实例部署。**

原型用 `lockSync(machine.stateDir, { stale: 30_000 })` 在打开 SQLite 前锁目录，第二个进程拿不到锁即失败；部署文档要求独立 profile；`scripts/dsh-superagent` 明确拒绝重复实例（含脚本外启动的）。它服务「一个仓库、一个团队、一台机器」，不需要主机/子机。

我方首期照此实现：

```ts
/** 首期节点模型：只有单机一种形态 */
interface SuperAgentNode {
  /** 节点 id（首期恒为单机，多主机扩展时用作分区键） */
  nodeId: string;
  /** 状态根目录（内含 SQLite、锁、命令 shim、Ticket 工作目录） */
  stateDir: string;
}

/** 首期部署形态 */
type SuperAgentDeployment = 'standalone';
```

首期约束：

1. **单实例自保**：`stateDir` 目录锁（对齐原型 `lockSync`），防同机多实例并发写与重复迁移。
2. **状态全在本地 StateDir**：SQLite + Ticket 工作目录 + 命令 shim + agent git 配置，与原型一致。
3. **不做网络监听**：nodeServer 已在 `127.0.0.1`，首期不额外开放局域网端口。
4. **不做角色切换**：无 host/client 概念，无连接串，无配对向导。

**多主机作为后续扩展（设计留钩，不实现）：**

原则仍是「宁可显式分区，不做隐式路由」。扩展时按下表落地，首期只需保证代码不写死「全局唯一」假设：

| 扩展点 | 后续方案 | 首期需留的钩子 |
|---|---|---|
| 节点角色 | `standalone` / `host` / `client` | 部署形态用**枚举**而非布尔，便于后续加值 |
| Ticket 归属 | `id` 前缀带 `nodeId` | id 生成函数**接受 nodeId 入参**，首期传固定值 |
| Thread 归属 | threadKey 带 `nodeId` 前缀 | threadKey 推导**接受 nodeId 入参**，首期传固定值 |
| 订阅表 | 按 nodeId 分区 | 表结构**预留 nodeId 列**，首期恒为单值 |
| Source 读位置 | 各节点独立维护 | 读位置存于 StateDir 而非硬编码单例 |
| 接入方式 | 手动连接串 + 公钥指纹（不启用 mDNS） | 预留 `upstream` 字段位，首期不使用 |

这样后续扩展只需改「入参取值」与「新增分区过滤」，不需重构数据模型。跨节点协同首期不谈，扩展时也优先退化为「人」的角色（由人在两个界面间切换），而非系统自动转发。

首期不实现多主机的原因：原型证明单实例足以支撑一个团队的日常；提前做对等节点会引入「哪个 Engine 说了算」的分布式一致性问题，收益远小于成本。

### 14.2 订阅索引库选型（第 2 条展开）

**结论：复用项目已有的 `node:sqlite`（内置）+ FTS5 基建，不引入新依赖。**

已被验证的现成能力（`sessionTranscriptIndexDb.ts`）：

- `node:sqlite` 的 `DatabaseSync`（Node 内置，无原生编译负担）
- WAL + `busy_timeout=5000` 并发调优
- FTS5 全文检索（含损坏探测与降级）
- 跨进程文件锁 `tryAcquireTranscriptIndexLock`（占用即返回 busy，不阻塞主流程）
- 损坏隔离备份 + 定期完整性修复/清理/压缩

订阅表是典型的「小表 + 高频点查」，用同一套基建完全够用，无需独立服务。

**关于开源方案调研结论**：主流方向是 CRDT / 离线优先同步（[cr-sqlite](https://github.com/vlcn-io/cr-sqlite) 多主复制、[replic-sqlite](https://www.npmjs.com/package/replic-sqlite) 行级 CRDT、[sqlite-remote-sync](https://www.npmjs.com/package/sqlite-remote-sync) LWW+HLC）。

这些方案解决的是「多端离线写入后合并」的问题，与本次场景**不完全匹配**：

| 维度 | 本方案 | CRDT 方案 |
|---|---|---|
| 数据特征 | 订阅关系是**派生状态**，可从会话元数据重建 | 用户数据不可重建，必须保证合并无损 |
| 冲突场景 | 罕见（订阅由 Router 单点写入） | 高频（多端并行写） |
| 复杂度 | 低 | 高（需引入 HLC/向量时钟/墓碑） |

决策：**订阅表沿用单写者模型**（只有 host 的 Router 写订阅），用 SQLite + 索引满足点查性能即可。若后续出现「多 host 各自写订阅」的真实需求，再评估引入 CRDT（届时 `cr-sqlite` 是首选，因其为 SQLite 扩展而非独立服务，与现有基建兼容）。

### 14.3 daemon 能力边界（第 3 条展开）

daemon 提供三类能力，均以独立能力开关声明（对应 14.1 的 `capabilities`）：

| 能力 | 说明 | 安全约束 |
|---|---|---|
| `command` | 执行命令 | 危险命令守卫（复用 `commandCriticalGuard` 21 条模式） |
| `fileSystem` | 读写文件 | 限定在工作区根内，路径穿越校验 |
| `lsp` | 语言服务（诊断/补全/跳转） | 只读，不落盘 |

风险：daemon 成为高权限进程。对策：能力分域 + 工作区边界 + 凭据代理（模型不可读凭据明文，只能执行使用凭据的命令）。

## 15. 待确认事项

> 第 1、2 条的答案已由用户给出（见 14 章），此处保留后续新增问题。

1. **订阅索引与 Store 的一致性边界**：订阅表作为独立索引库，与 Store 中的 Ticket/Thread 之间允许多大延迟？是否需要在启动时做一致性校验与修复？
2. **host 的并发上限**：单 host 支撑多少 client 与 Executor Session？WorkerSlots 上限如何设？（原型用 `maxWorkers` 配置 + 人的消息额外一槽）
3. **daemon 的 LSP 边界**：LSP 走 daemon 转发还是由 host 侧直接在云端起 LSP？前者保留本地环境真实语义，后者实现更简单但语义失真。
4. **原型未实现的部分是否要做**：原型明确「文章中的部分设计属于未来方向，未在原型中实现」。具体包括：Watchdog 会话、链式召回的完整实现、投机执行（Speculative Execution）。三者的设计文档已就位（[design/14](design/14-watchdog.md)、[design/22](design/22-chain-recall.md)、[design/47](design/47-speculative-execution.md)），**是否纳入本期范围仍待定**。投机执行的建议是列入二期（理由见 47 篇 3.5）。
5. **Eval 超时与重试策略**：原型为「超时重排两次、第三次记 `unavailable`」，并需人工 dismiss。我方是否沿用？
