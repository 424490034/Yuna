# Super-agent 实机测试方案总纲

> **目标**：用**真实模型**跑通全部功能，每个功能都有可执行的验证步骤与证据留存。
> 不使用 mock、不使用假数据、不跳过任何功能点。
>
> 设计依据：[design/00-overview.md](../design/00-overview.md)（47 篇）；开发流程 [dev/00-dev-flow.md](../dev/00-dev-flow.md)（66 个 WP）。
> 验证基建：[docs/agent-debug/](../../agent-debug/)、`scripts/cdp-*.mjs`、`scripts/verify-*.mjs`、`tests/rest/endpoints.json`

## 1. 实机测试的四条铁律

| 铁律 | 含义 | 反例（禁止） |
|---|---|---|
| **R1 真实模型** | 必须真实调用 LLM，产生真实 token 消耗与真实判定 | 用 mock 模型返回预设 JSON |
| **R2 真实链路** | 从真实入口（IM/面板/cron）进入，走完整链路 | 直接调内部函数绕过 gate |
| **R3 可复现** | 每步有明确命令、预期、证据路径 | 「手动点一下看看」无记录 |
| **R4 证据留存** | 每项测试产出日志/截图/DB 快照 | 只在对话里说「通过了」 |

**为什么必须真实模型**：本系统的核心是「模型判定」（assessment）与「模型执行」（executor）。mock 模型无法验证：

- 三个独立事实的判定是否正确
- 逐规则判定是否覆盖全
- 方向判定（target_basis）是否合理
- Worker 是否真的独立复核范围

## 2. 验证基建（已有，直接复用）

| 基建 | 用途 | 位置 |
|---|---|---|
| **CDP 驱动** | 操作 IDE 窗口、截图、DOM 断言 | `scripts/cdp-driver.mjs`、`cdp-eval.mjs`、`cdp-click.mjs`、`cdp-key.mjs` |
| **调试启动** | CDP 9223 / Inspector 9230 / nodeServer 13114 | `pnpm run start:debug:ide` |
| **RPC 直发** | 绕过 UI 直接驱动轮次 | `POST /ai/chat:send`、`/ai/stream/open` |
| **消息回读** | 验证轮次结果 | `threads:messages` |
| **AI 日志** | 模型调用、工具调用、注入内容 | `C:\ProgramData\YuanPlatform-Dev\logFolder\<yyyy-mm-dd>\ai.log` |
| **既有 probe 脚本** | 可参考的验证范式 | `scripts/context-gov-warn-probe.mjs` 等 30+ |

**关键约束（来自 project_memory）**：

| 约束 | 说明 |
|---|---|
| 无前导零日期目录 | `logFolder\2026-11-28\` 而非 `2026-11-28` 之外的格式 |
| CDP 验证渲染层 IPC 要用**效果级验证** | HMR 后组件闭包持有旧 shell 实例，wrap 计数无效 |
| 程序化触发 React onClick 用 fiber | `element.click()` 对部分按钮不触发 |
| Agent Session CDP 正确姿势 | 只调 `POST /ai/stream/open`（body 含 `topicId` + `userMessage` + `agentSessionParams`） |

## 3. 测试分层

```
L1 单点验证（每 WP 完成后）
   └─ 针对性验证单个机制，用真实模型最小场景

L2 链路验证（每阶段完成后）
   └─ 从真实入口走完整链路

L3 全链路验证（M4 后）
   └─ 六场景端到端走查

L4 压力与恢复（收口前）
   └─ 并发、重启、断连
