# W1 八轨合并验收与接线缺口（2026-12-03）

> 合并基线：`dev/p14-sync`；W1 合并后门禁：typecheck、rules:check、check:wiring、check:fast 全通过；W1 相关 Jest 66 套件 / 842 用例通过。
> 验收方式：verify-a（08/01/05/06）+ verify-b（04/07/03/02）只读审查；子代理未运行代码检查。

## 1. 已闭环

| 项 | 结论 |
|---|---|
| 共享文件纪律 | `ideChatService` 仅 01、`defaultSettingsCatalogCore` 仅 04、`mcp/types` 仅 03、`agentChatSegments` 仅 02、`discoveredModelMetadataCore` 仅 06 |
| No-Go 守住 | 未升 worker/natives 到 19.4.1，未做 slug、CT-12 默认模型、ShellAccess/ShellDeadline/TouchSession |
| 03 传输 P0 | GET SSE 结束不判死；415/422 回退且 `-32022` 留 modern |
| 03 类型同批 | `audio`/`resource_link` 与 `hostDataPlane.mapContent` 同批 |
| 06 价格/服务档 | 发现价与服务档倍率已进入生产链路 |
| 08 aiu 三层语义 | JSONL→aggregate→dashboard 的 NULL≠0 正确 |
| 01 工具循环 | unresolved + 漂移指纹 + wait 豁免已接 `ideChatService` |
| 05 usage/thinking | Responses/Chat 缓存归属与 thinking duration 数据层已接 |
| **P0 签名拒绝优先级** | 已在 `ideChatService` 溢出恢复前加守卫（`2bbea1370`） |

## 2. P0 未闭环（必须先处理）

| # | 问题 | 位置 | 影响 | 建议 |
|---|---|---|---|---|
| P0-A | OAuth 后端登录/登出与渲染入口已接；**运行时 token 消费未接** | `ff9bbda28`、`6a682fb5d`；blocker：`core/types.ts:151-155` 无 `devin-agent` 协议，`core/modelFactory.ts:198` 只读 apiKey，`resolveAIAssistantRuntimeConfig` 未纳入 OMP Provider | 登录后 list/discover 显示已登录，但模型请求仍无 OAuth token | 后续按 `registry` 登记 OMP Provider → 扩展 `apiProtocol`/独立 token 字段 → `modelFactory` 原生适配 → 运行时注入 store |
| P0-B | **已闭环**：摘要分窗折叠接入 `generateHistorySummary`/`extendHistorySummary`/`compactHistoryForModelSend`；OMP reserve/output 公式与摘要模型窗口已对齐 | `55e8c80ba`、`3221ce6bc` | 长会话摘要走分窗、取消、overflow 半窗、configured=0 | 保留 kill switch `YUAN_SUMMARY_FOLD=0` 回滚旧路径 |

## 3. P1 接线缺口

| 轨道 | 缺口 | 位置 |
|---|---|---|
| 01 | 子代理恢复通知/`continuingSubagents` 未接 chatRpc；`restored-subagents` action 被忽略 | `chatRpc.ts:2494-2513`、`subAgentCore.ts:783` |
| 01 | 失败尾裁剪 `pruneTerminalFailure`/`buildRetryPlan` 未接生产 | `retryRecoveryCore.ts:177/239` |
| 01 | P1 纯核（reader-aware、handoff、摘要重试归属）未接 | `compactionMethodOrderCore.ts:114`、`compactionReplayCore.ts:133`、`summaryRetryOwnershipCore.ts:36` |
| 02 | 渲染尾注写入模型可见文本，仅渲染层剥离；真实 edit `checkoutNotice` 会触发 | `ideToolResultDetails.ts:185`、`ideToolProxies.ts:74` |
| 02 | bash `access/changes` 为 19.4.0 不可达前向实现；i18n 键缺失 | `agentChatSegments.ts:126/169` |
| 02 | `toolRuntimeSettingsCore` 无 reader、设置未注册；`isCompatibleWorkerJobId` 无调用 | `toolRuntimeSettingsCore.ts:129`、`workerAsyncJobRegistry.ts:58` |
| 03 | MRTR 未注入 resolver，`roots/list` 静默空答；媒体 sink 未注入 | `McpToolAdapter.ts:126`、`hostDataPlane.ts:244/257` |
| 03 | mount / OAuth scope / elicitation form / scoped grant 无生产调用 | `mcpMountStoreCore.ts:40`、`mcpOAuthScopeCore.ts:25`、`mcpElicitationFormCore.ts:54` |
| 03 | 市场插件依赖安装未接 `pluginInstall` | `pluginDependencyInstall.ts:57` |
| 04 | `summaryMaxTokens`/`handoffTimeoutSeconds` 注册无消费 | `defaultSettingsCatalogCore.ts:337/345` |
| 04 | reasoning 梯度到 ompProvider 被丢弃，未持久化/消费 | `ompProvider.ts:143-146` |
| 04 | `awaitOmpOAuthCallback` 对伪造回调不继续等待 | `oauthFlow.ts:305-370` |
| 05 | 流态 429/529、模型级限流、`onDiscardedAttempt` 无生产消费者 | `llmErrorTaxonomyCore.ts:101/131/166`、`AiRuntimeCore.ts:713` |
| 07 | `summaryMaxTokens` 双实现口径分叉（reserve=0 → 1 token vs 16384） | `summaryWindowBudgetCore.ts:99`、`compactionSettings.ts:109` |
| 07 | `splitSummaryAbortCore` 无调用；retainedPrompts 无 schema 消费者 | `splitSummaryAbortCore.ts:111`、`retainedPromptsCore.ts` |
| 08 | `sqliteSchemaCore` 未接真实初始化（knex 路径未变） | `sqliteSchemaCore.ts:119` |
| 08 | aiu 上游 ingest 未写 `aiuNano`，账本永远 null | `usageStatsService.ts:202` |
| 08 | live full-sync/审批 observer 未接；relay 退避无灰度开关 | `usageStatsPush.ts:27`、`agentInteractionCore` |

## 4. 结论

W1 的“纯核心 + 测试”已合并；P0-B 已闭环，P0-A 的后端/UI 链路已闭环，但**运行时 token 消费仍受协议/账户体系阻塞**。当前不能把 OAuth 登录宣传为端到端可用。

下一轮优先顺序：

1. P0-A 运行时：登记 OMP Provider、扩展 `apiProtocol`/独立 OAuth token 字段、`modelFactory` 原生适配、运行时注入 store。
2. P1-02 尾注污染模型上下文（真实编辑会触发）。
3. 01 恢复通知、08 aiu ingest、03 MRTR/媒体、04 设置消费。
4. 其余 P1 按 PR 依赖顺序接线；孤儿模块若无接线计划则删除或标注“预留”。

### 4.1 OAuth 本轮已完成

- 浏览器 PKCE + `127.0.0.1` 随机端口回调 + 单次有效 + 伪造 state 继续等待 + 超时/取消。
- safeStorage 强制加密；不可用拒绝落盘；logout 失败仍移除本地凭据。
- 渲染层登录超时 330s、登录后刷新列表、登出 API + 图标按钮（loading/防重复）。
- 未做真实 Devin 联调（无凭据）；随机端口是否被授权端接受待验证。

> 子代理仍禁止运行代码检查；主控统一运行 typecheck / rules / wiring / jest / check:fast。
