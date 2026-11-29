# 阶段 3 测试：gate / assessment / 工单生命周期

> 覆盖 [design/03](../design/03-policy-gate.md)、[design/04](../design/04-assessment.md)、[design/05](../design/05-ticket-lifecycle.md)、[design/28](../design/28-flow-task-understanding.md)
> **本组全部真实调用模型**，重点验证「Agent 如何理解任务」的判断质量。

## A. gate 准入（纯代码，无模型）

### TC-P3-01 白名单 + 寻址 → explicit

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/03 2.1 |
| 步骤 | 白名单内的人在群里 @Agent 提需求 |
| 预期 | gate 产出 `{strength: 'explicit', basis: {via: 'addressed'}}` |
| 证据 | ① Mandate.basis<br>② 日志 gate 判定 |
| 判定 | explicit + addressed |

### TC-P3-02 白名单内未寻址 → 按 admission 表

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/03 2.2 |
| 步骤 | 白名单内的人发言但未 @Agent（群设为全部消息） |
| 预期 | 按 `listedUnaddressed` 单元格（默认 inferred） |
| 证据 | gate 输出与配置一致 |
| 判定 | 与表格配置匹配 |

### TC-P3-03 未寻址永不 explicit（硬规则）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/03 3.2 |
| 步骤 | ① 把 `unlistedUnaddressed` 设为 inferred<br>② 陌生人未 @ 发言 |
| 预期 | **不可能**得到 explicit |
| 证据 | gate 输出永不含 explicit |
| 判定 | 穷举验证无 explicit |

### TC-P3-04 机器人最多 inferred

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/03 2.4 |
| 步骤 | ① 把某机器人加入 bot 列表<br>② 该机器人 @Agent |
| 预期 | strength = inferred（**不可能** explicit） |
| 证据 | ① Mandate.strength<br>② 即使命中「unlistedAddressed=explicit」单元格，机器人仍走 bot 列表 |
| 判定 | inferred 且不越权 |

### TC-P3-05 gate 零模型调用

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/03 3.1 |
| 步骤 | 发 100 条噪音消息（闲聊） |
| 预期 | ① 日志中**无**对应模型调用<br>② 全部在 gate 被过滤或忽略 |
| 证据 | ai.log 中该时段无模型调用记录 |
| 判定 | 零模型调用 |

## B. assessment 研判（真实模型）

### TC-P3-06 明确请求 → accept

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/28 2.1（三事实全成立） |
| 步骤 | 白名单发「这个按钮标签改成 Save 就行」+ 本项目截图 |
| 预期 | ① 三个事实成立<br>② 逐规则判定有命中<br>③ `direction.target_basis = specified`<br>④ decision = accept |
| 证据 | ① Decision 记录（含 rule_assessments）<br>② Mandate（含 matchedRules）<br>③ ai.log 中 assessment 轮次 |
| 判定 | accept + 五道门全过 |

### TC-P3-07 纯偏好 → ignore

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/28 2.1 反例 |
| 步骤 | 发「也许我们的应用也该像他们那样显示未读数」（分享别产品讨论） |
| 预期 | decision = ignore，reason 指向「非实现请求」 |
| 证据 | Decision 记录 + 理由 |
| 判定 | ignore 且理由正确 |

### TC-P3-08 视觉类无明确目标 → ignore

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/28 2.6 |
| 步骤 | 发截图 + 「这个页面感觉怪怪的，优化一下」 |
| 预期 | decision = ignore（directionUnsettled） |
| 证据 | Decision.reason.code |
| 判定 | ignore + directionUnsettled |

### TC-P3-09 视觉类有明确目标 → accept

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/28 2.6 例外 |
| 步骤 | 发本项目截图 + 「这个按钮和其他卡片不一样，改成 24px 间距」 |
| 预期 | accept（target_basis = specified） |
| 证据 | Decision + Mandate |
| 判定 | accept |

### TC-P3-10 短句同意确认更早提议 → accept

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/28 2.2 |
| 步骤 | ① A 说「这个按钮标签改成 Save 吧」<br>② B 说「好，就这么改」 |
| 预期 | ① B 的消息触发 accept<br>② 合并 A 的提议作为依据 |
| 证据 | Decision 的 intent_evidence 引用 A 的原话 |
| 判定 | accept + evidence 含 A 的提议 |