```

## 4. 测试环境准备

### 4.1 隔离的测试 stateDir

```powershell
# 每个测试轮次用独立 stateDir，避免相互污染
$env:YUNA_SUPERAGENT_STATE = "d:\code\me\yuan-platform\node_modules\.cache\sa-test-$(Get-Date -Format 'MMddHHmm')"
```

**为什么隔离**：测试会创建工单、改设置、触发重试。共用 stateDir 会互相污染，且难以复现。

### 4.2 真实模型配置

| 项 | 要求 |
|---|---|
| provider | 真实可用账户（非假 key） |
| 模型 | 建议用主力模型（如 deepseek 系列） |
| 上下文窗口 | 需真实值（不能用 1M 虚标，见 project_memory） |

**假 key 污染警告**（project_memory）：`sk-cdp-...test` 假 key 会同时落到 store 与 `auth-profiles.json`，遮蔽真实 key。**测试前必须确认用的是真实 key**。

### 4.3 启动命令

```powershell
cd d:\code\me\yuan-platform
pnpm run start:debug:ide
# 等待 node_modules/.cache/yuna-debug-userdata-ide/ready-ide.json 出现
# CDP: 9223 / Inspector: 9230 / nodeServer: 13114
```

### 4.4 基准数据准备

| 准备项 | 内容 |
|---|---|
| 测试仓库 | 一个可写的 GitHub 仓库（或用本地 git 仓库模拟） |
| 测试 IM 群 | 一个真实群（Feishu/QQ），机器人已加入 |
| 白名单用户 | 至少 2 个（1 个在白名单，1 个不在） |
| 机器人账号 | 1 个（用于验证「机器人最多 inferred」） |

## 5. 测试用例编号体系

```
TC-<阶段>-<序号>   例：TC-P3-07

阶段代码：
  P0 契约      P1 Trigger    P2 订阅     P3 Eval/工单
  P4 可靠性    P5 解耦       P6 收口
  X  跨阶段（如前端视觉）
```

## 6. 每个测试用例的固定结构

```markdown
### TC-P3-05 推断类候选在 observe 模式只留痕

