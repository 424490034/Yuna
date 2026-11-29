# Super-agent 颗粒化设计文档索引

> 本目录把 [solution.md](../solution.md) 的每一个功能点拆成独立文档，细化到「采用什么设计、什么方案、为什么、有何好处」，并给出原型实现证据与 Yuna 落点。
>
> **共 49 篇**：索引 1 篇 + 端到端链路 5 篇 + 横向设计点 43 篇。
>
> **设计来源优先级**：`dsh-superagent-prototype` 原型实现 > 文章抽象描述 > 本文推断。凡与原型冲突处，以原型为准并注明。
> **与文章的对照审计**见 [article-alignment-audit.md](article-alignment-audit.md)。
>
> **代码引用约定**：原型路径以 `proto:` 前缀，Yuna 路径以 `yuna:` 前缀。

## 阅读顺序

**两种读法**：

- **想理解完整流程** → 先读链路层 26-30（纵向：从点击界面到 Agent 开始开发）
- **要动手实现某个点** → 直接读对应编号的横向设计文档

### 第零层：端到端链路（纵向，强烈建议先读）

| 编号 | 文档 | 覆盖 | 核心问题 |
|---|---|---|---|
| 26 | [端到端链路总纲](26-flow-end-to-end.md) | 全链路 | 14 个环节如何串起来、6 个断点在哪 |
| 27 | [链路：面板点击到后端](27-flow-ui-to-backend.md) | 前后端 | 一次点击的 HTTP 契约、错误分类、防重入 |
| 28 | [链路：Agent 如何理解任务](28-flow-task-understanding.md) | 理解环节 | 三个独立事实 + 逐规则 + 方向判定 |
| 29 | [链路：工单执行全流程](29-flow-execution.md) | 执行环节 | prepare → 会话 → 工具 → 报告 |
| 30 | [链路：人工介入全流程](30-flow-approval-human.md) | 介入环节 | 四条通道：提问 / 验收 / 受阻 / 接管 |

### 第一层：领域与核心（读完可理解系统骨架）

| 编号 | 文档 | 覆盖 solution.md 章节 | 核心问题 |
|---|---|---|---|
| 01 | [领域模型](01-domain-model.md) | 3A.1 / 6.1 / 6.3 | 有哪些概念，各自守什么规则 |
| 02 | [Trigger 摄入与扇出](02-intake.md) | 6.2 / 8.1 / 8.2 | 一条事件进来后发生什么 |
| 03 | [策略与准入 gate](03-policy-gate.md) | 8.1 程序层 | 谁能发起工作、什么强度 |
| 04 | [研判 assessment](04-assessment.md) | 8.1 语义层 | 模型如何判定是否接单 |
| 05 | [工单生命周期](05-ticket-lifecycle.md) | 3A.4 / 6.3 | 工单有哪些阶段、如何流转 |
| 06 | [订阅与交回](06-subscription.md) | 6.4 / 8.2 | 订阅只投递不路由的机制 |
| 07 | [Engine 结构](07-engine.md) | 5.1 / 5.3 | 五个 part 如何分工、谁能写什么 |
| 22 | [链式召回与上下文组织](22-chain-recall.md) | 8.4 / 6.5 | Inline & Spill 如何落地、160 字从哪来 |
| 24 | [Passes 调度与批处理](24-passes.md) | 8.3 | 2 秒心跳如何合并并发、批处理如何发生 |
| 25 | [Source 接口契约](25-source-contract.md) | 3.6 / 5.3 | 新增一个 Source 要实现什么 |

### 第二层：执行与可靠性

| 编号 | 文档 | 覆盖 solution.md 章节 | 核心问题 |
|---|---|---|---|
| 08 | [Effects 持久副作用队列](08-effects.md) | 6.5 / 阶段 4 | 状态改了但外部动作失败怎么办 |
| 09 | [Outbox 外发与回执](09-outbox.md) | 阶段 4 | 消息如何有序、如何不重发 |
| 10 | [Executor 执行器](10-executor.md) | 6.3 / 阶段 4 | 一工单一会话一目录如何实现 |
| 11 | [后台工作与全双工](11-background.md) | 8.5 / 3A.5 | 工具如何不阻塞对话 |
| 12 | [失败与恢复](12-recovery.md) | 3A.5 / 阶段 4 | 重启后如何不丢工单 |

### 第三层：跨模块机制（横向基础能力）

