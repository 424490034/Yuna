# 20 Yuna 后端落点映射

> 覆盖 solution.md：5.3 模块清单、11 分阶段实施
> 用途：把原型每个模块映射到 Yuna 的具体文件与改造动作

## 1. 总览：三类改造

| 类型 | 含义 | 数量 |
|---|---|---|
| **新增** | Yuna 完全没有对应能力 | 10 项 |
| **改造** | 有类似能力但语义不同 | 8 项 |
| **复用** | 能力同源，只需接线 | 6 项 |

## 2. 逐模块映射

### 2.1 Engine 层（全部新增）

| 原型 | Yuna 落点 | 动作 | 说明 |
|---|---|---|---|
| `src/core/engine.ts` | `src/main/utils/aiRuntime/superagent/engine.ts` | **新增** | 唯一写者，全同步 |
| `src/core/intake.ts` | `superagent/intake.ts` | **新增** | 见 02-intake.md |
| `src/core/evals.ts` | `superagent/evals.ts` | **新增** | 批处理 + 决策 |
| `src/core/tickets.ts` | `superagent/tickets.ts` | **新增** | 见 05-ticket-lifecycle.md |
| `src/core/assignments.ts` | `superagent/assignments.ts` | **新增** | 派工与报告 |
| `src/core/replies.ts` | `superagent/replies.ts` | **新增** | 见 09-outbox.md |
| `src/core/stage.ts` | `superagent/stageCore.ts` | **新增** | 纯函数，可直接移植 |
| `src/core/part.ts` | `superagent/part.ts` | **新增** | 基类 |
| `src/core/ports.ts` | `superagent/ports.ts` | **新增** | 端口定义 |
| `src/core/errors.ts` | `superagent/errorsCore.ts` | **新增** | UserError 错误码 |
| `src/core/reasons.ts` | `superagent/reasonsCore.ts` | **新增** | 决策理由码 |

**移植优先级**：`stage.ts`（26 行纯函数）→ `errors.ts` / `reasons.ts`（纯常量）→ 其它。

### 2.2 应用层

| 原型 | Yuna 落点 | 动作 | 说明 |
|---|---|---|---|
| `src/app/runtime.ts` | `superagent/runtime.ts` | **新增** | 组装根 |
| `src/app/effects.ts` | `superagent/effectsCore.ts` | **新增** | 见 08-effects.md |
| `src/app/outbox.ts` | `superagent/outboxCore.ts` | **新增** | 见 09-outbox.md |
| `src/app/notices.ts` | `superagent/noticesCore.ts` | **新增** | 通知与 relay |
| `src/app/passes.ts` | `superagent/passesCore.ts` | **改造** | 复用 `IdeSchedulerService` 骨架 |
| `src/app/assessment.ts` | `superagent/assessorCore.ts` | **新增** | 见 04-assessment.md |
| `src/app/prompts.ts` | `superagent/promptsCore.ts` | **改造** | 复用现有 Prompts 域 |
| `src/app/sessions.ts` | `superagent/sessionsCore.ts` | **改造** | 复用 `runIdeChatTurn` |
| `src/app/store.ts` | `superagent/storeCore.ts` | **改造** | 复用 `node:sqlite` 基建 |
| `src/app/settings.ts` | `superagent/settingsCore.ts` | **改造** | 复用 `settingsRpc` |
| `src/app/setup.ts` | `superagent/setupCore.ts` | **新增** | 环境探测 |

### 2.3 策略与准入

| 原型 | Yuna 落点 | 动作 | 说明 |
|---|---|---|---|
| `src/policy.ts` | `superagent/policyCore.ts` | **新增** | 见 03-policy-gate.md |
| `src/admission.ts` | `superagent/admissionCore.ts` | **新增** | 三行三列 |
| `src/limits.ts` | `superagent/limitsCore.ts` | **新增** | 数值边界 |

### 2.4 执行器

| 原型 | Yuna 落点 | 动作 | 说明 |
|---|---|---|---|
| `src/executor/dsh.ts` | `superagent/executorCore.ts` | **新增** | 见 10-executor.md |
| `src/executor/background.ts` | `superagent/backgroundCore.ts` | **改造** | 复用 `asyncJobManagerCore` |

**关键改造点**：`asyncJobManagerCore` 现有 60s 阈值需改为 5s（Main/Executor），并加「作业未结束时工单保持 working」。

### 2.5 Sources（改造现有渠道）

| 原型 | Yuna 落点 | 动作 | 说明 |
|---|---|---|---|
| `src/sources/kind.ts` | `superagent/sources/kindCore.ts` | **新增** | SourceKind 接口 |
| `src/sources/registry.ts` | `superagent/sources/registryCore.ts` | **新增** | 注册表 |
| `src/sources/github*.ts` | 无（GitHub 目前只是 MCP 工具） | **新增** | 见风险说明 |
| `src/sources/feishu*.ts` | `nodeServer/server/channels/feishu/*` | **改造** | 适配为 Source |
| `src/sources/poll.ts` | `superagent/sources/pollCore.ts` | **新增** | 轮询骨架 |

**风险说明**：Yuna 现有渠道适配器（telegram/feishu/wechat/qq/onebot）是「消息进 → dispatchTurn」的直通模式。改为 Source 后需要：

