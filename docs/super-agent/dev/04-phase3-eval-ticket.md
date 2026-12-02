# 阶段 3：Eval + 工单生命周期 + 两个核心页

> **并行窗口 W3 前半**：后端做 gate/assessment/Ticket/Views，前端接 Overview 与 Execution 真数据。
> 这是**系统分水岭**：完成后具备「消息 → 判定 → 建单」的完整能力。
> 设计依据：[design/03](../design/03-policy-gate.md)、[design/04](../design/04-assessment.md)、[design/05](../design/05-ticket-lifecycle.md)、[design/32](../design/32-panel-view-layer.md)

## 1. 本阶段目标

| 泳道 | 目标 | 可验证结果 |
|---|---|---|
| **后端** | 完整 accept 链路 + 视图层 | IM 消息 → gate → assessment → 建单 → 派工入队 |
| **前端** | Overview + Execution 接真数据 | 真实工单显示阶段、可触发动作 |

## 2. 后端 WP 清单（严格依赖顺序）

### WP-B3.1 gate 准入（纯代码）

| 项 | 内容 |
|---|---|
| 依赖 | 阶段 2 |
| 产出 | `superagent/gateCore.ts`、`gateCore.test.ts` |
| 实现 | 白名单 + admission 三行三列 + 机器人识别；产出 `{strength, basis}` |
| 验收 | ① 穷举三行三列单测<br>② 未寻址永不 explicit<br>③ 机器人最多 inferred<br>④ **零模型调用**（断言无 LLM） |
| 参考 | [design/03](../design/03-policy-gate.md) 2.2、`proto:src/policy.ts` |

**关键约束（单测必写）**：

```ts
it('未寻址消息永不 explicit', () => {
  const r = gate({ addressed: undefined, sender: 'listed-person' })
  expect(r.strength).not.toBe('explicit')
})
```

### WP-B3.2 Policy 版本化

| 项 | 内容 |
|---|---|
| 依赖 | WP-B3.1 |
| 产出 | `superagent/policyCore.ts` + schema |
| 实现 | hash(规则 + accept 模式 + 各源分片)；版本变化通知受影响工单 |
| 验收 | ① 同配置同 hash<br>② 改规则版本变<br>③ 不立即吊销 Mandate |
| 参考 | [design/03](../design/03-policy-gate.md) 5 节 |

### WP-B3.3 assessment 校验器（纯函数）

| 项 | 内容 |
|---|---|
| 依赖 | 无（可与 B3.1 并行） |
| 产出 | `superagent/assessmentCore.ts`、`assessmentCore.test.ts` |
| 实现 | `assessmentOutcome()` 五道门 + `directionAllowed()` |
| 验收 | ① 五道门逐一单测<br>② 逐规则必须全覆盖（缺一抛错）<br>③ inferred + 非 auto → 降级 observe |
| 参考 | [design/04](../design/04-assessment.md) 2.2、`proto:src/policy.ts#L40-L61` |

**五道门**：

| 门 | 条件 | 不过的后果 |
|---|---|---|
| 1 | 覆盖每条 enabled 规则恰好一次 | 抛错 |
| 2 | `directionAllowed()` | 降级 ignore |
| 3 | 至少命中一条规则 | 降级 ignore |
| 4 | accept 必须有 `intent_evidence` | 抛错 |
| 5 | inferred + 非 auto | 降级 observe（记 `would_accept`） |

### WP-B3.4 Ticket 数据模型与阶段判定

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.2 |
| 产出 | `superagent/ticketCore.ts`、`stageCore.ts` + 两个测试 |
| 实现 | Ticket/Mandate 类型 + 落库 + `ticketStage()` 纯函数 |
| 验收 | ① 阶段表八个分支单测全覆盖（首匹配即胜）<br>② `canRetry` 两情形正确<br>③ 阶段纯函数无 I/O |
| 参考 | [design/05](../design/05-ticket-lifecycle.md) 2.1、`proto:src/core/stage.ts`（26 行可直译） |

**这是最容易直译的一块**——原型 `stage.ts` 是纯函数，可直接移植。

### WP-B3.5 Engine 骨架与五个 part

| 项 | 内容 |
|---|---|
| 依赖 | WP-B3.4 |
| 产出 | `superagent/engine.ts` + `part.ts` + `intake/evals/tickets/assignments/replies` 五个骨架 |
| 实现 | 全同步；单一写入者；角色 Pick 收窄 |
| 验收 | ① 所有方法同步（无 async）<br>② 每个 part 只改自己字段<br>③ 角色接口不能跨调用 |
| 参考 | [design/07](../design/07-engine.md)、`proto:src/core/engine.ts` |

### WP-B3.6 Eval 批处理与 Decision

| 项 | 内容 |
|---|---|
| 依赖 | WP-B3.1、B3.2、B3.5 |
| 产出 | `evals.ts` 完整实现 |
| 实现 | 同 Thread 多 Trigger 合批 → gate → 候选 → deadline → 超时重排（两次）→ 第三次 unavailable |
| 验收 | ① 同 Thread 合批单测<br>② 超时三次升级为 unavailable<br>③ Policy 变化时重排队 |
| 参考 | [design/04](../design/04-assessment.md) 3.5 |

### WP-B3.7 accept 原子事务

| 项 | 内容 |
|---|---|
| 依赖 | WP-B3.4、B3.5 |
| 产出 | `tickets.ts` 的 `create` |
| 实现 | 一个事务内：建 Ticket + Mandate + 首个 Assignment + 订阅 + 确认回复 + 入队 launch |
| 验收 | ① 五项原子（任一失败全回滚）<br>② 幂等（同 Trigger 不重复建单）<br>③ 单测验证回滚 |
| 参考 | [design/05](../design/05-ticket-lifecycle.md) 4.1 |