| 编号 | 文档 | 覆盖 | 核心问题 |
|---|---|---|---|
| 34 | [健康项系统](34-health-board.md) | 跨模块 | 句柄认领、单写者、派生健康项 |
| 35 | [设置版本化](35-settings-versioning.md) | 跨模块 | 不可变版本、乐观锁、23 种变更码、origin 四分 |
| 36 | [错误码与理由码体系](36-errors-reasons.md) | 跨模块 | 46 个拒绝码 + 21 个理由码 |
| 37 | [工具契约全清单](37-tool-contracts.md) | 7.1 | Main 15 个 + Executor 6 个，逐个约束 |
| 38 | [数据库迁移](38-migration.md) | 跨模块 | 版本窗口、单事务、逐记录定位 |
| 39 | [缓存与版本化基础设施](39-cache-versions.md) | 跨模块 | 按字符限额的 LRU、通用版本管理器 |
| 40 | [通知与中继](40-notices-relays.md) | 跨模块 | 合并键语义、relay 唤醒 vs notice 静默 |
| 42 | [模型预算重试健康](42-retry-health.md) | 跨模块 | 四层识别、事件重放、只观测不干预 |
| 43 | [确定性 ID 派生](43-deterministic-ids.md) | 跨模块 | 5 行函数，幂等性的基石 |
| 44 | [恰好一次消息投递](44-agent-delivery.md) | 跨模块 | 三重来源检查、来源标签权限 |
| 45 | [轮询与游标](45-poll-cursor.md) | Source | 14 天地平线、游标回退 5 秒、失败隔离 |
| 46 | [CLI 传输与错误脱敏](46-cli-transport.md) | Source | 三层错误提取、绝不回显 argv |

### 第四层：编排、会话与运维

| 编号 | 文档 | 覆盖 | 核心问题 |
|---|---|---|---|
| 13 | [Sessions 与 Prompts](13-sessions-prompts.md) | 7.1 / 4.1 | 两角色会话如何建、提示词如何组装 |
| 14 | [Watchdog](14-watchdog.md) | 8.6 | 任务级语义巡检如何做 |
| 23 | [角色模型分档](23-role-models.md) | 7.4 | Main/Executor 如何配不同模型而不污染全局 |
| 41 | [环境探测与命令 shim](41-setup-environment.md) | 部署 | 以 worker 路径探测、隔离 git 配置、就绪门 |
| 47 | [投机执行](47-speculative-execution.md) | 文章 3.4 | 后台提前尝试、有价值才交付、与 observe 的区别 |
| 48 | [多信道交互规范](48-channel-norms.md) | 文章 4.2 | IM 100 词、异步信道结构化、代码守卫 |

### 第五层：存储、部署与存算分离

| 编号 | 文档 | 覆盖 | 核心问题 |
|---|---|---|---|
| 15 | [Store 存储](15-store.md) | 6.4 / 14.2 | 独立索引库如何设计 |
| 16 | [部署与单实例](16-deployment.md) | 14.1 | 首期单实例如何自保 |
| 31 | [存算分离与端侧 daemon](31-storage-compute-separation.md) | 9.1-9.4 | 计算/状态/环境三步解耦与四道安全防线 |

### 第六层：前端

| 编号 | 文档 | 覆盖 solution.md 章节 | 核心问题 |
|---|---|---|---|
| 17 | [面板信息架构](17-panel-architecture.md) | 10.2 / 10.8 / 3A.7 | 六页如何分工、为何这样分 |
| 18 | [面板视觉与主题](18-panel-visual.md) | 10.3 | 如何完全继承 IDE 主题 |
| 19 | [面板入口与互跳](19-panel-entry.md) | 10.4 / 10.5 | Dock 齐平与双向跳转 |
| 32 | [面板视图数据层](32-panel-view-layer.md) | 10.9 | Store 读查询 → DTO：十种问题、漏斗统计、授权可读化 |
| 33 | [面板六页逐页设计](33-panel-pages.md) | 10.8 | 每页的区块、数据源、交互、空态 |

### 第七层：Yuna 落点映射

| 编号 | 文档 | 覆盖 solution.md 章节 | 核心问题 |
|---|---|---|---|
| 20 | [Yuna 后端落点映射](20-yuna-backend-mapping.md) | 5.3 / 11 | 每个原型模块对应 Yuna 哪个文件 |
| 21 | [Yuna 前端落点映射](21-yuna-frontend-mapping.md) | 10.6 / 10.7 | 界面如何落到现有 surface 体系 |