1. 产出 Trigger 而非直接派发
2. 维护读位置
3. 实现 `channel` 接口（send / link / allowed）

## 3. 可复用清单（不经改造直接用）

| Yuna 现有能力 | 用途 | 复用方式 |
|---|---|---|
| `node:sqlite` + FTS5（`sessionTranscriptIndexDb.ts`） | 领域库 | 同一套封装 |
| 跨进程文件锁（`tryAcquireTranscriptIndexLock`） | 目录锁 | 同一套封装 |
| `runIdeChatTurn`（`ideChatService.ts#L20874`） | Executor 执行体 | 外层包编排 |
| `providerStopRecoveryCore` | 瞬态故障重试 | 直接调用 |
| `continuationCore` | 轮次续跑 | 直接调用 |
| `IdeSchedulerService`（30s tick） | passes / Watchdog 调度 | 复用骨架 |
| `settingsRpc` | 设置读写 | 加新设置组 |
| `asyncJobManagerCore` | 后台作业状态机 | 加槽位联动 |
| `spawnPolicyCore` | 并发控制 | 扩展为 WorkerSlots |

## 4. 按阶段的落点顺序

### 阶段 1：Trigger 与 Thread 抽象

```
新增：superagent/triggerCore.ts
新增：superagent/threadKeyCore.ts
改造：所有入口（渠道 / cron / IDE / 后台结算）先产 Trigger
改造：superagent/intake.ts（先只做存储与幂等，不做扇出）
```

**验收**：既有入口行为不变，threadKey 派生单测覆盖全部来源。

### 阶段 2：订阅表

```
新增：superagent/subscriptionRegistry.ts
改造：ideChatThreadEventBus → 持久化订阅表
新增：SQLite subscription 表
```

**验收**：多对多扇出成立；重启可从 Store 重建。

### 阶段 3：Eval 与工单

```
新增：superagent/policyCore.ts（gate）
新增：superagent/assessorCore.ts（assessment）
新增：superagent/engine.ts + evals.ts + tickets.ts
新增：superagent/stageCore.ts
新增：SQLite ticket / thread / decision 表
```

**验收**：完整 accept 链路；Main Session 无执行工具。

### 阶段 4：Effects / Outbox / 全双工

```
新增：superagent/effectsCore.ts
新增：superagent/outboxCore.ts
改造：asyncJobManagerCore（5s 阈值 + 槽位联动）
新增：SQLite effect / reply_receipt 表
```

**验收**：副作用可恢复；Outbox 同工单同会话有序。

### 阶段 5：状态与执行解耦

```
改造：领域状态从 JSONL 迁 SQLite
新增：stateDir 目录锁
改造：Engine 可无 UI 运行
```

**验收**：IDE 关闭后 Engine 仍运行；第二实例启动即失败。

## 5. 关键改造点与风险

| 改造点 | 风险 | 缓解 |
|---|---|---|
| 领域状态 JSONL → SQLite | 数据迁移复杂，可能丢历史 | 阶段 5 单独做；会话消息仍留 JSONL，只迁领域对象 |
| 入口从「直派」改「产 Trigger」 | 现有链路行为变化 | 阶段 1 只收口不改行为，回归测试覆盖 |
| `asyncJob` 阈值 60s → 5s | 后台作业激增，可能压垮 | 加并发上限；先灰度到部分场景 |
| Outbox 异步化发送 | 调用方从「拿到结果」变「拿到回执 id」 | 逐渠道迁移，保留同步兼容层 |
| 渠道适配器改 Source | 六个渠道全部要改 | 先做一个（Feishu），验证接口后再铺开 |

## 6. 命名建议（避免与现有概念混淆）

| 新概念 | 建议命名 | 避免与之混淆 |
|---|---|---|
| 准入策略 | `superagentPolicy` | `auxiliaryModelPolicy`（辅助服务策略） |
| 工单 | `Ticket` | `agentSession`（会话） |
| 派工 | `Assignment` | `SubAgent`（子代理） |
| 订阅 | `Subscription` | `ideChatThreadEvents`（UI 事件订阅） |
| Main Session | `orchestratorSession` | `teamLead`（现有 team 模式） |
| Executor Session | `workerSession` | `subAgentSession` |

**特别提醒**：`auxiliaryModelPolicy` 与 `superagentPolicy` 是完全不同的两件事，前者管「辅助模型能否使用」，后者管「谁能发起工作」。命名必须区分，否则后续维护极易混淆。

## 7. 文件规模预估

| 层 | 文件数 | 说明 |
|---|---|---|
| Engine 层 | 11 | 纯领域逻辑，无 I/O |
| 应用层 | 12 | 组装、队列、通知 |
| 策略准入 | 3 | 纯函数 + schema |
| 执行器 | 2 | 编排 + 后台 |
| Sources | 6 | 接口 + 注册 + 轮询 + 各源 |
| Store | 3 | 连接、仓储、迁移 |
| **后端合计** | **约 37** | 不含测试 |

**符合项目规则**：每个文件 ≤250 行，单一职责。原型 `engine.ts` 若超 250 行需进一步拆分 part。
