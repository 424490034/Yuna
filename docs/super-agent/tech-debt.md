# Super-agent 内核改造 · 技术债登记

> 登记：2026-12-01（阶段 6 收口）。每条含「为何延后」与「影响范围」。
> 对应方案：[solution.md](solution.md) 第 13 章 DoD 核对结果中标记 ⏸ / 🔸 的条目。

## TD-1 Watchdog 停滞工单识别未实现

| 项 | 内容 |
|---|---|
| 状态 | ⏸ 未实现（DoD 第 11 条） |
| 现状 | DTO 与 UI 枚举已预留：`StateDto.watchdog`（state/lastCheckAt/quiet/level）+ `WATCHDOG_LEVELS`（L1-L4）；HTTP 层返回固定常量 `state:'ready'/level:'L1'`（httpRead.ts `readState`），无停滞识别与介入记录逻辑 |
| 为何延后 | 原型仓库亦未实现完整 Watchdog（属自建范围）；停滞判定需要逐工单的心跳基线与超时口径，依赖真实负载下的运行数据才能定阈值，首期缺少数据支撑 |
| 影响范围 | 工单停滞（worker 卡死、长时间无报告）时面板无主动告警，用户需自行发现；健康板 healthBoard 的 worker error 项仍能捕获启动/派发失败，核心链路不受影响 |
| 建议路径 | 先基于 assignments 时间戳做 L1 观察（超 N 分钟无报告记 notices），积累真实停滘认知后再定 L2-L4 介入口径 |

## TD-2 daemon 独立进程与能力开关未拆分

| 项 | 内容 |
|---|---|
| 状态 | ⏸ 未实现（DoD 第 15 条） |
| 现状 | 执行环境内嵌于 nodeServer 进程；设置 `deployment` 分组为动态 KV，无 command/fileSystem/lsp 三类能力开关字段；`src/server/bridgeSecure` 基建已在主仓存在但未接入 |
| 为何延后 | 首期决策为单实例部署（solution.md 14.1），I1-β 实机已验证「IDE 窗口关闭后 nodeServer 驻留、工单推进不受影响」，独立 daemon 解决的进程隔离诉求在单实例形态下收益有限；bridgeSecure RPC 对接是独立工程量 |
| 影响范围 | 无法按域单独关闭执行能力（command/fileSystem/lsp 一体内嵌）；引擎与 IDE 主进程同生共死（主进程退出即停，关窗不停）；安全暴露面收敛依赖单机边界 |
| 建议路径 | B5.3 原规划项：独立 Engine 进程 + bridgeSecure JSON-RPC 通道 + 断线重连；能力开关随 daemon 拆分一并声明 |

## TD-3 模型档位逐角色覆盖未提供

| 项 | 内容 |
|---|---|
| 状态 | 🔸 部分达成（DoD 第 16 条） |
| 现状 | 默认共用已成立：worker 经 `workerProvider` 复用 IDE 会话模型，orchestrator（Main Session）同源，无独立模型配置；「启用后逐角色覆盖」无设置字段与 UI |
| 为何延后 | 用户口径为「默认共用同一模型，可配置」；首期无分档运行的实际需求信号，提前引入两套模型配置会增加设置面与测试矩阵 |
| 影响范围 | orchestrator 与 worker 无法指定不同模型档位；`agent.auxiliaryModelPolicy` 归一语义已在主仓存在，接入时无需重造 |
| 建议路径 | 设置 `deployment`（或 `eval`）分组增加 `modelTier` 字段（main/worker 两键），读侧沿用 auxiliaryModelPolicy 归一 |

## TD-4 IDE→Harness 互跳入口未实装

| 项 | 内容 |
|---|---|
| 状态 | 🔸 部分达成（DoD 第 21/22 条，Harness→IDE 方向已通） |
| 现状 | 反向通道已就绪：`tickets/by-session/:sessionId` 契约 + `domainStore.ticketIdBySession` + Harness 侧 openWindow 单例复用；缺的是 IDE 侧入口——共享组件 `AgentChatPanel`（约 3600 行）需增加「查看所属工单」入口，并维护 agent session ↔ worker session 映射 |
| 为何延后 | 涉及修改多处复用的共享组件（需用户确认后才能动），且 session↔ticket 映射的建立时机（工单派发时写入）跨越渲染层与主进程两层；决策点已按用户规则挂起 |
| 影响范围 | IDE 用户无法从会话面板一键跳到所属工单详情；Harness→IDE 单向跳转不受影响；`tickets/by-session` 接口已上线处于待命状态 |
| 建议路径 | AgentChatPanel 会话头增加条件入口（仅当 `ticketIdBySession` 命中时显示，对齐 solution.md 14 第 4 条决策），点击经既有 `IdeWindowOpenParams` 通道带 sessionId 打开 Harness |

