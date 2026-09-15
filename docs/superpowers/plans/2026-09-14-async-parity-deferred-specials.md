# Async 对比扫描 deferred 专项登记（0 项待启动 + 7 项已闭环）

> 来源：2026-09-14 对 `d:\code\Async` 源码的逐轮对比扫描。因余项均需渲染层 UI 或存储 schema 跨层配套，不适合在扫描轮内当场搬运，经用户确认终止逐轮扫描、拆分为专项迭代。本文档为唯一持久承接载体，后续启动评估以此为准。
>
> 专项 F（per-provider HTTP 代理）已实现并提交 `6cf76bd9`；专项 G（cloak）经确认维持有意取舍、不移植。二者记录在案供追溯。

## 一、待启动专项（0 项）

全部专项已闭环（见下表）。

## 二、已闭环专项（7 项）

| 编号 | 专项 | 处置 | 证据 |
| ---- | ---- | ---- | ---- |
| SP-F | per-provider HTTP 代理 | ✅ 已实现 | 提交 `6cf76bd9`：`ProviderAccount/ProviderConfig.proxyUrl` → `proxyFetch.ts`（per-proxy 专用 session，非 Electron 回退 undici ProxyAgent）→ 五条请求链路接入 → ProvidersSettings「HTTP 代理」输入；15 个单测通过 |
| SP-G | cloak 机制移植 | ✅ 有意取舍 | 经确认不移植，属有意的架构取舍，非遗留缺陷 |
| SP-1 | 交互门跨线程恢复 | ✅ 已实施 | 变更 `openspec/changes/sp1-interaction-gate-restore/`：门挂起快照 `pendingInteractions`（`PendingGateRecord` 自包含 partialTurn/turnMeta）→ 重启对账恢复态 → 两段式续跑（响应后重执行工具落库、不自动发起下一轮）→ 恢复态/降级灰态卡片；CDP 端到端实测通过（门挂起→重启→响应→工具真实执行→落库完整→无续轮 LLM 请求）；单测 gateResumeCore 47 例 + agentInteractionCore 15 例 + 组件 8 例；审查修复轮 `75eba2ef`（5×P1+4×P2）+ `bdbbce06`（N1 兜底）复审 PASS |
| SP-2 | partial 消息失败标记 | ✅ 已实施（重复登记勘误，2026-09-15） | 登记前已由专项 B 提交 `7b76c900`（09-14 17:13，早于登记 21:01）完整落地：双端消息 `status?: 'failed'\|'aborted'` schema（chatRpc IdeChatMessage / threadTypes ChatMessage）+ 主进程 error/中止/超时三路径部分产出落库（onPersistPartial）+ 渲染失败态 error 气泡/一键重试（chat:editResend）/已中止标签 + i18n；本轮补缺 `77aab3a3`：`chatMessagesListEqual` 纳入 status 比较，修复中止/失败标签因列表相等误判不渲染（TDD 9 例 + 全量 550 suites/7044 tests） |
| SP-3 | 列表摘要增强 | ✅ 已实施（重复登记勘误，2026-09-15） | 登记前已由专项 C 提交 `04ab4f82`（09-14 17:38）完整落地：`threadListSummary.ts` 签名指纹 LRU 缓存（对齐 Async threadListSummary 架构）+ `subtitleFallback` 72 字尾条消息预览 + diff 统计/待回复标记 + `threads:listLight/listDetails` 两段式拉取（渲染层 startTransition 先轻后详增量合并）；ThreadItem 富样式行（副标题/文件数/Token 徽标，AppMainWorkspace 消费）与 AgentSidebarThreadItem 紧凑行（三点动画/未读圆点）双形态与 Async 对齐 |
| SP-4 | electron-store 写放大治理 | ✅ 已实施（重复登记勘误，2026-09-15） | 登记前已由专项 D 提交 `3fa9dbd8`（09-14 17:48）完整落地：快照内存权威 + 100ms 防抖落盘（createDebouncedPersist）+ 退出兜底刷盘；SP-1 审查修复轮 F7（`75eba2ef`）再补门快照 refresh 800ms 节流（shouldFlushGateRefresh 纯函数），消除长轮多工具写放大 |
| SP-5 | 规则三 scope 补全 | ✅ 已实施（真实剩余项，2026-09-15 完成） | 变更 `openspec/changes/archive/2026-09-15-sp5-rules-project-inject/`：`loadConfiguredRules` 双轨合并（settings user 级 + `.yuna/agent.json` project 级，user 前 project 后对齐 Async mergeAgentWithProjectSlice）替换主轮与子代理基座两处消费点；`workspaceAgentJsonCore` 纯核心解析（损坏 agent.json 静默隔离 `.corrupt-<ts>.bak`）；`workspaceAgent:get/set` 接线（rules 归一化）；`AgentConfiguredRule.origin` + 三类规则块「（项目级）」来源标注 + 磁盘规则块头来源清单；TDD 11 新用例，全量 jest **551 suites/7055 passed**；审查门禁 PASS（run-20260915-140000）；bot 渠道链路盘点结论：独立 runtime，缺口另立变更 |

## 三、生命周期

```
登记 → 待启动 → 用户规划触发 → proposal 评估 → 实施 → 验收 → 关闭
```