## 术语表（文章 / 原型 / 本目录 三方对照）

文章与原型用词不同，本目录混用两套。为避免歧义，统一如下：

| 本目录用词 | 文章用词 | 原型用词 | 说明 |
|---|---|---|---|
| **Main Session** | Router 层 / Router Session | Main Session / orchestrator | 常驻、承接人类交互、做 assessment 与路由、不执行任务。代码文件建议用 `orchestrator*.ts`（与原型一致），文档叙述用 Main Session |
| **Executor Session** | Worker 层 / Worker Session | Executor Session / worker | 上下文隔离、挂完整工具、一工单一会话一目录 |
| **Ticket / 工单** | 任务 | Ticket | 文章没有对应概念；核心工作单元，原型引入 |
| **Trigger** | Trigger | Trigger | 一条不可变环境事件 |
| **Thread** | Thread | Thread | 同一 PR / 话题 / 邮件串的连续 Trigger |
| **扇出（fan-out）** | 订阅直通（Fast Path） | fan-out / Subscriptions | **不用「直通」**：原型明确订阅不承担路由，只投递上下文（见 [06](06-subscription.md) 第 5 节） |
| **Eval** | 两级过滤 | Eval | gate（程序层）+ assessment（语义层） |
| **gate** | 程序层策略（Fast Path） | gate / Strength | 确定性代码，零模型 |
| **assessment** | 语义层策略（Slow Path） | assessment | 模型逐规则判定 |
| **Mandate** | 授权 | Mandate | accept 时授予，不可变 |
| **Subscription** | 订阅 | Subscription | 工单 ↔ Thread 多对多，只投递不授权 |
| **Assignment** | — | Assignment | 工单与一次 Executor 实例的绑定 |
| **Inline & Spill** | Inline & Spill | cards / resources | 卡片内联 ID + 摘要，全文按需召回 |
| **链式召回** | Chain of Recall | `orchestrator_read` 资源路径 | 每次召回内联下一跳 ID |
| **Passes** | 批处理（Batching） | passes | 2 秒心跳 + 并发合并 |
| **Effects** | — | Effects | 持久副作用队列 |
| **Watchdog** | Watchdog / Control Loop | （未实现） | 主系统外的独立巡检 Session |
| **投机执行** | Speculative Execution / 提前行动 | （未实现） | 后台提前尝试，有价值才交付 |

**规则**：

1. 文档叙述统一用「本目录用词」列
2. 引用文章原文时可保留「Router 层」「直通」，但须加括号注明本目录用词
3. 代码文件命名跟原型（`orchestrator` / `executor` / `intake` / `evals`），因为原型的文件划分已被验证
4. **不再使用「四层架构」「路由层」**——早期表述已废弃，见 solution.md 5.1

## 全局设计原则（贯穿全部文档）

### P1 单一写入者

每一类状态只有一个写入者，其他角色只能读或请求该写入者。

- Trigger / Thread / Decision / Ticket / Assignment → **Engine**
- Source 读位置与 Thread meta → **该 Source**
- Settings → **Settings**
- 提示词版本 → **Prompts**
- Effects 行 → **Effects**
- Outbox 回执 → **Outbox**
- 健康项 → **认领它的那个 part**

出处：`proto:docs/007-architecture.md` 的「One writer per state」表。

**为什么**：并发场景下最危险的是「两个地方都能改同一份状态」。单写者把并发问题收敛到一处，其余全部变成读。这是原型能在单实例、多异步任务下保持一致的根基。

### P2 请求用祈使句，事实用过去式

- 请求（可被拒）：`stopTicket` / `bindThread` / `retryTicket`
- 事实（适配器汇报）：`assignmentStarted` / `inputDelivered` / `report`

出处：`proto:docs/007-architecture.md` 的「Requests and facts」。

**为什么**：调用方一眼能判断「这一步会不会失败、需不需要处理拒绝」。

### P3 权限与上下文彻底分离

- **Subscription** 只投递上下文，不授予任何权限，不检查发送者
- **Mandate** 才授予权限，且不可变，只有「人的 stop」能撤回

出处：`proto:docs/001-domain.md` 的 Subscription 行；`proto:docs/002-authorization.md`。

**为什么**：如果订阅能授权，那么「谁被拉进了一个 Thread」就等于「谁获得了权限」，权限边界会随讨论范围漂移。分离后，讨论范围任意扩大也不影响授权。

