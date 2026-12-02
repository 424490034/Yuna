# 测试执行记录与结果汇总

> 本文件是**执行时的填写模板**。每轮测试复制一份到 `reports/<日期>-<阶段>.md`。
> 原始证据放 `node_modules/.cache/sa-test/`。

## 一、执行轮次信息

| 项 | 内容 |
|---|---|
| 轮次编号 | RUN-YYYYMMDD-NN |
| 日期 | |
| 执行人 | |
| 代码提交 | `<git rev-parse --short HEAD>` |
| 测试阶段 | P1 / P2 / P3 / P4 / X / E2E / S |
| stateDir | `node_modules/.cache/sa-test-<id>` |
| 模型 | provider / model name |
| 实例启动方式 | `pnpm run start:debug:ide` |
| 端口 | CDP 9223 / Inspector 9230 / nodeServer 13114 |

## 二、执行前检查（必须全绿）

- [ ] 调试实例已启动且 ready-ide.json 存在
- [ ] 使用真实 provider key（grep 确认无 `sk-cdp-` 假 key）
- [ ] stateDir 已隔离
- [ ] 测试仓库可写
- [ ] 测试 IM 群机器人已加入
- [ ] 白名单已配置（1 内 + 1 外）
- [ ] 证据目录已创建
- [ ] 日志路径已确认（无前导零日期）

## 三、用例执行表

| 用例编号 | 用例名 | 结果 | 耗时 | 证据路径 | 备注 |
|---|---|---|---|---|---|
| TC-P3-01 | explicit 判定 | PASS | 45s | `sa-test/TC-P3-01-*.png` | |
| TC-P3-06 | 明确请求 accept | PASS | 3m20s | | 真实模型 |
| TC-P3-13 | observe 留痕 | PASS | 1m10s | | |
| | | | | | |

**结果取值**：`PASS` / `FAIL` / `BLOCKED` / `SKIP`（SKIP 必须写理由）

## 四、失败详情

### 失败项 1：TC-Px-xx

| 项 | 内容 |
|---|---|
| 实际表现 | |
| 预期表现 | |
| 证据 | |
| 初步定位 | |
| 是否为 P0 | 是 / 否 |
| 处理 | 修复 / 登记缺陷 / 重新测试 |

## 五、关键证据索引

| 证据 | 路径 |
|---|---|
| 完整链路日志 | `sa-test/TC-E2E-02-ai.log` |
| 面板六页截图 | `sa-test/TC-E2E-02-*.png` |
| DB 快照 | `sa-test/TC-E2E-02-db.json` |
| IM 消息截图 | `sa-test/TC-E2E-02-im.png` |
| PR 真实 URL | `https://...` |

## 六、覆盖率核对

对照 design 47 篇，确认每个功能点至少被一个用例覆盖：

| design 文档 | 覆盖用例 | 状态 |
|---|---|---|
| 01-domain-model | TC-P1-05, TC-P3-18 | ☐ |
| 02-intake | TC-P1-02~04, 07 | ☐ |
| 03-policy-gate | TC-P3-01~05 | ☐ |
| 04-assessment | TC-P3-06~17, 25 | ☐ |
| 05-ticket-lifecycle | TC-P3-18~24 | ☐ |
| 06-subscription | TC-P2-01~13 | ☐ |
| 07-engine | TC-P3-18 | ☐ |
| 08-effects | TC-P4-01~06 | ☐ |
| 09-outbox | TC-P4-07~11 | ☐ |
| 10-executor | TC-P4-12~16, 21~23 | ☐ |
| 11-background | TC-P4-17~20 | ☐ |
| 12-recovery | TC-P4-24~28 | ☐ |
| 13-sessions-prompts | TC-E2E-02 (⑩⑪) | ☐ |
| 14-watchdog | 见备注 | ☐ |
| 15-store | TC-P2-16 | ☐ |
| 16-deployment | TC-S-11~13 | ☐ |
| 17-panel-architecture | TC-X-08~10 | ☐ |
| 18-panel-visual | TC-X-04~07 | ☐ |
| 19-panel-entry | TC-X-01~03, 21~25 | ☐ |
| 20-yuna-backend-mapping | TC-E2E-02（全链路） | ☐ |
| 21-yuna-frontend-mapping | TC-X-08~25 | ☐ |
| 22-chain-recall | TC-P3-06, 10 | ☐ |
| 23-role-models | TC-P3-06 (模型档) | ☐ |
| 24-passes | TC-P2-14, 15 | ☐ |
| 25-source-contract | TC-P1-03, 06 | ☐ |
| 26-flow-end-to-end | TC-E2E-02 | ☐ |
| 27-flow-ui-to-backend | TC-X-14~20 | ☐ |
| 28-flow-task-understanding | TC-P3-06~17 | ☐ |
| 29-flow-execution | TC-E2E-02, TC-P4-21 | ☐ |
| 30-flow-approval-human | TC-E2E-04 | ☐ |
| 31-storage-compute-separation | TC-S-14~17 | ☐ |
| 32-panel-view-layer | TC-P3-26~28 | ☐ |
| 33-panel-pages | TC-X-11~13 | ☐ |
| 34-health-board | TC-P4-29, 30 | ☐ |
| 35-settings-versioning | TC-P3-24 | ☐ |
| 36-errors-reasons | TC-X-19 | ☐ |
| 37-tool-contracts | TC-P3-01~05, TC-P4-06 | ☐ |
| 38-migration | TC-S-09, 10 | ☐ |
| 39-cache-versions | TC-S-22 | ☐ |
| 40-notices-relays | TC-E2E-02 (⑨⑭) | ☐ |
| 41-setup-environment | TC-E2E-01 | ☐ |
| 42-retry-health | 见备注 | ☐ |
| 43-deterministic-ids | TC-P1-01, 07 | ☐ |
| 44-agent-delivery | TC-S-18~20 | ☐ |
| 45-poll-cursor | TC-P1-10~12 | ☐ |
| 46-cli-transport | TC-P4-03 (脱敏) | ☐ |

**备注项**：

- 14-watchdog：若本期不纳入，标记 `N/A` 并说明
- 42-retry-health：需真实触发模型预算耗尽，可标记 `延后` 或构造超长上下文触发

## 七、结论

| 项 | 结果 |
|---|---|
| 用例总数 | |
| PASS | |
| FAIL | |
| BLOCKED | |
| SKIP | |
| **阶段判定** | 通过 / 不通过 |

**判定标准**：

- 阶段 PASS：该阶段全部用例 PASS 且无 P0
- 整体 PASS：四层 + 六场景 + 恢复全通过

## 八、后续动作

| 动作 | 负责 | 状态 |
|---|---|---|
| 修复 FAIL 项 | | |
| 重测 | | |
| 更新 design（若发现设计缺陷） | | |
| 登记技术债 | | |
