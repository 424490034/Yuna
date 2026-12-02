# 阶段 2：订阅表 + 前端六页骨架

> **并行窗口 W2**：后端建订阅表与 fan-out，前端搭六页静态骨架。
> 设计依据：[design/06-subscription.md](../design/06-subscription.md)、[design/33-panel-pages.md](../design/33-panel-pages.md)

## 1. 本阶段目标

| 泳道 | 目标 | 可验证结果 |
|---|---|---|
| **后端** | Ticket ↔ Thread 多对多订阅表 + fan-out | 同一 PR 多条事件扇出给同一 Ticket |
| **前端** | 六页完整静态布局（无数据） | 每页区块、筛选 Pills、空态齐全 |

## 2. 后端 WP 清单

### WP-B2.1 订阅表存储与索引

| 项 | 内容 |
|---|---|
| 依赖 | 阶段 1 |
| 产出 | `superagent/subscriptionRegistry.ts`、`subscriptionRegistry.test.ts` |
| 实现 | `subscription` 表（thread_key, ticket_id, own, context, node_id）；双向查询 |
| 验收 | ① 多对多增删查正确<br>② 重启后可从 Store 重建<br>③ `node_id` 默认 `'local'` |
| 参考 | [design/06](../design/06-subscription.md) 2.1、[design/15](../design/15-store.md) 表结构 |

**表结构**：

```sql
CREATE TABLE subscription (
  thread_key TEXT NOT NULL,
  ticket_id  TEXT NOT NULL,
  own        INTEGER NOT NULL DEFAULT 0,
  context    INTEGER NOT NULL DEFAULT 0,
  at         INTEGER NOT NULL,
  node_id    TEXT NOT NULL DEFAULT 'local',
  PRIMARY KEY (thread_key, ticket_id)
);
CREATE INDEX idx_sub_by_ticket ON subscription(ticket_id);
```

### WP-B2.2 fan-out 语义实现

| 项 | 内容 |
|---|---|
| 依赖 | WP-B2.1、WP-B1.3 |
| 产出 | 改造 `intake.ts` 的扇出段 |
| 实现 | 匹配 Trigger 扇出给所有订阅 Ticket，**不检查发送者、不授权** |
| 验收 | ① CI/机器人消息也能扇出<br>② 扇出不产生任何权限<br>③ 单测断言「扇出 ≠ 授权」 |
| 参考 | [design/06](../design/06-subscription.md) 3.1 |

**关键断言（单测必写）**：

```ts
it('扇出不授予权限', () => {
  intake.receive(botTrigger)                        // 机器人消息
  expect(subscribedTickets).toContain('T-001')      // 扇出成功
  expect(ticketMandate('T-001')).toBeUnchanged()    // 权限未变
})
```

### WP-B2.3 订阅变更三类操作

| 项 | 内容 |
|---|---|
| 依赖 | WP-B2.1 |
| 产出 | `dropSubscriptions` / `markUnrelated` / `followForContext` |
| 实现 | 人可解绑整 Thread；Executor 只能解绑自己 Ticket 的无关 Thread |
| 验收 | ① Executor 不能解绑自有 Thread（错误码 `sourceThread`）<br>② 人可解绑全部<br>③ followForContext 不授权 |
| 参考 | [design/06](../design/06-subscription.md) 2.2 |

### WP-B2.4 交回（handback）机制

| 项 | 内容 |
|---|---|
| 依赖 | WP-B2.1 |
| 产出 | `handback` 方法 + `followupOwners` 纯函数 |
| 实现 | 每 Ticket 每 Trigger 只交回一次；所有 owner 都交回才进 Eval |
| 验收 | ① 二次交回被拒（`handedBack`）<br>② 交回保留订阅<br>③ `followupOwners` 单测覆盖人/机器人/context 三情形 |
| 参考 | [design/06](../design/06-subscription.md) 2.3 |

