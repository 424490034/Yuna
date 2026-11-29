# 阶段 5：状态解耦 + 联调

> **并行度降低**：本阶段前后端需要紧密联调。
> 设计依据：[design/31](../design/31-storage-compute-separation.md)、[design/38](../design/38-migration.md)、[design/16](../design/16-deployment.md)

## 1. 本阶段目标

| 泳道 | 目标 | 可验证结果 |
|---|---|---|
| **后端** | 领域状态迁 SQLite + 目录锁 + 进程解耦 | IDE 关闭后 Engine 仍运行 |
| **前端** | 双向互跳 + 全流程联调 | 点击 → 后端 → 界面反馈闭环 |

## 2. 后端 WP 清单

### WP-B5.1 领域状态迁移

| 项 | 内容 |
|---|---|
| 依赖 | 阶段 4 |
| 产出 | `superagent/migrationCore.ts`、迁移测试 |
| 实现 | schema 版本 + 单事务迁移 + 逐记录错误定位 |
| 验收 | ① 单事务（失败全回滚）<br>② 逐记录错误信息（`ticket T-042: ...`）<br>③ 过老库拒绝并提示 |
| 参考 | [design/38](../design/38-migration.md) |

**本 WP 的范围界定**：

| 数据 | 存储 | 是否迁移 |
|---|---|---|
| Trigger / Thread / Ticket / Decision / Assignment | **SQLite** | 新建表，无历史数据 |
| Effect / Outbox 回执 | **SQLite** | 新建表 |
| **会话消息（对话内容）** | JSONL（保持） | **不迁** |

**关键**：只迁领域对象，会话消息继续留 JSONL。`workerSessionId` 关联两者。

### WP-B5.2 目录锁与单实例

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.2 |
| 产出 | `superagent/stateLock.ts` |
| 实现 | `stateDir` 目录锁（stale 30s + onCompromised 主动停止） |
| 验收 | ① 第二实例启动即失败并给出明确提示<br>② 锁丢失时主动停止<br>③ 崩溃后 stale 自动释放 |
| 参考 | [design/16](../design/16-deployment.md) 2.1 |

**注意**：Electron 已有 `requestSingleInstanceLock`（进程级），但**不能防「同一 stateDir 被不同实例打开」**，仍需目录锁。

### WP-B5.3 Engine 进程解耦（首期本机）

| 项 | 内容 |
|---|---|
| 依赖 | WP-B5.1、B5.2 |
| 产出 | Engine 可无 UI 运行；Electron 通过 RPC 调用 |
| 实现 | 抽取 `SessionStore` 接口；Engine 独立进程；复用 `src/server/bridgeSecure` |
| 验收 | ① IDE 关闭后 Engine 仍处理渠道消息<br>② Engine 重启不丢工单<br>③ RPC 断线可重连 |
| 参考 | [design/31](../design/31-storage-compute-separation.md) 2.2 |

**首期范围**：只做「本机进程解耦」，不做跨机器（多主机留扩展）。

### WP-B5.4 无头事件外发

| 项 | 内容 |
|---|---|
| 依赖 | WP-B5.3 |
| 产出 | 改造事件推送链 |
| 实现 | 无窗口时事件不丢弃，走显式外发通道 |
| 验收 | ① 无 IDE 窗口时事件仍可送达订阅者<br>② 不依赖 `pushIdeChatEvent` 的窗口回退 |
| 风险 | **`pushIdeChatEvent` 无窗口时静默丢弃**（project_memory 已记录），必须改造 |

### WP-B5.5 Message 投递幂等

| 项 | 内容 |
|---|---|
| 依赖 | WP-B4.3 |
| 产出 | `superagent/deliveryCore.ts` |
| 实现 | messageId 派生 + 三重来源检查（实时/历史/inbox）+ 来源标签 |
| 验收 | ① 重试不重复投递<br>② 重启后不重复<br>③ 系统消息不标成 user |
| 参考 | [design/44](../design/44-agent-delivery.md) |

## 3. 前端 WP 清单

### WP-F5.1 双向互跳

| 项 | 内容 |
|---|---|
| 依赖 | WP-F1.3、后端 WP-B3.10 |
| 产出 | IDE 侧「查看所属工单」入口 + Harness 侧「打开会话」入口 |
| 实现 | 复用 `IdeWindowOpenParams`；`jump` 参数 |
| 验收 | ① IDE → Harness 定位到工单<br>② Harness → IDE 切到会话<br>③ 目标窗口未就绪时意图补推<br>④ 单跳不递归 |
| 参考 | [design/19](../design/19-panel-entry.md) 2.4-2.6 |

**入口显示规则**：仅当会话确实属于某工单时才显示（solution.md 14 章第 4 条）。

### WP-F5.2 全流程联调

| 项 | 内容 |
|---|---|
| 依赖 | 全部后端 WP |
| 产出 | 联调记录 |
| 实现 | 按 26 篇的 14 环节逐段验证 |
| 验收 | ① 14 环节全部可达<br>② 6 个断点表现符合设计<br>③ 时序符合（异步边界） |

**联调清单（按 design/26）**：

| 环节 | 验证点 |
|---|---|
| ① Source | 消息进来产出 Trigger |
| ② Intake | 幂等/过滤/扇出正确 |
| ③ Passes | 2 秒内推进 |
| ④ gate | 强度判定正确 |
| ⑤ assessment | 候选投递 |
| ⑥ 研判 | 逐规则判定 |
| ⑦ 校验 | 五道门 |
| ⑧ 建单 | 五项原子 |
| ⑨ 确认外发 | 消息到达 IM |
| ⑩ 派工 | prepare + Session |
| ⑪ 执行 | 工具调用 |
| ⑫ 报告 | 状态回传 |
| ⑬ 阶段 | 界面更新 |
| ⑭ 回写 | 结果到达 IM |

### WP-F5.3 重启与断连体验

| 项 | 内容 |
|---|---|
| 依赖 | WP-F5.2 |
| 产出 | 重启检测 UI + 断连提示 |
| 实现 | `restarts` 计数触发重拉；断连显示明确提示 |
| 验收 | ① Engine 重启后界面自动刷新<br>② 断连时提示「主机未响应」而非「记录不存在」<br>③ 恢复后自动恢复 |

## 4. 阶段 5 集成点

| 检查 | 方式 | 通过标准 |
|---|---|---|
| **I1 关窗不断** | 关闭 IDE 窗口，发 IM 消息 | 工单正常推进 |
| **I2 重启不丢** | 执行中重启 Engine | 工单按 oldest-first 恢复 |
| **I3 双实例拒绝** | 启动第二个实例 | 失败并提示 |
| **I4 互跳** | 双向跳转 | 定位正确、不递归 |

## 5. 阶段 5 DoD

- [ ] 五个后端 WP 完成
- [ ] 三个前端 WP 完成
- [ ] **M4 达成**：端到端可用
- [ ] IDE 关闭后渠道/cron 工单仍推进
- [ ] 第二实例启动即失败
- [ ] 14 环节联调全通过

## 6. 本阶段最高风险

| 风险 | 缓解 |
|---|---|
| 进程解耦改动面大 | 首期只做本机解耦，复用 `bridgeSecure` 现成通道 |
| 无头事件丢弃 | 显式改造事件外发，不依赖窗口 |
| 迁移丢数据 | 单事务 + 逐记录定位；上线前先在测试 stateDir 演练 |