### P4 副作用先存后做

任何「决定之后要做的外部动作」（发消息、启动执行器、投递输入）都先落库，提交后执行，失败可重试。

出处：`proto:docs/003-execution.md` 的「Stored work」。

**为什么**：进程可能在任意时刻崩溃。如果动作只在内存里，崩溃即丢失且无人知晓；落库后，重启能续做，且失败可观测。

### P5 默认安静

健康状态不占空间；只有需要人的事才呈现；一次性网络错误不足以成为问题。

出处：`proto:docs/000-philosophy.md`、`proto:docs/005-panel.md` 原则 6。

**为什么**：人的注意力是唯一不可扩容的资源。每一条噪音都在稀释真正重要的信号。

## 与 solution.md 的关系

- `solution.md` 是**决策总纲**：目标、差距、架构选型、阶段划分、验收标准。
- 本目录是**实施手册**：每个点的具体设计、方案、理由、证据、落点。
- 二者冲突时：**决策看 solution.md，实现看本目录**；如本目录更准确，应回头修订 solution.md。

## 文档写作规范（后续新增文档须遵守）

每篇文档按以下七段组织，顺序固定：

| 段 | 内容要求 |
|---|---|
| **1. 采用什么设计** | 一张图 + 一段话，讲清整体形态。不涉及实现细节 |
| **2. 采用什么方案** | 具体到数据结构、关键代码片段、数值常量。**必带原型出处** |
| **3. 为什么这样设计** | 每个关键决策给理由；必须回答「不这样做会怎样」 |
| **4. 有何好处** | 表格形式，好处 + 具体体现 |
| **5. Yuna 落点** | 表格：原型机制 / Yuna 现状 / 改造动作（新增·改造·复用） |
| **6. 关键取舍记录** | 表格：取舍点 / 选择 / 放弃 / 理由 |

**三类文档的结构例外**（向下兼容，不强求七段）：

| 类型 | 文档 | 结构说明 |
|---|---|---|
| **落点映射类** | 20、21 | 本身就是「原型模块 → Yuna 文件」的映射表，不重复七段；以「映射表 + 阶段顺序 + 风险 + 命名建议」组织 |
| **链路纵切类** | 26-30 | 以「时序 → 环节索引 → 断点 → 时序边界」组织；每个环节回链到对应的横向设计文档 |
| **索引类** | 00 | 结构与内容说明 |

**「方案」段可拆分为专题小节**：当一篇文档覆盖多个并列机制时（如 37 的 Main/Executor 两套工具集、39 的 TextCache/Versions 两个基础设施），「采用什么方案」可展开为多个编号小节（如 `## 2. xxx`、`## 3. yyy`），其余五段（设计/为什么/好处/落点/取舍）保持各一段。这不算缺段。

**硬性要求**：

1. 任何设计点必须给出 `proto:` 或 `yuna:` 前缀的文件路径与行号，或明确标注「文章描述，原型未实现」。
2. 「为什么」段落禁止只写好处，必须写清被放弃的方案及其代价。
3. Yuna 落点必须区分「新增 / 改造 / 复用」三类，不可笼统写「需实现」。
4. 数值常量（超时、阈值、上限）必须给出具体值，禁止写「若干」「适当」。

## 未覆盖项说明

以下 solution.md 内容属于**决策记录**而非设计点，未单独成篇，保留在 solution.md：

| solution.md 章节 | 内容 | 原因 |
|---|---|---|
| 1.1-1.5 | 背景、核心结论、根因、目标、已确认决策 | 决策背景，非技术设计 |
| 2 | 范围与非范围 | 边界声明 |
| 3 | 现状与约束（Yuna 代码依据） | 现状盘点，已在各篇「Yuna 落点」中引用 |
| 11 | 分阶段实施 | 阶段划分见 20-yuna-backend-mapping.md 第 4 节 |
| 12-13 | 风险与对策、DoD | 验收清单，非设计 |
| 14-15 | 已确认事项、待确认事项 | 决策记录 |

## 覆盖度自检表

solution.md 的每个功能点 → 对应文档：