### WP-B2.5 Passes 调度骨架

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.2 |
| 产出 | `superagent/passesCore.ts`、`passesCore.test.ts` |
| 实现 | 2 秒心跳 + 并发合并（`pumpAgain`）+ setup 门 |
| 验收 | ① 100 次并发请求最多跑 2 轮<br>② setup 未完成时不跑<br>③ 可中断 |
| 参考 | [design/24](../design/24-passes.md)、`proto:src/app/passes.ts` |

**不得复用 `IdeSchedulerService`**（30 秒 tick 用于用户 cron 任务，职责不同）。

## 3. 前端 WP 清单

### WP-F2.1 共享组件层

| 项 | 内容 |
|---|---|
| 依赖 | WP-F1.5 |
| 产出 | `components/StageMark.tsx`、`TicketLine.tsx`、`ThreadLine.tsx`、`DecisionLine.tsx`、`SaveBar.tsx`、`DisclosureRow.tsx`、`ConfirmButton.tsx` |
| 实现 | 按 design/33 第 5 节清单；全部走 `--void-*` 令牌 |
| 验收 | ① 每个组件独立可渲染<br>② 无硬编码颜色<br>③ `TicketLine` 统一三行高度 |
| 参考 | [design/33](../design/33-panel-pages.md) 第 5 节、`proto:src/client/rows.tsx` |

**这是六页共用的基础**，必须先做。

### WP-F2.2 Overview 页静态骨架

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.1 |
| 产出 | `pages/OverviewPage.tsx` |
| 实现 | 四区块布局：问题区 / 需要人 / 漏斗 / 负载（先渲染结构，数据留空） |
| 验收 | ① 四区块齐全<br>② 空态正确（无数据显示「无」）<br>③ 无详细列表（只汇总） |
| 参考 | [design/33](../design/33-panel-pages.md) 2.1 |

### WP-F2.3 Execution 页静态骨架（核心页）

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.1 |
| 产出 | `pages/ExecutionPage.tsx`、`components/TicketDetail.tsx` |
| 实现 | 状态头 + 筛选 Pills + 工单列表 + 详情折叠区 |
| 验收 | ① 五个筛选 Pills 可切换<br>② 详情分区齐全（动作/Trigger/Decision/授权/Input/订阅/派工）<br>③ 折叠默认收起二级以下 |
| 参考 | [design/33](../design/33-panel-pages.md) 2.5 |

### WP-F2.4 其余四页静态骨架

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.1 |
| 产出 | `pages/SourcePage.tsx`、`TriggerPage.tsx`、`EvalPage.tsx`、`SettingsPage.tsx` |
| 实现 | 各页区块结构 + 筛选 Pills + 空态 |
| 验收 | ① 四页各有明确职责展示<br>② Settings 五分组齐全<br>③ 每页有「(?)」说明入口 |

### WP-F2.5 API 客户端与轮询

| 项 | 内容 |
|---|---|
| 依赖 | 阶段 0 契约、WP-F1.5 |
| 产出 | `apis/superAgentApi.ts`、`hooks/usePoll.ts` |
| 实现 | 基于项目 `useRequest` 封装 22 个路由；`usePoll` 5 秒轮询 |
| 验收 | ① 全部路由有类型化方法<br>② 错误分四类（`unreachable`/`missing`/`issues`/`user`）<br>③ **无 mock** |
| 参考 | [design/27](../design/27-flow-ui-to-backend.md) 2.2-2.3 |

**必须用项目 `useRequest`**（`AGENTS.md` 请求封装规则），不能直接用 fetch。

## 4. 阶段 2 集成点

| 检查 | 方式 | 通过标准 |
|---|---|---|
| I1 订阅生效 | 同一 PR 两次事件 | 都扇出给同一 Ticket |
| I2 六页可导航 | 点击六个标签 | 每页有内容、无空白 |
| I3 API 客户端 | 编译 | 22 个路由类型全通过 |
| I4 无 mock | grep | `mock`/`stub` 零命中 |

## 5. 阶段 2 DoD

- [ ] 五个后端 WP 完成，单测全绿
- [ ] 五个前端 WP 完成，六页可导航
- [ ] 订阅表重启可重建
- [ ] 前端零 mock 数据
- [ ] `typecheck` / `rules:check` / `lint` 全绿