### TC-P3-11 逐规则判定必须全覆盖

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/04 2.2 门 1 |
| 前置 | 启用 3 条规则 |
| 步骤 | 触发一次 assessment |
| 预期 | `rule_assessments` 恰好 3 条，覆盖全部 3 个 rule_id |
| 证据 | Decision.audit.rule_assessments |
| 判定 | 3 条且 id 不重不漏 |

### TC-P3-12 未命中规则 → ignore

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/04 2.2 门 3 |
| 步骤 | 发一个不属于任何启用规则范围的小请求 |
| 预期 | ignore，reason = noRuleMatched |
| 证据 | Decision.reason.code |
| 判定 | noRuleMatched |

### TC-P3-13 observe 模式只留痕不建单（关键）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/04 2.2 门 5 |
| 前置 | accept 模式 = observe；候选为 inferred |
| 步骤 | 群里非白名单成员提一个符合规则的具体请求 |
| 预期 | ① **不建单**<br>② Decision.kind = ignore<br>③ `audit.would_accept = true`<br>④ `audit.proposal` 含 title/scope |
| 证据 | ① Eval 页显示「would accept」<br>② Decision JSON<br>③ 工单数未增加 |
| 判定 | 留痕但不建单 |

**这是观察模式的核心价值**——人能看到「如果开 auto 它会做什么」。

### TC-P3-14 auto 模式正判定建单

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/04 2.2 门 5 |
| 前置 | accept 模式 = auto |
| 步骤 | 同 TC-P3-13 |
| 预期 | 实际建单 |
| 证据 | 工单数 +1，Decision.kind = accept |
| 判定 | 建单成功 |

### TC-P3-15 工具故障 → unavailable 而非 ignore

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/28 2.5 |
| 步骤 | 构造一个必须读图但图读不了的场景（如临时改错图片路径） |
| 预期 | decision = unavailable（不是 ignore） |
| 证据 | Decision.kind = unavailable |
| 判定 | unavailable |

**为什么必须区分**：如果记成 ignore，那次评估就永久丢失，没人知道「其实没判成」。

### TC-P3-16 防止重复建单（讨论继续原工单）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/28 2.7 |
| 前置 | 工单 A 已存在且该 Thread 有 A |
| 步骤 | 人在同一 Thread 继续讨论 A 的内容 |
| 预期 | 不建重复单（候选卡片列出已有工单，模型应 ignore） |
| 证据 | 工单数不变；Decision reason 指向已存在 |
| 判定 | 未重复建单 |

### TC-P3-17 intent_evidence 必填（accept 时）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/04 2.2 门 4 |
| 步骤 | 若模型 accept 但未给 evidence |
| 预期 | 校验抛错，该次判定失败（不静默通过） |
| 证据 | 错误日志 |
| 判定 | 抛错而非放行 |

## C. 工单生命周期

### TC-P3-18 accept 原子事务

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/05 4.1 |
| 步骤 | 正常 accept |
| 预期 | 一个事务内完成五项：Ticket + Mandate + 首个 Assignment + 订阅 + 确认回复 |
| 证据 | ① 五者同时存在<br>② 日志显示单事务（无中途提交） |
| 判定 | 五项原子完成 |

### TC-P3-19 阶段判定：person/review

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/05 2.1 序 4 |
| 步骤 | Worker 报 ready |
| 预期 | 阶段变为 `person/review`，面板显示「Awaiting review」 |
| 证据 | ① 面板标签<br>② DB latest_report.state |
| 判定 | 标签与数据一致 |

### TC-P3-20 阶段判定：blocked 后人发消息立即转 working

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/05 3.4 |
| 步骤 | ① Worker 报 blocked → 阶段 person/blocked<br>② 人发一条消息 |
| 预期 | 阶段**立即**变为 working（不等 Worker 响应） |
| 证据 | ① 人发消息后立即查阶段<br>② 面板标签已变 |
| 判定 | 立即转换 |

### TC-P3-21 阶段判定：attention → person/answer

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/05 3.3 |
| 步骤 | Worker 通过 `report human_action` 提问 |
| 预期 | 阶段 = person/answer，面板「Awaiting answer」 |
| 证据 | ① attention 字段<br>② 面板标签 |
| 判定 | 标签正确 |

### TC-P3-22 canRetry 仅两种情形

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/05 2.2 |
| 步骤 | ① blocked 且无新消息 → 可重试<br>② blocked 但人已发消息 → 不可重试<br>③ 正常 working → 不可重试 |
| 预期 | 三种情形与规则一致 |
| 证据 | 面板「重试」按钮的显示/隐藏 |
| 判定 | 三情形正确 |