| solution.md 章节 | 对应文档 |
|---|---|
| 5.1 分层职责 | 07-engine.md |
| 5.3 模块清单 | 20-yuna-backend-mapping.md |
| 6.1 Trigger | 01-domain-model.md |
| 6.2 Thread 键 | 02-intake.md |
| 6.3 Ticket | 01-domain-model.md、05-ticket-lifecycle.md |
| 6.4 订阅表 | 06-subscription.md、15-store.md |
| 6.5 Main Session 记忆 | 22-chain-recall.md |
| 7.1 Main Session 工具集 | 13-sessions-prompts.md、37-tool-contracts.md |
| 7.2 渠道入口 | 25-source-contract.md |
| 7.3 全双工语义 | 11-background.md |
| 7.4 模型档位 | 23-role-models.md |
| 8.1 Trigger 生命周期 | 02-intake.md、03-policy-gate.md、04-assessment.md |
| 8.2 订阅扇出 | 06-subscription.md |
| 8.3 批处理合并 | 24-passes.md |
| 8.4 Inline & Spill | 22-chain-recall.md |
| 8.5 全双工 ReAct | 11-background.md |
| 8.6 Watchdog | 14-watchdog.md |
| 9.1-9.4 存算分离 | 31-storage-compute-separation.md |
| 10.1 定位 | 17-panel-architecture.md |
| 10.2 设计思路 | 17-panel-architecture.md |
| 10.3 视觉主题 | 18-panel-visual.md |
| 10.4 入口齐平 | 19-panel-entry.md |
| 10.5 双向互跳 | 19-panel-entry.md |
| 10.6-10.7 surface/改动清单 | 19-panel-entry.md、21-yuna-frontend-mapping.md |
| 10.8 界面信息架构 | 17-panel-architecture.md |
| 10.9 后端接口 | 27-flow-ui-to-backend.md |
| 10.10 与存算分离关系 | 31-storage-compute-separation.md |
| 14.1 部署形态 | 16-deployment.md |
| 14.2 索引库选型 | 15-store.md |
| 14.3 daemon 能力 | 31-storage-compute-separation.md |
| 3A.4 Ticket 阶段表 | 05-ticket-lifecycle.md |
| 3A.5 并发与恢复 | 10-executor.md、12-recovery.md |
| 3A.7 面板原则 | 17-panel-architecture.md |

**跨模块机制覆盖**（solution.md 未逐一列出，但实现必需）：

| 机制 | 对应文档 |
|---|---|
| 健康上报 | 34-health-board.md |
| 设置版本与 diff | 35-settings-versioning.md |
| 错误码与理由码 | 36-errors-reasons.md |
| 数据库迁移 | 38-migration.md |
| 缓存与版本器 | 39-cache-versions.md |
| 通知与中继 | 40-notices-relays.md |
| 环境探测与 shim | 41-setup-environment.md |
| 预算重试健康 | 42-retry-health.md |
| 确定性 ID | 43-deterministic-ids.md |
| 恰好一次投递 | 44-agent-delivery.md |
| 轮询与游标 | 45-poll-cursor.md |
| CLI 传输与脱敏 | 46-cli-transport.md |

**端到端链路覆盖**（新增）：

| 用户旅程环节 | 对应文档 |
|---|---|
| 点击界面 → 后端 | 27-flow-ui-to-backend.md |
| Agent 理解任务 | 28-flow-task-understanding.md |
| 工单执行 | 29-flow-execution.md |
| 人工介入 | 30-flow-approval-human.md |
| 全链路串联 | 26-flow-end-to-end.md |

**文章章节覆盖**（solution.md 未单列，但文章明确成节的内容）：

| 文章节 | 对应文档 |
|---|---|
| 2 双层架构 | 07-engine.md、13-sessions-prompts.md、37-tool-contracts.md |
| 3.1 两级过滤 | 03-policy-gate.md、04-assessment.md |
| 3.2 事件路由 | 06-subscription.md |
| 3.3 上下文组织 | 22-chain-recall.md |
| 3.4 提前行动 | 47-speculative-execution.md |
| 4.1 全双工 | 11-background.md |
| 4.2 多信道交互 | 48-channel-norms.md |
| 5 存算分离 | 31-storage-compute-separation.md |
| 6 Watchdog | 14-watchdog.md |
| 7.2 批处理实验 | 24-passes.md |
| 8.1 Router 扩展 | solution.md 第 12 章风险表 |
| 8.2 脱离 Session 的协作 | 17-panel-architecture.md、solution.md 10.2 |
| 8.3 A2A | 16-deployment.md 第 5 节 |
| 8.4 安全与隐私 | 31-storage-compute-separation.md 2.4 |