## TD-5 真实 IM 渠道端到端用例未跑

| 项 | 内容 |
|---|---|
| 状态 | ⏸ 环境受限（TC-S-17/18/19） |
| 现状 | 表结构（trigger 幂等唯一约束）、messageId 派生、三重来源检查、`ChannelTurnRunner` 装配点均已单测与静态核验 |
| 为何延后 | 需要真实 IM 渠道（Telegram/飞书等）凭据与回调环境，测试环境不可得；channelTriggerBridge 的批处理窗口语义在无真实渠道时无法端到端观察 |
| 影响范围 | 「IM 提需求 → 建单 → 执行 → 回写」全链路（S2/S3 场景）未实机闭环；组件级证据（单测 + 装配核验 + 渠道启用/禁用实机）已覆盖 |
| 建议路径 | 在有测试渠道凭据的环境跑 TC-S-17（幂等）/S-18（fan-out 多工单）/S-19（observe 留痕），证据补录至 test 目录 |

## TD-6 多主机扩展（nodeId 实装）

| 项 | 内容 |
|---|---|
| 状态 | ⏸ 按决策延后（solution.md 14.1） |
| 现状 | 数据模型钩子已留：`deriveThreadKey(src, nodeId?)` 前缀形态 `<nodeId>/<key>`，首期恒为单值 |
| 为何延后 | 14.1 明确首期严格单实例，多主机属后续扩展 |
| 影响范围 | 无；分区钩子不实现是既定范围 |
| 建议路径 | 多主机立项时实装 nodeId 分区与状态分片 |

## TD-7 链式召回完整版

| 项 | 内容 |
|---|---|
| 状态 | ⏸ 按计划延后（先做基础版） |
| 现状 | Thread 订阅直通已实现（订阅 fan-out 投递上下文）；「链式召回」（跨 Thread 上下文串联的完整版）未做 |
| 为何延后 | 基础版（同 Thread 输入直通）已覆盖主流程；完整版涉及召回排序与相关性过滤，需真实多工单场景数据调优 |
| 影响范围 | 跨 Thread 的关联上下文不自动召回，相关 Trigger 仍靠 correlation 补充上下文的单一机制 |
| 建议路径 | 积累多工单运行数据后再评估召回策略 |

## TD-8 投机执行未做

| 项 | 内容 |
|---|---|
| 状态 | ⏸ 按计划延后（原型亦未实现） |
| 现状 | Eval 判定串行，无「推断类 Trigger 先跑 assessment、失败即弃」的投机路径 |
| 为何延后 | 原型未实现，属自建范围；投机执行与 Mandate 强度、acceptMode 语义耦合，需要独立设计评审 |
| 影响范围 | 推断类事件必须走完整 gate→assessment 流程，无延迟优化空间；正确性不受影响 |
| 建议路径 | 观察 observe 模式下的误判率数据后再立项 |

## TD-9 后端核心引擎文件超出 250 行

| 项 | 内容 |
|---|---|
| 状态 | 🔸 已知妥协（合并前检查第 4 条） |
| 现状 | superagent 后端 15 个核心文件超 250 行（engine 430 / runtime 402 / domainStore 605 / views 533 / mainTools 570 等）；harness 前端全部达标 |
| 为何延后 | 「≤250 行」规则的原文语境是页面生成代码组件化；主进程引擎文件按核心域内聚组织（engine/eval/ticket/executor 单域单文件），强行拆分会切断同域状态与类型的就近性；本迭代初期结构已随各阶段评审确认 |
| 影响范围 | 仅可读性/维护性层面；功能与门禁（typecheck/lint/rules:check）不受影响 |
| 建议路径 | 后续维护中按域再分解（如 views 拆 per-page、mainTools 拆 per-tool），不作为本期阻塞项 |
