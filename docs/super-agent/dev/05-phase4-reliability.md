# 阶段 4：可靠性（Effects/Outbox/Executor/后台）+ 其余四页

> **并行窗口 W4**：后端做副作用可靠性，前端接 Trigger/Eval/Source/Settings 四页。
> 完成后具备「派工 → 执行 → 报告 → 回写」的完整闭环。
> 设计依据：[design/08](../design/08-effects.md)、[design/09](../design/09-outbox.md)、[design/10](../design/10-executor.md)、[design/11](../design/11-background.md)

## 1. 本阶段目标

| 泳道 | 目标 | 可验证结果 |
|---|---|---|
| **后端** | 副作用可恢复 + 消息有序 + 执行器闭环 | 派工 → 执行 → 报告 → 回写 IM |
| **前端** | 其余四页接真数据 | 六页全部可用 |

## 2. 后端 WP 清单

### WP-B4.1 Effects 持久副作用队列

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.2（Store） |
| 产出 | `superagent/effectsCore.ts`、`effectsCore.test.ts` |
| 实现 | `effect` 表 + 事务内入队 + 提交后执行 + 指数退避 + `Later` 语义 |
| 验收 | ① 同 kind+key 合并（seq 不变、generation+1）<br>② 失败退避正确<br>③ `Later` 不计失败次数<br>④ 进程重启后待执行项不丢 |
| 参考 | [design/08](../design/08-effects.md)、`proto:src/app/effects.ts` |

**六种 kind**：`assessment` / `launch` / `delivery` / `relay` / `notice` / `reply`

| kind | 并发 | 有序 | 重试 |
|---|---|---|---|
| assessment | 4 | 否 | 2s→60s |
| launch | 空闲槽 | 否 | 5s→300s，三次 |
| delivery | 4 | 否 | 2s→60s |
| relay | 1 | **是** | 2s→60s |
| notice | 1 | **是** | 2s→60s |
| reply | 1 | 否 | 5s→300s |

### WP-B4.2 Outbox 外发与回执

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.1 |
| 产出 | `superagent/outboxCore.ts`、`outboxCore.test.ts` |
| 实现 | `reply_receipt` 表 + 同工单同会话有序 + 丢弃留档 + 幂等键 |
| 验收 | ① 同工单同会话严格有序<br>② 不同工单不互相阻塞<br>③ 丢弃保留原因（`channelGone`/`channelIgnored`）<br>④ 重试幂等（不重复发） |
| 参考 | [design/09](../design/09-outbox.md)、`proto:src/app/outbox.ts` |

**有序性断言**：

```ts
it('同工单同会话有序，不同工单不阻塞', () => {
  outbox.send(t1, 'ack')      // T-001 确认
  outbox.send(t1, 'result')   // T-001 结果
  outbox.send(t2, 'ack')      // T-002 确认 → 不等待 T-001
  expect(sentOrder).toEqual(['T-001:ack', 'T-002:ack', 'T-001:result'])
})
```

### WP-B4.3 Executor 执行器编排

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.1、WP-B3.4 |
| 产出 | `superagent/executorCore.ts`、`executorCore.test.ts` |
| 实现 | 一工单一会话一目录 + WorkerSlots（人的额外一槽）+ prepare 命令 |
| 验收 | ① 槽位上限生效<br>② 人的消息可用额外槽<br>③ 交接时释放槽位<br>④ prepare 失败 → 工单 failed |
| 参考 | [design/10](../design/10-executor.md)、`proto:src/executor/dsh.ts` |

**Provider 注入设计**（便于测试）：

```ts
interface ExecutorProvider {
  startSession(ticket: Ticket): Promise<{ sessionId: string }>
  deliverInput(sessionId: string, input: Input): Promise<void>
  stopSession(sessionId: string): Promise<void>
}
```

Yuna 实现 `provider` 时内部调 `runIdeChatTurn`；测试用 fake provider。

### WP-B4.4 后台工作与槽位保持

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.3 |
| 产出 | `superagent/backgroundCore.ts`；改造 `asyncJobManagerCore` |
| 实现 | **5 秒转后台**（从 60s 改）+ 后台未完成时保持 working + 30 分钟上限 |
| 验收 | ① 5 秒阈值生效<br>② 有后台作业时工单不报 waiting<br>③ 30 分钟杀 shell 不杀子代理<br>④ 交接后 shell 可续 |
| 参考 | [design/11](../design/11-background.md) 2.2 |

**关键改动**：`DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS` 从 `60_000` 改为 `5_000`，且区分角色（Main/Executor 5s，子代理 60s）。

### WP-B4.5 Report 处理与阶段联动

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.3、WP-B3.4 |
| 产出 | `assignments.ts` 完整实现 |
| 实现 | 六种 ReportState 处理 + attention 结构化 + 阶段更新 |
| 验收 | ① 六种状态各自触发正确阶段<br>② `attention` 转为 `person/answer`<br>③ `dropped` 结束工单且不发消息 |
| 参考 | [design/10](../design/10-executor.md) 2.5、[design/05](../design/05-ticket-lifecycle.md) |

