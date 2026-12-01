# 端到端场景测试

> 覆盖 [design/26](../design/26-flow-end-to-end.md) 的六条真实使用场景。
> **每个场景必须从真实入口进入，走完整链路，真实调用模型。**

## 场景总览

| 编号 | 场景 | 起点 | 关键验证 |
|---|---|---|---|
| TC-E2E-01 | 首次使用 | 新 stateDir | setup 引导 |
| TC-E2E-02 | 明确请求 | IM @Agent | 建单→执行→PR→回写 |
| TC-E2E-03 | 被动发现 | 群讨论未 @ | observe 留痕 |
| TC-E2E-04 | 人工介入 | 面板动作 | 立即响应 |
| TC-E2E-05 | 面板重试 | 面板按钮 | 跳过 gate 直达执行 |
| TC-E2E-06 | 定时触发 | cron | 非人触发走 assessment |

---

## TC-E2E-01 首次使用：setup 引导

| 项 | 内容 |
|---|---|
| 覆盖 | design/41 全篇 |
| 前置 | 全新 stateDir，无任何配置 |
| 步骤 | ① 启动实例<br>② 打开 Harness 面板<br>③ 查看 Overview |
| 预期 | ① Overview 首屏显示 `setup` 问题<br>② 点击可跳到 Settings<br>③ 补齐配置后问题消失<br>④ 补齐后 Engine 能处理消息 |
| 证据 | ① 首屏截图（含 setup 问题）<br>② Setup 前后 `configured()` 状态<br>③ 补配置后发消息成功处理 |
| 判定 | 引导完整且可修复 |

**关键验证点**：setup 未完成时，passes **不执行**（TC-P2-15 的端到端版）。

---

## TC-E2E-02 明确请求：完整链路（最重要）

| 项 | 内容 |
|---|---|
| 覆盖 | design/26 全部 14 环节 |
| 前置 | setup 完成，白名单含 tester，仓库可写 |
| 步骤 | ① 在 IM 群 @Agent「修复登录页的报错，改成显示友好提示」<br>② 持续观察面板与 IM |
| 预期 | 见下方 14 环节检查表 |

### 14 环节验证清单

| # | 环节 | 期望证据 |
|---|---|---|
| ① | Source 收事件 | Trigger 落库，来源标记正确 |
| ② | Intake 摄入 | 幂等通过 + 扇出完成 |
| ③ | Passes 调度 | 2 秒内推进（日志时间戳） |
| ④ | gate 准入 | strength=explicit，basis.via=addressed |
| ⑤ | 候选投递 | assessment effect 出现 |
| ⑥ | assessment 研判 | **真实模型调用**，rule_assessments 全覆盖 |
| ⑦ | 结果校验 | 五道门全过 |
| ⑧ | 建单事务 | Ticket + Mandate + Assignment + 订阅 + 确认 同时存在 |
| ⑨ | 确认外发 | IM 收到「已接单」确认 |
| ⑩ | 派工启动 | prepare 执行 + Session 创建 |
| ⑪ | 执行开发 | 工具调用日志（读文件/改文件/跑测试） |
| ⑫ | 报告 | state=ready，含 pr_number 与真实 URL |
| ⑬ | 阶段更新 | 面板变 person/review |
| ⑭ | 结果回写 | IM 收到结果 + PR 链接 |

| 证据 | ① 全链路日志切片<br>② 面板六页对应截图<br>③ DB 快照（ticket/mandate/assignment）<br>④ IM 消息截图<br>⑤ PR 真实 URL |
|---|---|
| 判定 | 14 环节全部有证据 |

**这是本方案最重要的单条用例**。它证明整个系统可用。

**执行脚本**：

```powershell
node scripts/sa-test-harness.mjs --scenario e2e-explicit-request
```

---

## TC-E2E-03 被动发现：observe 留痕

| 项 | 内容 |
|---|---|
| 覆盖 | design/04 2.2 门 5、design/28 2.1 |
| 前置 | accept 模式 = observe；群监听全部消息 |
| 步骤 | ① 两个非白名单成员在群里讨论「这个列表加载太慢了，应该加个骨架屏」<br>② 等 60 秒<br>③ 查 Eval 页与工单 |
| 预期 | ① **不建单**（observe 模式）<br>② Eval 页出现 Decision：kind=ignore, reason=observed<br>③ audit.would_accept=true<br>④ audit.proposal 含 title/scope<br>⑤ 同一 Thread 后续消息不重复判定 |
| 证据 | ① Eval 页截图<br>② Decision 完整 JSON<br>③ 工单数未变<br>④ ai.log 该轮 assessment |
| 判定 | 留痕但零副作用 |

**为什么重要**：这是「Agent 主动性但安静」的核心体现——它有判断，但不在 observe 模式下擅自行动。

---

## TC-E2E-04 人工介入：立即响应