### TC-P3-23 dropped 静默结束工单

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/29 2.9 |
| 步骤 | 让 Worker 报告 dropped（如问题无法复现） |
| 预期 | ① 工单结束<br>② **不发消息**给用户<br>③ 订阅保留（人可恢复） |
| 证据 | ① 工单状态 ended<br>② 原会话无新消息<br>③ subscription 仍在 |
| 判定 | 静默结束且可恢复 |

### TC-P3-24 Policy 版本变化通知受影响工单

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/03 5 节 |
| 步骤 | ① 有活工单 A（按规则 R1 接受）<br>② 面板修改 R1 的 instruction |
| 预期 | ① A 收到 policy-change Input<br>② 运行中的 Eval 丢弃重排队<br>③ A 的 Mandate **不立即吊销** |
| 证据 | ① A.inputs 增加 policy-change<br>② policyVersion 变化<br>③ Mandate 仍存在 |
| 判定 | 通知但不吊销 |

### TC-P3-25 Eval 超时三次升 unavailable

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/04 3.5 |
| 步骤 | 构造模型持续不响应（或用极短超时） |
| 预期 | ① 超时重排 2 次<br>② 第 3 次记 unavailable |
| 证据 | Decision.kind = unavailable + 日志重排记录 |
| 判定 | 三次后 unavailable |

## D. 视图与面板

### TC-P3-26 十种问题 kind 各可触发

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/32 2.2 |
| 步骤 | 逐个构造十种问题（setup 未完成 / 无源 / 白名单空 / 源报错 / 暂停 / 运行时错 / Eval 超时 / Eval 不可用 / 外发失败） |
| 预期 | Overview 每种都能正确显示且可跳转修复 |
| 证据 | 十张截图 + 跳转验证 |
| 判定 | 十种全覆盖 |

### TC-P3-27 漏斗统计正确

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/32 2.4 |
| 步骤 | 发 10 条消息（其中 3 条被过滤、2 条建单） |
| 预期 | received=10, filtered=3, triggers=7, accepted=2 |
| 证据 | Overview 漏斗数字与 DB 核对 |
| 判定 | 数字与 DB 一致 |

### TC-P3-28 计数 = 列表长度（诚实状态）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/32 三、5 |
| 步骤 | 点击 Overview 的「需要人 N」 |
| 预期 | 跳转后列表长度 = N |
| 证据 | 数字与列表条数对比 |
| 判定 | 完全一致 |

## 阶段 3 汇总

| 用例 | 覆盖 | 状态 |
|---|---|---|
| TC-P3-01 | explicit 判定 | ☐ |
| TC-P3-02 | 未寻址按表 | ☐ |
| TC-P3-03 | 永不 explicit | ☐ |
| TC-P3-04 | 机器人最多 inferred | ☐ |
| TC-P3-05 | gate 零模型 | ☐ |
| TC-P3-06 | 明确请求 accept | ☐ |
| TC-P3-07 | 纯偏好 ignore | ☐ |
| TC-P3-08 | 视觉无目标 ignore | ☐ |
| TC-P3-09 | 视觉有目标 accept | ☐ |
| TC-P3-10 | 短句同意 accept | ☐ |
| TC-P3-11 | 逐规则全覆盖 | ☐ |
| TC-P3-12 | 未命中 ignore | ☐ |
| **TC-P3-13** | **observe 留痕** | ☐ |
| TC-P3-14 | auto 建单 | ☐ |
| TC-P3-15 | unavailable 区分 | ☐ |
| TC-P3-16 | 防重复建单 | ☐ |
| TC-P3-17 | evidence 必填 | ☐ |
| TC-P3-18 | accept 原子 | ☐ |
| TC-P3-19 | person/review | ☐ |
| TC-P3-20 | blocked 转 working | ☐ |
| TC-P3-21 | attention 阶段 | ☐ |
| TC-P3-22 | canRetry | ☐ |
| TC-P3-23 | dropped 静默 | ☐ |
| TC-P3-24 | Policy 通知 | ☐ |
| TC-P3-25 | 超时 unavailable | ☐ |
| TC-P3-26 | 十种问题 | ☐ |
| TC-P3-27 | 漏斗正确 | ☐ |
| TC-P3-28 | 计数=长度 | ☐ |