### WP-B4.6 Executor 工具集

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.5 |
| 产出 | `superagent/tools/executor.ts`（6 个工具） |
| 实现 | `ack` / `report` / `handback` / `thread_follow` / `thread_unrelated` / `read` |
| 验收 | ① 无面向人的工具（无 `ask_user_question`）<br>② handback 幂等（每条一次）<br>③ 错误码全覆盖 |
| 参考 | [design/37](../design/37-tool-contracts.md) 4 节、`proto:src/app/tools/executor.ts` |

### WP-B4.7 失败与恢复

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.3、B4.5 |
| 产出 | `superagent/recoveryCore.ts` |
| 实现 | 四层失败处理（瞬态重试 / 受阻停投 / 重启恢复 / 源失败） |
| 验收 | ① 瞬态故障重试三次<br>② blocked 后停自动投递<br>③ 重启按 oldest-first 恢复且带恢复提示<br>④ 「已读」语义精确 |
| 参考 | [design/12](../design/12-recovery.md) |

### WP-B4.8 通知与中继

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.1 |
| 产出 | `superagent/noticesCore.ts` |
| 实现 | Notice 三元组 + 合并键（状态型固定/事件型 UUID）+ relay 唤醒 vs notice 静默 |
| 验收 | ① 状态型通知合并<br>② 事件型不合并<br>③ notice 不唤醒<br>④ 提问立即转发 |
| 参考 | [design/40](../design/40-notices-relays.md) |

### WP-B4.9 健康项系统

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.2 |
| 产出 | `superagent/healthCore.ts` |
| 实现 | 句柄认领 + 重复认领抛错 + `release` 后 no-op |
| 验收 | ① 重复认领抛错<br>② release 后 set 无效<br>③ 各模块正确认领 |
| 参考 | [design/34](../design/34-health-board.md)、`proto:src/infra/health.ts` |

## 3. 前端 WP 清单

### WP-F4.1 Trigger 页接真数据

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.4、后端 WP-B3.10 |
| 产出 | `TriggerPage.tsx` 数据接入 |
| 实现 | Thread 列表 + 筛选 + 详情（Trigger 去向/决策/订阅） |
| 验收 | ① 四种筛选可用<br>② disposition 正确展示（扇出/filtered/handback）<br>③ context-only 有标记 |

### WP-F4.2 Eval 页接真数据

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.4、后端 WP-B3.10 |
| 产出 | `EvalPage.tsx` 数据接入 |
| 实现 | Decision 列表 + 筛选 + 审计折叠 + 重新评估/忽略 |
| 验收 | ① 四种决策类型渲染<br>② unavailable 可忽略<br>③ 审计可展开<br>④ 暂停横幅正确 |

### WP-F4.3 Source 页接真数据

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.4、后端 WP-B3.10 |
| 产出 | `SourcePage.tsx` 数据接入 |
| 实现 | Source 卡片 + 开关 + 字段表单 + 事实展示 |
| 验收 | ① 字段由 `fields` 描述驱动渲染<br>② 开关立即生效<br>③ 健康状态正确 |

### WP-F4.4 Settings 页接真数据

| 项 | 内容 |
|---|---|
| 依赖 | WP-F2.4、后端 WP-B3.10 |
| 产出 | `SettingsPage.tsx` 数据接入 |
| 实现 | 五分组 + 每块独立保存条 + 版本历史 |
| 验收 | ① 五分组齐全<br>② 保存条按块独立（有改动才显示）<br>③ 乐观锁冲突有提示<br>④ 变更历史可读 |
| 参考 | [design/35](../design/35-settings-versioning.md) |

### WP-F4.5 通知与错误本地化

| 项 | 内容 |
|---|---|
| 依赖 | 阶段 0 错误码 |
| 产出 | `locales/superagent/*.json` |
| 实现 | 46 个拒绝码 + 21 个理由码 + 界面文案 |
| 验收 | ① 所有错误码有本地化<br>② 所有理由码有可读文案<br>③ 中英双语齐备 |

## 4. 阶段 4 集成点（关键）

| 检查 | 方式 | 通过标准 |
|---|---|---|
| **I1 完整闭环** | IM 消息 → 建单 → 派工 → 执行 → 报告 → 回写 | IM 收到结果消息 |
| **I2 后台不阻塞** | Executor 起长任务 | 工单保持 working，不误报 idle |
| **I3 消息有序** | 同时触发 ack + result | 确认先于结果到达 |
| **I4 重启恢复** | 执行中重启进程 | 按 oldest-first 恢复，带恢复提示 |
| **I5 六页全可用** | 逐页操作 | 无空白、无错位 |

## 5. 阶段 4 DoD

- [ ] 九个后端 WP 完成
- [ ] 五个前端 WP 完成
- [ ] **M3 达成**：派工 → 执行 → 报告 → 回写闭环
- [ ] Effects 重启不丢（单测 + 实机）
- [ ] Outbox 有序（单测断言）
- [ ] 六页全部接真数据，零 mock
- [ ] 全部门禁通过

## 6. 本阶段最高风险

| 风险 | 缓解 |
|---|---|
| `asyncJob` 阈值 60s→5s 导致后台作业激增 | 加并发上限；先只对 superagent 工单生效 |
| Executor 与现有 `runIdeChatTurn` 集成冲突 | 用 Provider 接口隔离，不改循环本体 |
| 五页同时接数据引发契约缺口集中暴露 | 每接一页做一次契约核对，缺口当轮修复 |