| 项 | 内容 |
|---|---|
| 覆盖功能 | assessment 的 observe 降级（design/04 2.2 门 5） |
| 前置 | gate 通过但强度为 inferred；accept 模式为 observe |
| 步骤 | ① 在白名单外的群成员发「这个按钮颜色不太对」<br>② 等 30 秒<br>③ 查 Eval 页 |
| 预期 | Eval 页出现 Decision：kind=ignore, reason=observed, audit.would_accept=true |
| 证据 | ① Eval 页截图<br>② ai.log 中该轮 assessment 记录<br>③ Decision 表该行 JSON |
| 判定 | 三者一致 → PASS |
```

## 7. 证据留存规范

| 证据类型 | 路径 | 命名 |
|---|---|---|
| 截图 | `node_modules/.cache/sa-test/` | `TC-P3-05-eval-page.png` |
| 日志切片 | 同上 | `TC-P3-05-ai.log` |
| DB 快照 | 同上 | `TC-P3-05-ticket.json` |
| 报告 | `docs/super-agent/test/reports/` | `2026-11-28-P3.md` |

**证据三要素**：任何 PASS 判定必须有三类证据中的至少两类，且相互印证。

## 8. 文档索引

| 文档 | 覆盖 |
|---|---|
| [01-test-infra.md](01-test-infra.md) | 测试基建：脚本、RPC、日志、CDP 用法 |
| [02-test-trigger.md](02-test-trigger.md) | 阶段 1：Trigger/Intake/Thread 键（TC-P1-01~12） |
| [03-test-subscription.md](03-test-subscription.md) | 阶段 2：订阅表/fan-out/handback/Passes（TC-P2-01~16） |
| [04-test-eval-ticket.md](04-test-eval-ticket.md) | 阶段 3：gate/assessment/工单（TC-P3-01~28） |
| [05-test-reliability.md](05-test-reliability.md) | 阶段 4：Effects/Outbox/Executor/恢复/模型档位（TC-P4-01~34） |
| [06-test-frontend.md](06-test-frontend.md) | 前端：六页/主题/入口/互跳（TC-X-01~29） |
| [07-test-e2e-scenarios.md](07-test-e2e-scenarios.md) | 十场景端到端（TC-E2E-01~10） |
| [08-test-stress-recovery.md](08-test-stress-recovery.md) | 并发/重启/断连/幂等（TC-S-01~22） |
| [09-test-execution-log.md](09-test-execution-log.md) | 执行记录模板与覆盖率核对表 |
| [10-test-watchdog.md](10-test-watchdog.md) | Watchdog 专项（TC-W-01~09，可选） |
| **[11-live-stress-test.md](11-live-stress-test.md)** | **可立即执行的压力测试（PS-01~14）+ 能力边界登记** |
| **[12-live-realistic-scenarios.md](12-live-realistic-scenarios.md)** | **复杂真实使用模拟（LR-01~08，含多实例/多工作区矩阵）** |

### 8.2 两套文档的分工

| 文档组 | 定位 | 何时用 |
|---|---|---|
| 02~10（TC-*） | **完整验收清单**，部分项依赖尚未实现的能力（IM/cron/GitHub/worktree/多 stateDir） | 功能验收、DoD 核对 |
| **11~12（PS-*/LR-\*）** | **只收今天就能跑、跑完有确定断言**的用例，并显式登记不可测项 | 实机压测、交付前回归 |

> **重要**：11 篇 §1「能力边界」是执行任何实机测试前必读的一节。
> 它列出的限制会直接影响 02~10 中部分用例的可执行性。

### 8.3 已知文档偏差更正

| 位置 | 原文 | 实际 |
|---|---|---|
| 本文件 §4.1 | 用 `YUNA_SUPERAGENT_STATE` 隔离 stateDir | **代码零引用，不生效**。正确做法：`YUNA_DEBUG_USER_DATA` |
| [01-test-infra.md](01-test-infra.md) §5.1 | DB 文件 `superagent.sqlite` | 实际为 **`orchestrator.sqlite`** |
| [01-test-infra.md](01-test-infra.md) §7.1 | 建议脚本 `sa-test-harness.mjs` 等 | `scripts/` 下**并不存在**，需按 11 篇 §3.3 自建采集器 |
| [01-test-infra.md](01-test-infra.md) §1.2 | 就绪文件恒为 `ready.json` | `YUNA_DEBUG_STARTUP='ide'` 时实际写 **`ready-ide.json`**（`debugReady.ts:27`） |
| 07 篇 / 04 篇多处 | 用户正文完整送达 worker | 只有 `preview = text.slice(0,500)` 进入可读范围（`httpWrite.ts:271`），工单输入不存正文 |
| 11/12 篇旧版 | `workspace:openPath` 传 `yunaWinId='ide'` | 非空 winId 走窗口级分支，**不写全局快照**；worker 因此拿不到工作根。必须传空串 |

> 上述偏差全部经代码核实，详见 [11 篇](11-live-stress-test.md) §1.1 与 §1.5。


## 8.1 用例总数

| 组 | 用例数 |
|---|---|
| P1 Trigger | 12 |
| P2 订阅 | 16 |
| P3 Eval/工单 | 28 |
| P4 可靠性 | 34 |
| X 前端 | 29 |
| E2E 场景 | 10 |
| S 压力恢复 | 22 |
| W Watchdog（可选） | 9 |
| **合计** | **160** |

## 9. 通过标准（全局）

| 级别 | 标准 |
|---|---|
| **单用例 PASS** | 预期全部满足 + 至少两类证据一致 |
| **阶段 PASS** | 该阶段全部用例 PASS + 无 P0 缺陷 |
| **整体 PASS** | 四层全通过 + 六场景全通过 + 恢复测试通过 |

## 10. 与其他文档的关系

```
solution.md     决策总纲
design/         47 篇设计（每个功能点的「应该是什么」）
dev/            66 个 WP（怎么写）
test/           本目录（怎么验证「写对了」）
```

**测试用例与设计的映射**：每个 TC 必须标注「覆盖功能 → design/NN 具体小节」，确保无功能遗漏。
