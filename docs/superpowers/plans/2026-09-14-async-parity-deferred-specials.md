# Async 对比扫描 deferred 专项登记（1 项待启动 + 6 项已闭环）

> 来源：2026-09-14 对 `d:\code\Async` 源码的逐轮对比扫描。因余项均需渲染层 UI 或存储 schema 跨层配套，不适合在扫描轮内当场搬运，经用户确认终止逐轮扫描、拆分为专项迭代。本文档为唯一持久承接载体，后续启动评估以此为准。
>
> 专项 F（per-provider HTTP 代理）已实现并提交 `6cf76bd9`；专项 G（cloak）经确认维持有意取舍、不移植。二者记录在案供追溯。

## 一、待启动专项（1 项）

| 编号 | 专项 | 背景（Async 对应能力） | 跨层配套点 | 优先级 | 状态 |
| ---- | ---- | ---------------------- | ---------- | ------ | ---- |
| SP-5 | 规则三 scope 补全 | Async 规则系统具备三级作用域分层（对齐本方"设置域规则三 scope 注入"提交的剩余部分） | 规则解析/注入链路 + 设置域配置 UI | P2 | 📋 待启动（2026-09-15 核查确认真实剩余，见下方清单） |

**SP-5 剩余工作清单**（2026-09-15 两库对比核查；UI 与三 scope 注入语义 always/glob/manual 均已就位，缺在主进程注入侧）：

1. 【核心，中】project 级规则（`.yuna/agent.json`）进注入链路：UI 可编辑持久化但 `buildTurnSystemAppend` 每轮只读 settings user 级；Async 经 `mergeAgentWithProjectSlice` 拼入每轮注入（register.ts L1273-1277）；对齐 `loadConfiguredSubagents` 双轨模式新增 `loadConfiguredRules`，替换 ideChatService.ts L1640-1642 与 L4795-4798 两处
2. 【小】`AgentConfiguredRule` 补 origin 字段（normalizeConfiguredRules 透传 user/project）
3. 【小】`workspaceAgent:set` 对 rules 元素归一化（对齐 Async normalizeRule 逐字段校验，当前仅 subagents 归一）
4. 【小】损坏 agent.json 隔离备份 `.corrupt-<ts>.bak`（对齐 Async quarantineCorruptFile）
5. 【小】注入块来源标注与逐条路径头（「从项目导入的规则」+ `**.yuna/rules/x.md**` 文案级）
6. 【中，先盘点】bot/后台链路全局 always 恒注入覆盖确认（对齐 buildAgentGlobalRuleAppend）

### 启动评估约定

- 每项启动前需按流程规范先出 proposal（背景、方案边界、验收标准），禁止直接动码。
- SP-5 涉及注入链路与规则归一，须评估旧数据兼容（`.yuna/agent.json` 既有 rules 原样落盘的脏数据）。
- 优先级为登记时快照，启动顺序由用户在每轮规划时确认。

## 二、已闭环专项（6 项）

| 编号 | 专项 | 处置 | 证据 |
| ---- | ---- | ---- | ---- |
| SP-F | per-provider HTTP 代理 | ✅ 已实现 | 提交 `6cf76bd9`：`ProviderAccount/ProviderConfig.proxyUrl` → `proxyFetch.ts`（per-proxy 专用 session，非 Electron 回退 undici ProxyAgent）→ 五条请求链路接入 → ProvidersSettings「HTTP 代理」输入；15 个单测通过 |
| SP-G | cloak 机制移植 | ✅ 有意取舍 | 经确认不移植，属有意的架构取舍，非遗留缺陷 |
| SP-1 | 交互门跨线程恢复 | ✅ 已实施 | 变更 `openspec/changes/sp1-interaction-gate-restore/`：门挂起快照 `pendingInteractions`（`PendingGateRecord` 自包含 partialTurn/turnMeta）→ 重启对账恢复态 → 两段式续跑（响应后重执行工具落库、不自动发起下一轮）→ 恢复态/降级灰态卡片；CDP 端到端实测通过（门挂起→重启→响应→工具真实执行→落库完整→无续轮 LLM 请求）；单测 gateResumeCore 47 例 + agentInteractionCore 15 例 + 组件 8 例；审查修复轮 `75eba2ef`（5×P1+4×P2）+ `bdbbce06`（N1 兜底）复审 PASS |
| SP-2 | partial 消息失败标记 | ✅ 已实施（重复登记勘误，2026-09-15） | 登记前已由专项 B 提交 `7b76c900`（09-14 17:13，早于登记 21:01）完整落地：双端消息 `status?: 'failed'\|'aborted'` schema（chatRpc IdeChatMessage / threadTypes ChatMessage）+ 主进程 error/中止/超时三路径部分产出落库（onPersistPartial）+ 渲染失败态 error 气泡/一键重试（chat:editResend）/已中止标签 + i18n；本轮补缺 `77aab3a3`：`chatMessagesListEqual` 纳入 status 比较，修复中止/失败标签因列表相等误判不渲染（TDD 9 例 + 全量 550 suites/7044 tests） |
| SP-3 | 列表摘要增强 | ✅ 已实施（重复登记勘误，2026-09-15） | 登记前已由专项 C 提交 `04ab4f82`（09-14 17:38）完整落地：`threadListSummary.ts` 签名指纹 LRU 缓存（对齐 Async threadListSummary 架构）+ `subtitleFallback` 72 字尾条消息预览 + diff 统计/待回复标记 + `threads:listLight/listDetails` 两段式拉取（渲染层 startTransition 先轻后详增量合并）；ThreadItem 富样式行（副标题/文件数/Token 徽标，AppMainWorkspace 消费）与 AgentSidebarThreadItem 紧凑行（三点动画/未读圆点）双形态与 Async 对齐 |
| SP-4 | electron-store 写放大治理 | ✅ 已实施（重复登记勘误，2026-09-15） | 登记前已由专项 D 提交 `3fa9dbd8`（09-14 17:48）完整落地：快照内存权威 + 100ms 防抖落盘（createDebouncedPersist）+ 退出兜底刷盘；SP-1 审查修复轮 F7（`75eba2ef`）再补门快照 refresh 800ms 节流（shouldFlushGateRefresh 纯函数），消除长轮多工具写放大 |

## 三、生命周期

```
登记 → 待启动 → 用户规划触发 → proposal 评估 → 实施 → 验收 → 关闭
```
