# 阶段 1 测试：Trigger / Intake / Thread 键

> 覆盖 [design/02](../design/02-intake.md)、[design/43](../design/43-deterministic-ids.md)、[design/45](../design/45-poll-cursor.md)
> 全部用例**真实调用模型**或走真实入口，不使用 mock。

## TC-P1-01 确定性 ID 跨重启一致

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/43 —— `key()` 派生幂等 |
| 前置 | stateDir 已隔离 |
| 步骤 | ① 发一条固定文本的 IM 消息 → 记录 Trigger id<br>② 重启实例<br>③ 用同一条消息重放（模拟 Source 重放） |
| 预期 | 两次得到的 Trigger id 完全相同；第二次返回 `duplicate` |
| 证据 | ① DB `trigger_row` 该行 id<br>② 日志中 `duplicate` 返回<br>③ 该 Trigger 只对应一张工单 |
| 判定 | id 相同 + 返回 duplicate + 未重复建单 |

**执行脚本**：

```powershell
# 记录第一次 id
node scripts/sa-test-harness.mjs --scenario trigger-idempotent --stage=record
# 重启后重放
node scripts/sa-test-harness.mjs --scenario trigger-idempotent --stage=replay
```

## TC-P1-02 幂等：同一 Trigger 不重复建单

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/02 2.1 |
| 步骤 | ① 发一条明确请求（白名单 @Agent）<br>② 确认建单<br>③ 手动重放同一条 Trigger |
| 预期 | 工单总数不变（仍为 1） |
| 证据 | ① `ticket` 表 count<br>② 日志 `duplicate` |
| 判定 | 工单数未增加 |

## TC-P1-03 被过滤的 Trigger 仍落库

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/02 2.2 |
| 前置 | 配置一个源，只监听群 A |
| 步骤 | 在群 B 发一条消息（未在监听范围） |
| 预期 | ① 该 Trigger 落库<br>② `disposition.filtered.code` 有值<br>③ 不产生工单、不扇出 |
| 证据 | ① `trigger_row` 该行<br>② Source 页「被过滤」列表含该条<br>③ 工单数不变 |
| 判定 | 落库 + 有过滤码 + 无扇出 |

## TC-P1-04 过滤在扇出之前

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/02 2.2 |
| 步骤 | ① 让某工单订阅群 B 的 Thread<br>② 在群 B 发消息（未监听） |
| 预期 | 该工单**未收到** Input（过滤先于扇出） |
| 证据 | ① 工单 `inputs` 未增加<br>② disposition 无 fanout |
| 判定 | inputs 不变 |

## TC-P1-05 Thread 键确定性推导

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/02 6.2 |
| 步骤 | ① 同一 PR 下先后发 3 条评论<br>② 查这 3 条 Trigger 的 threadKey |
| 预期 | 三条完全相同（均为 `github:pr:<repo>:<number>`） |
| 证据 | ① 三条 Trigger 的 threads 字段<br>② Trigger 页聚为同一 Thread |
| 判定 | threadKey 完全一致 |

## TC-P1-06 六种来源的 Thread 键格式

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/02 6.2 表格 |
| 步骤 | 分别从 6 种来源各发一条：GitHub PR / GitHub Issue / IM 话题 / IDE 会话 / cron / CI |
| 预期 | 每个 threadKey 符合约定格式 |
| 证据 | 6 条 Trigger 的 threadKey |
| 判定 | 格式逐一匹配下表 |

| 来源 | 期望格式 |
|---|---|
| GitHub PR | `github:pr:...` |
| GitHub Issue | `github:issue:...` |
| IM 话题 | `channel:...` |
| IDE | `ide:thread:...` |
| cron | `cron:...` |
| CI | `ci:...` |

## TC-P1-07 幂等跨进程（重启后仍生效）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/43 跨重启 |
| 步骤 | ① 发消息建单<br>② 重启实例<br>③ 让 Source 重放同一条 |
| 预期 | 不重复建单 |
| 证据 | ① 重启前后 ticket count<br>② 日志 duplicate |
| 判定 | 工单数一致 |

## TC-P1-08 时间归一化

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/02 2.1 step 1 |
| 步骤 | 发一条消息（远端时间戳可能是整秒精度） |
| 预期 | 落库后 `at` 为规范 ISO 格式 |
| 证据 | DB 中 `at` 字段格式 |
| 判定 | 形如 `2026-11-28T10:00:00.000Z` |

## TC-P1-09 空 Thread 拒绝

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/02 2.1（`A trigger must belong to at least one thread`） |
| 步骤 | 构造一个无 threads 的 Trigger 调 receive |
| 预期 | 抛错，不落库 |
| 证据 | 错误日志 |
| 判定 | 抛错且 DB 无该行 |

## TC-P1-10 游标回退 5 秒防漏

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/45 2.2 |
| 步骤 | ① 记录上次轮询开始时间 T<br>② 构造一条写入时间 T-2s 但到达晚的消息<br>③ 下次轮询 |
| 预期 | 该消息被读到（因游标回退到 T-5s） |
| 证据 | ① 该 Trigger 落库<br>② 轮询日志的游标值 |
| 判定 | 迟到消息未漏 |

## TC-P1-11 轮询地平线 14 天

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/45 2.1 |
| 步骤 | ① 构造一个 15 天前活动、无活工单的 Thread<br>② 观察是否仍被轮询 |
| 预期 | 超出地平线的不再轮询（仅靠普通 intake） |
| 证据 | 轮询日志中该 Thread 是否出现 |
| 判定 | 15 天前的不在轮询列表 |

## TC-P1-12 单 Thread 轮询失败隔离

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/45 2.3 |
| 步骤 | ① 制造某 Thread 读取失败（如临时改错 repo）<br>② 其它 Thread 正常 |
| 预期 | ① 失败 Thread 记 `pollError`<br>② 其它 Thread 继续正常轮询 |
| 证据 | ① 该 Thread 的 pollError<br>② 其它 Thread 的 lastAt 更新 |
| 判定 | 失败隔离且其它不受影响 |

## 阶段 1 汇总

| 用例 | 覆盖 | 状态 |
|---|---|---|
| TC-P1-01 | 确定性 ID 跨重启 | ☐ |
| TC-P1-02 | 幂等不重复建单 | ☐ |
| TC-P1-03 | 过滤仍落库 | ☐ |
| TC-P1-04 | 过滤先于扇出 | ☐ |
| TC-P1-05 | Thread 键确定性 | ☐ |
| TC-P1-06 | 六来源格式 | ☐ |
| TC-P1-07 | 跨进程幂等 | ☐ |
| TC-P1-08 | 时间归一化 | ☐ |
| TC-P1-09 | 空 Thread 拒绝 | ☐ |
| TC-P1-10 | 游标回退防漏 | ☐ |
| TC-P1-11 | 轮询地平线 | ☐ |
| TC-P1-12 | 失败隔离 | ☐ |