| 项 | 内容 |
|---|---|
| 覆盖 | design/30 全篇 |
| 前置 | 有工单 A 在执行中 |
| 步骤 | ① 面板点「停止」<br>② 立即查工单状态<br>③ 观察 worker 是否真停 |
| 预期 | ① 点击后**立即**变 ended（不等 worker）<br>② Mandate 撤回<br>③ worker 随后停止（异步）<br>④ 该工单不再接收任何消息 |
| 证据 | ① 点击后 1 秒内截图<br>② Mandate 撤回记录<br>③ worker 进程终止日志 |
| 判定 | 立即响应 + 异步收尾 |

### 子场景：重试

| 步骤 | ① 让工单 blocked<br>② 点「重试」 |
|---|---|
| 预期 | 结束当前 Assignment，建新 Assignment（同 Session 同目录），带入未读 Input |
| 证据 | 两个 Assignment 记录 |

### 子场景：提问闭环

| 步骤 | ① Worker 提问<br>② 人在原会话回答 |
|---|---|
| 预期 | ① 阶段 person/answer<br>② 回答作为 Trigger 扇出<br>③ Worker 收到后**显式清除**问题 |
| 证据 | attention 字段清空 |

---

## TC-E2E-05 面板重试：跳过 gate

| 项 | 内容 |
|---|---|
| 覆盖 | design/26 3.2 起点 B |
| 步骤 | ① 工单 A blocked<br>② 面板点重试 |
| 预期 | ① **不经** gate 与 assessment<br>② 直接建新 Assignment<br>③ 沿用原 Mandate |
| 证据 | ① 无新 Decision<br>② 新 Assignment 记录<br>③ gate 日志无该次 |
| 判定 | 直达执行 |

---

## TC-E2E-06 定时触发：非人走 assessment

| 项 | 内容 |
|---|---|
| 覆盖 | design/26 3.3 起点 C |
| 前置 | 配置一个 cron Source（如每日巡检） |
| 步骤 | ① 触发 cron（或设 1 分钟后执行）<br>② 观察 gate 与 assessment |
| 预期 | ① Trigger 的 human=false<br>② gate 给 inferred 或 not admitted<br>③ 必须过 assessment（不能直达）<br>④ auto 模式下符合规则则建单 |
| 证据 | ① Trigger human 标记<br>② gate 输出<br>③ assessment 记录 |
| 判定 | 非人不可直达 |

---

## TC-E2E-07 交回链路（跨工单）

| 项 | 内容 |
|---|---|
| 覆盖 | design/06 2.3、design/29 2.2 |
| 步骤 | ① 工单 A 收到一条属于工单 B 范围的消息<br>② Executor 调 handback<br>③ 观察是否进入 Eval 并可能建 B |
| 预期 | ① 交回成功<br>② 该消息重新进入 Eval<br>③ 若符合规则则建工单 B<br>④ **不**在 A 的会话里确认该消息 |
| 证据 | ① handback 记录<br>② 新 Eval<br>③ 工单 B<br>④ A 无 ack |
| 判定 | 交回闭环 |

---

## TC-E2E-08 Thread 无关退订

| 项 | 内容 |
|---|---|
| 覆盖 | design/06 2.2 |
| 步骤 | ① 人把无关 Thread Z 附到工单 A<br>② Executor 调 thread_unrelated |
| 预期 | ① A 解绑 Z<br>② **不**在 Z 中发言<br>③ A 其它订阅保留 |
| 证据 | ① subscription 变化<br>② Z 无机器人回复 |
| 判定 | 正确解绑 |

---

## TC-E2E-09 多工单并行

| 项 | 内容 |
|---|---|
| 覆盖 | design/10 2.2、design/06 3.3 |
| 步骤 | ① 同时提 3 个互不相关的请求<br>② 观察调度 |
| 预期 | ① 3 个工单都有独立 Session 与目录<br>② 按槽位并发（超出排队）<br>③ 互不干扰 |
| 证据 | ① 3 个 Session 截图<br>② 槽位计数<br>③ 3 个 PR |
| 判定 | 隔离且并发受控 |

---

## TC-E2E-10 人优先于新工作

| 项 | 内容 |
|---|---|
| 覆盖 | design/10 2.2 |
| 前置 | maxWorkers=2，已满 |
| 步骤 | ① 新提第 3 个请求（应排队）<br>② 人对已结束的工单发消息 |
| 预期 | ① 第 3 个请求排队<br>② 人的恢复**立即**执行（额外槽） |
| 证据 | ① 第 3 个阶段 queued<br>② 恢复工单阶段 working |
| 判定 | 人优先 |

---

## 场景汇总

| 用例 | 场景 | 状态 |
|---|---|---|
| TC-E2E-01 | 首次使用引导 | ☐ |
| **TC-E2E-02** | **完整链路 14 环节** | ☐ |
| TC-E2E-03 | observe 留痕 | ☐ |
| TC-E2E-04 | 人工介入 | ☐ |
| TC-E2E-05 | 面板重试 | ☐ |
| TC-E2E-06 | 定时触发 | ☐ |
| TC-E2E-07 | 交回链路 | ☐ |
| TC-E2E-08 | 无关退订 | ☐ |
| TC-E2E-09 | 多工单并行 | ☐ |
| TC-E2E-10 | 人优先 | ☐ |