### WP-B3.8 Main Session 工具集

| 项 | 内容 |
|---|---|
| 依赖 | WP-B3.5 |
| 产出 | `superagent/tools/main.ts`（15 个工具） |
| 实现 | `orchestrator_route` 的 reads/needs 校验 + 其余 14 个 |
| 验收 | ① **无任何执行类工具**（结构化断言）<br>② 逐项校验（一项被拒不阻断其余）<br>③ 配置保存工具拒绝非显式请求 |
| 参考 | [design/37](../design/37-tool-contracts.md)、`proto:src/app/tools/main.ts` |

**最关键的单测**：

```ts
it('Main 工具集不含执行类工具', () => {
  const names = buildOrchestratorTools().map(t => t.name)
  expect(names).not.toContain('run_command')
  expect(names).not.toContain('read_file')
  expect(names).not.toContain('write_file')
})
```

### WP-B3.9 视图数据层

| 项 | 内容 |
|---|---|
| 依赖 | WP-B3.4、B3.6 |
| 产出 | `superagent/views/*.ts`（overview/tickets/threads/sources） |
| 实现 | Store 读 → DTO 纯函数；十种问题 kind；漏斗统计；basisFacts |
| 验收 | ① 十种问题 kind 各有触发条件与单测<br>② 排除规则防重复（Source/sync/evals）<br>③ 计数 = 链接列表长度 |
| 参考 | [design/32](../design/32-panel-view-layer.md)、`proto:src/app/views/*.ts` |

### WP-B3.10 HTTP 路由落地

| 项 | 内容 |
|---|---|
| 依赖 | WP-B3.9 |
| 产出 | `superagent/http.ts` + 路由注册 |
| 实现 | 22 个路由（契约阶段 0 已定）；三步模式（解析→Engine→最小响应） |
| 验收 | ① 22 个路由全部可达<br>② 错误码映射 404/400<br>③ 动作只改状态不等异步 |
| 参考 | [design/27](../design/27-flow-ui-to-backend.md) 2.7 |

## 3. 前端 WP 清单

### WP-F3.1 Overview 接真数据

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.2、后端 WP-B3.9/B3.10 |
| 产出 | `OverviewPage.tsx` 数据接入 |
| 实现 | `usePoll('GET overview')` + 十种问题渲染 + 漏斗 + 负载 |
| 验收 | ① 九种问题 kind 都可渲染（第十种 evals 由 unavailable 覆盖）<br>② 数字可点击跳转<br>③ 健康时空态不占位 |
| 参考 | [design/33](../design/33-panel-pages.md) 2.1 |

### WP-F3.2 Execution 接真数据

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.3、后端 WP-B3.9/B3.10 |
| 产出 | `ExecutionPage.tsx` + `TicketDetail.tsx` 数据接入 |
| 实现 | 工单列表 + 详情 + 三个动作（retry/stop/打开会话）+ 暂停开关 |
| 验收 | ① 阶段标记正确渲染<br>② 动作按钮按阶段显示/隐藏<br>③ 破坏性动作二次确认<br>④ 按钮有 loading |
| 参考 | [design/33](../design/33-panel-pages.md) 2.5 |

**动作按钮的显示规则**（必须与后端 `actions` 字段一致，不得前端自算）：

```tsx
{ticket.actions.retry && <ConfirmButton ... loading={busy} />}
{ticket.actions.stop && <ConfirmButton ... loading={busy} />}
```

### WP-F3.3 动作执行 Hook

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.5 |
| 产出 | `hooks/useAction.ts` |
| 实现 | 防重入（引用锁）+ busy 态 + 成功重载 + 失败 toast |
| 验收 | ① 连续点击只发一次请求<br>② busy 期间按钮 loading<br>③ 错误分类显示 |
| 参考 | [design/27](../design/27-flow-ui-to-backend.md) 2.4、`proto:src/client/provider.tsx#L42-L56` |

## 4. 阶段 3 集成点（关键）

| 检查 | 方式 | 通过标准 |
|---|---|---|
| **I1 完整建单链路** | IM 群 @Agent 提一个请求 | 面板出现新工单，阶段为 `working/queued` |
| **I2 观察模式留痕** | 推断类候选 | Eval 页出现 `would_accept` 记录 |
| **I3 前端动作** | 面板点「停止」 | 工单立即变 ended，worker 随后停止 |
| **I4 问题可见** | 制造一个 setup 问题 | Overview 显示且可跳转修复 |

## 5. 阶段 3 DoD

- [ ] 十个后端 WP 完成
- [ ] 三个前端 WP 完成
- [ ] **完整 accept 链路端到端可验证**（M2 达成）
- [ ] Main Session 无执行工具（结构化断言）
- [ ] gate 零模型调用（断言）
- [ ] 视图层十种问题 kind 全覆盖
- [ ] 全部门禁通过

## 6. 本阶段最高风险

| 风险 | 缓解 |
|---|---|
| Engine 全同步改造触碰现有异步代码 | 新建独立 Engine，**不改造** `runIdeChatTurn` |
| 领域状态迁 SQLite 引发数据问题 | 本阶段只建新表，**不迁 JSONL**（迁移留阶段 5） |
| 前端接真数据后发现契约缺字段 | 走契约变更流程（01-contract 第 4 节） |
