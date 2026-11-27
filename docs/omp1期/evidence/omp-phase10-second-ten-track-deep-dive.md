# 第十期第二轮十路深挖：RPC wire 全量比对、LSP/daemon 逐项回归、OAuth 实现级规格、性能落点定位、P9-13/MCP/breaking/reader/provider 接入面

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：10 路只读并行深挖（分两批接力），全程只读，未写任何源码。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md) 第二轮修订；本文件是 [omp-phase10-ten-track-exploration.md](./omp-phase10-ten-track-exploration.md) 的执行级细化。

---

## 0. 十路任务与主结论

| 深挖线 | 主结论 | 修订/新增 |
|---|---|---|
| RPC wire 全量比对 | 无增删方法，wire 形状兼容；**CRITICAL：上游已删除 `ensureThemeSync`，本仓 `lspCapability.ts:86-103` 必改** | **新增 P10-15（升级 CRITICAL）** |
| LSP 逐项回归 | 15 提交逐项落地；inotify 自适应实际在 19.1.1（基线前），P9-10 应修订为跟随上游四件套 | **P9-10 修订** |
| daemon 逐项回归 | 实际 12 提交；本仓 Windows cwd 占用痛点直接命中（a13a28bd83） | **新增 P10-16（daemon 对齐）** |
| OAuth 实现级 | Claude refresh 新协议/block 状态机/MCP step-up 状态机全部产出实现级规格 | P10-02/P10-03 执行依据 |
| 性能落点定位 | 三组回灌在本仓 18 个精确落点（file:line）与优先级 | P10-08/11/12 落点清单 |
| P9-13 实操 | 本仓走 git CLI 零 natives；封顶+加固可独立做，根修必须等 19.x natives，不做双轨 | P9-13 执行分级 |
| MCP 四组补丁落点 | 落点全映射；实操顺序 B→A→C→D；C 组最小落地=抽共享判定 | P10-09 执行依据 |
| breaking 导出迁移 | 本仓 src/ 零 `@oh-my-pi/*` import；build/ide-tool-poc 根导出仍在；**升级无阻断项** | P10-01 依据强化 |
| reader/fetch 接入面 | 本仓 fetch 自研不走内核 Reader；puppeteer 缺失时 browse 降级不中断 | P10-12/验证清单 |
| 新 provider 接入面 | 模型枚举随 worker 自动获得；设置页建账户需显式接入 4 处 | P10-10 细化 |

---

## 1. 深挖 1：RPC wire schema 全量比对

**wire schema 增删改全清单**（coding-agent wire schema）：
1. `BashResult` 新增 `movedCwd?`（schema.json:2894-2897）与 `errexit?`（:2898-2900）——可选字段，向后兼容（cc3a18faa4）。
2. `QueuedMessagesState.liveSteered`/`QueueUpdateEvent.liveSteered`：类型不变（integer, default 0），语义扩宽为"agent 已消费（流式内 live steering 或即将进入下一请求的 steering）的队首条数，`remove_queued_message` 不可达"（events.ts:194、generated.ts:427、schema.json:2472；b9593b8d2a）。payload 形状兼容。
3. `packages/wire`：`AgentProgress.recentTools[]` 增 `added?/removed?`（index.ts:269-283）；`ShellTraceUnit` 增 `runner?`（shell-trace.ts:125-126）；`TspAction` 增 `"annotate"`、`TspCommonProps.actions` 增 `outside?`、`TspColProps` 增 `waiting?`、`TspCardProps` 增 `kind?("image"|"video"|"paste")` 与 `expansion?`、`TspEvent` 增 `checkout`/`toggle` 变体与 `change`(value:TspPicture)、新增 `TspPicture`、`TspPrefsProps` 删 `cursor?`（tsp.ts 多处）；新增 collab link 共享编解码（index.ts:504-661，纯新增）。

**RPC 方法/事件签名**：
- 无新增/删除方法：rpc-mode.ts case 全集两版完全一致；rpc-types.ts 仅注释更新。
- 行为变化：`abort`/`abort_and_restore_queue`→`session.abort` 新传 `detachTools`（有排队输入时后台化运行中工具）；`abort_and_deliver_queue` 强制 `detachTools:true`（d514f0660c7）。
- 事件白名单改穷举 Record，**新转发 3 种 session 事件**：`config_warnings_changed`、`advisor_cost_changed`、`advisor_yielded`（rpc-client.ts:153-195）。
- host 侧 `theme` getter 返回类型 `Theme`→`ExtensionTheme`（rpc-mode.ts:1885/1896）；上游 pi-tui 全局 `theme`/`ensureThemeSync` **已移除**，改为 `theme/runtime`(currentTheme/setTheme) + `theme/contract`。
- `RpcGoalController` 新增 restrictToolNames 会话禁止 goal（rpc-goal.ts:238-240/357-359）。

**本仓消费点映射**：

| 协议变化 | 本仓对应点 | 必改 |
|---|---|---|
| queue_update/liveSteered 语义 | 自建队列协议：`chatRpc.ts:5650-5658` pushQueueUpdate、`chatRpc.ts:5215-5219` persistSteerConsumedMessage、`ideAsyncJobs.ts:728-757`、渲染 `usePendingQueue.ts:62-69`、`ipcTypes.ts:555`；无 liveSteered 字段消费 | 无 |
| detachTools 中断 | 自实现等价：`steeringInterruptCore.ts:24-59` raceToolExecuteWithSteer、`asyncAutoBackground.ts:52-63` | 无 |
| BashResult.movedCwd/errexit | bash 工具自实现（`ideNativeTools.ts:1468`、`ideChatService.ts:9530`），无 OMP BashResult 消费 | 无 |
| rewind 开新 session | 自建 checkpoint/rewind（`ideChatService.ts:12730-12795` 等） | 无 |
| **ensureThemeSync 移除** | **命中**：`src/main/utils/ai/tools/ide/worker/lspCapability.ts:86-103` `omp.ensureThemeSync?.()` 现为幂等初始化，上游删除后变静默 no-op，LspTool 渲染面无主题 | **CRITICAL：改用新 theme service（coding-agent `ui/theme/service` 或 pi-tui `theme/runtime` setTheme/currentTheme）** |
| 新转发事件 3 种 | 会话事件分发处需白名单/默认忽略未知类型（确认 ideChatService 事件 switch） | 防御性 |

**升级 checklist**：必改仅 ensureThemeSync 一处；liveSteered/queue_update/detachTools/movedCwd/rewind 本仓均为自建等价实现，无必改；TSP 新事件与 collab link 编解码仅观察项。

---

## 2. 深挖 2：LSP 15 提交逐项回归

**提交清单**（新→旧，13 coding-agent lsp + daemon lsp + import cycle 共 15）：
1. `4f6df4feec` 不报 progress 的 server 不再无限等项目加载（2s 静默窗口兜底）
2. `4f0912a8ca` 别名版 TS 安装时注入 `tsserver.fallbackPath`（tsc 包内 tsserver.js）
3. `4d77921d6a` daemon 不常驻 model catalog/AI providers；lsp/utils.ts 拆出 uri.ts
4. `f3c925b4da` 项目加载静默窗口锚点从 initialized 改为首次 didOpen
5. `bb3268c94b` lsp/uri.ts 改 namespace 导入
6. `094eec3c64` daemon acquire 等 canonicalDir 期间客户端断连不保留 30s 预留位
7. `7784896434` pi-tui 重建，仅波及 lsp 类型引用
8. `a007ea07a1` 启动失败隔离（#20436）：握手硬 deadline、未初始化即断连/超时→杀进程组
9. `340c821349` 转发的 watched-file 变更不再计为活动（#20451）
10. `771340f480`/`ca786fed81`/`9daa97f7e1` pathIsWithinLexical 上收 pi-utils，修 `..name` 子路径误判
11. `4a43196a38` lsp/utils.ts helper 去重
12. `d113734d51` CROSS_FILE_ACTIONS 改 dispatch 时判定，诊断 import 不依赖 tool 初始化顺序
13. `11bb7cf2c6` owningSessionId 移出 tools barrel，破 lsp/diagnostics TDZ import cycle

**勘误**：inotify 自适应（`dc5471bdd1`，11-22）、folder-move 转发（`238878f131`）、linked-worktree（`58bf65d444`）均在 6f3c **之前**落地（属 19.1.1），不在本区间。

**关键机制**：
- 失败启动隔离：daemon `modules/lsp.ts:281` `#armStartupDeadline`（LSP_STARTUP_MAX_MS 未收到 initialize 回复→报错并杀）；未初始化断连/stop 直接 SIGKILL 进程组（detached:true，杀 launcher 不杀后代残留）。
- idleTimeoutMs 语义：活动=omp 主动发起的请求/通知（`sendNotification` 盖戳，`client.ts:2805`）；新增 `writeNotification` 不盖戳，转发外部 `workspace/didChangeWatchedFiles`（`client.ts:1190`）——外部改文件不钉活空闲 server。
- 项目加载窗口：`client.ts:874` 静默 2s 后未发过 progress 的 client 直接 resolveProjectLoaded；锚点=首个 didOpen（`client.ts:1918`），folder-add 重置窗口。
- inotify 自适应（19.1.1 `dc5471bdd1`）：进程级 `InotifyBudget`（读 `/proc/sys/fs/inotify/max_user_watches` 份额设上限）、逐目录 claim（树根 force）、ENOSPC→limit 减半并回收最新最深 watch、`node_modules/*` 与 `.git/objects|subtree-cache` 永不监听。

**本仓对齐**：
- 已具备：进程组/taskkill 强杀（`lspServerProcess.ts:188-270`）；ENOSPC 降级+指数退避（`lspWatchedFilesForwarder.ts:152`、`lspWatchRetry.ts`）。
- 需移植：① `lspSessionDaemon.ts:495` noteActivity "文件变更通知触发"也计活动（#20451 同病）；② initialize 握手硬 deadline 与未初始化断连→整杀；③ 首次 didOpen 锚定的项目加载静默窗口；④ 别名 TS 安装的 tsserver fallbackPath。

**P9-10 修订建议**：改为跟随上游自适应方案四件套——共享预算（读 max_user_watches 份额，默认可配）+ claim/force（树根）+ ENOSPC 减半回收 + node_modules/.git/objects 排除，替换本仓纯被动降级；同批并入"转发变更不计活动"（同属 watched-files 语义）。

---

## 3. 深挖 3：daemon 12 提交逐项回归（勘误：实际 12，非 15）

**提交清单**（新→旧）：98fbaac5f5（errorMessage 折入 pi-utils，零行为）；db0979e973（bash 回收+o2ctl：UnitSnapshot.adopted、OpenRequest.adopt(pid)、#adoptProc、terminateAdopted）；56c5f52e20（infer idle 释放 INFER_LINGER_MS=10s）；483bfd4899（provider-slots 模块 + client.ts 抽 openTunnel）；a007ea07a1（lsp 启动防泄漏）；7d4dbb04e1（断连租约收拢 #dropConnectionLeases：idleNotBefore=+grace 再逐个 drop）；7784896434（pi-tui 类型收编 114 行）；080ad1965e（spawnDaemon cwd 改 daemonDir()，HOME 缺失 ENOENT）；a13a28bd83（不继承 spawner cwd，Windows 长驻进程占死项目目录）；094eec3c64（acquire 期间断连 gone 标记）；758714ee56（units open() 创建期间连接已 closed→立即丢 lease）；4d77921d6a（daemon 瘦身，lsp.ts 改 import lsp/uri）。

**provider-slots 机制**：Unit 端按 config root 一 unit，`#counts`/`#pending`，`#grant()` 低 limit 可插队；隧道关闭回调一次性归还该 tunnel 全部 running 并清 pending（attach onClose，:137）——进程崩溃不占坑。Client 端 attach 失败/超时（10s/重试 60s）直接放行，本进程内存限额兜底；重连对仍在跑请求 emit `{t:"adopt"}` 重新计数。**跨进程同步=daemon 单点计数；进程退出=隧道断开立即全还**。

**modules diff**：变更 index/mutex/provider-slots(新)/infer/lsp/agents/disasm；零 diff：blob/mcp/predict/speech/speech-frames/transcripts。

**本仓 daemon 升级 checklist**（集成层 `unified/modules.ts` 仅装 agentMesh/browserRelay/disasm/mcp/speech；`unitLease.ts` 有 addLease/dropLease/evaluateIdle，无 idleNotBefore 宽限）：
1. `unitTable.ts` open()（addLease 处）补 758714ee56：lease 添加后检查 `connection.closed` → drop+宽限。
2. `unitTable.ts` disconnected() 抽 `dropConnectionLeases`，复用 `#holdIdleUntil`(15s) 补 reconnect grace。
3. `daemonClient.ts:112` spawnBroker 未设 cwd，长驻 daemon 继承 Electron 主进程 cwd（Windows 目录占用）→ 设 cwd=runtimeDir（对应 a13a28bd83+080ad1965e，**Windows 痛点直接命中**）。
4. `unitLease.ts` 本地 errorMessage 副本统一共享 utils。
5. 评估项：本仓未携带 ProviderSlotBroker/文件租约协议（全仓无 `getProviderInFlightRoot`/`configureProviderSlotBroker`），删除侧无影响；pid 采纳与本仓 services 层语义重叠，二选一统一；lsp 三修复仅作口径参考（本仓 lsp 独立实现）。
6. 无关：infer linger（无 infer 模块）、catalog 瘦身（本仓 daemon 不装载 model catalog/AI provider）。

---

## 4. 深挖 4：OAuth 刷新协议实现级规格

**Claude refresh 新协议**：POST `https://platform.claude.com/v1/oauth/token`，JSON body，headers：`Accept: application/json, text/plain, */*`、`User-Agent: axios/{claude_code_axios_version}`、`Content-Type: application/json`。参数：`grant_type=refresh_token`、`client_id`（9d1c250a-e61b-44d9-88ed-5944d1962f5e，KDL 内 base64 存放）、`refresh_token`、`scope`（user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload user:plugins；`org:create_api_key` 仅登录）、`organization_id`（取凭证 activeOrganizationId）。400+`invalid_scope`→去 scope 重试一次（RFC6749§6）。响应映射：access_token / refresh_token（缺失保留旧值）/ expires_in（skew=0）/ `refresh_token_expires_in`→`refreshExpires = now + n*1000`，**刷新只能缩短 refreshExpires（Math.min）**；org 字段刷新不重映射（固定于登录）。

**KDL 字段与默认值**（anthropic.kdl）：`refresh.scopes`（上表）、`window-ms 300000`（距服务端 expires ≤5min 续期，通用缺省 60s）、`dead-grant "invalid_grant" except-description="account_on_hold"`、`require "refresh"`。1-year login（anthropic-long-lived.kdl）：scope `user:inference user:profile`、token 参数 `expires_in 31536000`（numeric 修复 9bc1470158）；`store-as "anthropic"`；refreshExpires 无值时 usage 用 30d 估算。

**block 生命周期状态机**：
- `isDeadGrant` = (400||401) && code∈dead-grant.codes && description≠"account_on_hold" → definitive=true → Flag(AuthFailed+OAuthExpiry) → CAS 禁用行（先查 peer 轮换：refresh token 已变则 reload 用新凭证；否则 disableIfMatches；返回 disabled/peer-rotated/cas-lost）。
- definitive=false → grant 存活；undefined → 回退 Flag.OAuthExpiry 分类器+消息正则。
- 瞬时失败：不 disable，记 `oauth-refresh-failure` scope 5min backoff（c2dd6bcf779），交换成功 `clearOAuthRefreshFailure`；主动刷新失败且 grant 未死 → 保留未过期 token 继续服务、10s 后重试（OAUTH_RENEWAL_RETRY_MS）；已过期/被拒则抛。
- 403 "OAuth token has been revoked" → `isRevokedOAuthBearerError` → auth-recovery 刷新（refreshReasonFor），带 rejectedAccess 防复用被拒 token。
- org 拒绝（3420648fb1）：403+`oauth_not_allowed_for_organization` → `oauth-org-policy` scope 持久化 7 天（OAUTH_ORG_POLICY_BLOCK_MS=7*24h）；fast-tier 拒绝 scope（`service-tier:<tier>:<modelId>`）只被 tier 选择读取，不进普通 block 检查——两类隔离。

**fast tier 选择算法**（401b81cdc5）：`#offersServiceTier`：live refusal→false；discovery 账号表（Codex service_tiers 跨账号并集）→verdict；否则 strategy.tierGate（Claude：tier=="priority" → claudeFastModeGate = usage.metadata.fastMode && extra-usage 未耗尽）。tierDiscriminates = 有 gate/accounts/任一 live refusal 才生效；自动 pin 不提供 tier 而有未 block 兄弟提供→驱逐；`markServiceTierUnavailable`/`rearmServiceTier`（/fast 恢复）。

**本仓改动清单**：
- `providerTokenRefreshCore.refreshClaudeToken`：补 Accept/axios UA headers；body 加 `scope`（固定六项）+ 400 invalid_scope 无 scope 重试一次；加 `organization_id`；`ProviderTokenRefreshResult` 增加 `refreshExpiresAtMs`、错误携带 RFC6749 code（结构化错误类）。
- `providerTokenRefreshService`：① claude 提前量 4h → window-ms 语义 5min；② 写回 refreshExpiresAtMs 仅缩短；③ 失败分类：400/401 invalid_grant（非 account_on_hold）→ 禁用该 provider OAuth 凭证并提示重登；瞬时失败维持"沿用旧 token"+5min backoff；④ 403 revoked 扩展进 auth-recovery 刷新钩子（比对被拒 access）。
- `providerOAuthDiscovery.ts`：无直接改动；tier 感知如需，Claude 侧补 fast-mode 可用性探测（usage 探针）。

**MCP step-up 状态机**（mcp/oauth-reauth.ts + tool-bridge.callToolWithAuthRetry）：
1. 失败提取 challenge：tool 结果 `result._meta["mcp/www_authenticate"]` 数组，或 `MCPTransportError(http_status)` 消息尾 `[WWW-Authenticate: …]`；仅 `insufficient_scope`（RFC6750§3.1）触发 step-up，其他归链路 token refresh。
2. `reconnect({authChallenge})`→`reauthorizeMcpServer`：单飞 claim → strip auth 块 → `resolveMcpOAuthEndpointsFromServer`（仅 http/sse；先匿名 probe；probe 成功无 challenge→取 discovery 元数据或判定无需重授权；有 challenge/error→discoverOAuthEndpoints + fetchResourceMetadataScopes 补 scope，insufficient_scope 的 scope 并入授权请求）→ client 凭证（configured>persisted>stored>metadata-advertised，DCR 优先）→ 浏览器流（5min 超时）→ 持久化 url-keyed 凭证 + 写回 auth 块（仅用户 secret 落盘）→ 清 Authorization 头重连。
3. 新连接**重试一次** callTool；失败或授权取消 → 原始 refusal 原样透传，不循环。本仓 fail-open 点：`mcp/oauth/provider.ts` silent 模式抛错后上层无该状态机，照此补齐。

---

## 5. 深挖 5：性能回灌落点定位（本仓）

**渲染三件套（P10-08）**：
1. 已完成块帧缓存（09d79b70d0）：落点 `features/yuna/components/panel/ChatMarkdown.tsx:656`（TypewriterMd）与 `:671`——现状每个 typewriter tick 全量 remark+ReactMarkdown 重解析，历史消息无块级缓存。改法：稳定前缀块+live 尾块，已完成块 Symbol 挂帧（source+width/theme 键）。收益：每 delta 砍 90%+ markdown 重排（对应九期 assemble ~820ms/tokenize ~132ms 大头）。量级：中。
2. 指纹短路+revision 信号（e66f8dc50a）：`utils/streamingStore.ts:123-185` 已有细粒度信号（好基础）；`panel/LiveAssistantTail.tsx:87-111` liveThoughtMeta 每次渲染取 `Date.now()` 重算，`useThinkingTick` 心跳令整条 tail 每秒重渲；`AgentChatPanel.tsx:550-810` 各 useMemo 无指纹短路。改法：状态 meta 改 computed(previous) 短路（秒数未变即跳过）；session/tool/stream 拆三个独立 signal。收益：流式无效整帧重渲 -60%。量级：小。
3. sameBlock 跳过未变帧（d8fd84b52b）：`panel/WidgetStreamingBlock.tsx:85`（memo 无内容级判等）、`AgentChatPanel.tsx:1328-1404`（行高测量/turn spacer 重算）。改法：live 块按 callId+status 判等跳帧；高度测量签名命中即跳。量级：小。

**轮询改事件/TTL（P10-11）**：

| 落点 | 现状 | 改法 | 量级 |
|---|---|---|---|
| `hooks/useAsyncJobs.ts:89`（2500ms） | 后端 `aiRuntime/job/JobManager.ts:47-65` 已有 progressListeners/notifyProgress，未推渲染层 | nodeServer 事件推送+500ms 合帧（保留兜底轮询） | 中 |
| `apis/knowledgeProgress.ts:82,125`（1.5s/2s） | 纯 HTTP 轮询 | daemon 进度事件订阅 | 小 |
| `hooks/useGitAutofetch.ts:164` + `gitRpc.ts:144`（PROBE_CACHE_TTL_MS=5s 已 TTL） | 已有失焦跳过 | 补 markStale/settle | 小 |
| `hooks/useThreadCost.ts:159`、`useThreadCacheMetrics.ts:83` | 周期重读 | TTL 节流+流结束刷新 | 小 |
| `useOpenClawGatewayController.ts:66`、`useCodeCliSettings.ts:97`、`useLocalModels.ts:214`、Filee 三件（67/71/71）、`ServiceListPanel.tsx:110` | 多个 1-30s 状态轮询 | 订阅状态事件或 5s TTL | 中（逐个） |
| `AgentBrowserWindowSurface.tsx:1315,1372,3073-3198` | 5 处 drain/collect 定时器 | 事件驱动化 | 小 |

**预热/懒加载（P10-12）**：
1. 延迟 import：`src/main/main.ts` 启动期 ~80 个静态 import（desktopWindow/aria2/ncmDecode/observability/extHostNodeProcess 等非首窗路径）；`ideChatService.ts:35-262` 顶层静态拉入 40+ 模块。可复用现成 `mcpBuiltinLazyService.ts` 与 `nodeServer/router/lazyGroups.ts` 惰性范式，把 ideAsync 主组纳入懒注册。量级：大（main.ts）/中（chat service）。
2. sliced-work 分片：`sessionTranscriptIndexStore.ts:461` rebuildIndex 全量重建、`KnowledgeStartupRecovery.ts` 启动恢复扫描、`pluginRegistry.ts:427` marketplace catalog 扫描——generator+END_SLICE+8ms 空闲片。量级：中。

**优先级建议**：帧缓存+指纹短路（纯前端小改动、收益直接）→ Job 事件推送与 knowledge 轮询 → chat service 延迟 import → main.ts 导入图重构（收益最大但改动面最大，建议单独一期）。

---

## 6. 深挖 6：P9-13 基线更新实操清单

**上游修复摘要**：64df5e86f34——natives API `commitReconciled(message, options, selection, signal)` → `{sha, indexNotes}`（natives index.d.ts:1052）；Rust `commit_with_index`：pre-commit 前 write_index_tree 记 selectedTree，钩子跑完生成 hook_patch，在 `prepare_commit_index`（crates/vcs/src/git/patch.rs:155）**持共享 index.lock 预对账**（selection+hook_patch 逐补丁应用，失败试 reverse=他人已暂存 keep+note），对账随 HEAD CAS 成功后 `lock.commit()` 安装，安装失败仅加 note 不回滚；CAS 失败自动放锁保留原索引。TS apply.ts 删除全部对账重试逻辑改一行调用。27572fe3d9e——`readChunks` 按 lstat 尺寸预算分块（READ_CONCURRENCY=16、≤MAX_TEXT_BYTES，超限大文件独占一块）；HEAD blob 读取封顶 `showBlob(sha:file, MAX_TEXT_BYTES+1)`。

**本仓现状**（全走 git CLI 子进程，**零 pi-natives 引用**）：

| 上游点 | 本仓位置 | 现状 |
|---|---|---|
| joinPatches 单次写+5 次重试退避 | `selectiveSharedIndexCore.ts:32-48` | 逐路径 `git apply --cached`，无合并写/重试/canApply 判别 |
| hook-rewrite 同步 | `selectiveCommitCore.ts:148-224` | 未 write-tree 快照选中树，pre-commit 改写私有索引后无人回灌共享索引 |
| 提交后对账 | `selectiveCommitCore.ts:231` | 有 seed read-tree 与 reverse 检查，其余同上 |
| READ_CONCURRENCY 切块 | `selectiveDraftCore.ts:82-94` | 已是逐文件串行 await，无批量持有问题 |
| HEAD blob 封顶 | `selectiveRepoCore.ts:204-207` readHeadBytes → `cat-file blob` 整读 | 无 MAX_TEXT_BYTES+1 封顶（decodeText 在 selectiveDraftFileCore.ts:17 才拒，字节已全量入内存） |

**实操清单**：
- **独立可做（不依赖 natives，随时可做）**：① `selectiveRepoCore.ts:204-207` 前置 `git cat-file -s` 或读取后截断至 MAX_TEXT_BYTES+1（移植 27572fe3d9e 后半条）；②（可选加固）合并补丁单次写+index.lock 有限重试退避；顺手补 hook-rewrite 回灌（write-tree 记 selectedTree，提交成功后对 diff(selectedTree, sha) 路径再同步）。
- **随升级才可做（依赖 natives 19.x）**：③ 到位后 `selectiveCommitCore.ts` 改调 `commitReconciled`，**整体删除** `selectiveSharedIndexCore.ts` 与 TS 对账及临时加固（避免双轨残留）。
- **无需移植**：27572fe3d9e 前半条 readChunks（本仓本就串行，仅保留封顶）。

**兼容策略判定**：64df5e86f34 依赖 Rust natives；27572fe3d9e 纯 TS。worker 18.20.2 时保留 TS 对账并做封顶+加固过渡（上游 pre-fix 行为，已覆盖 #20252 大部分场景但仍有 CAS 后对账窗口）；原子性根修（锁跨 CAS）CLI 无法等价实现（锁与 update-ref 分属两进程），必须等 19.x natives 后整体替换，不做双轨兼容层。

---

## 7. 深挖 7：MCP 四组补丁落点与实操顺序

**落点映射表**：

| 组 | 上游符号 | 本仓文件:行 | 现状 |
|---|---|---|---|
| A | `probeStdio` | `src/main/utils/aiRuntime/mcp/host/peers.ts:581-607` | **缺失**：仍是旧版 discover+initialize 并发竞速（:588-589），rmcp 式严格 server 会 exit。需整函数重写 |
| A | `outcomeOf`/`Outcome<T>` | peers.ts:552-556 | **冲突**：本地非泛型，需随 A 泛型化（本仓禁 any） |
| A | `openLegacySession` | peers.ts:133-143 | **已有等价**（含 SSE 监听分支，stdio 可复用） |
| A | 严格握手夹具 | `host/__tests__/fixtures/` 仅 modernStdioServer.mjs | **缺失** strict-mcp 等价物；建议新增 upstreamProbe.test.ts |
| B | `discoverResultOf` | peers.ts:110-115 | **缺失** 2026-07-28 过滤；`MCP_PROTOCOL_VERSION` 在 host/protocol.ts:8 可直接 import。probeHttp（peers.ts:641-662）同步受益 |
| C | suppress 语义 | `mcpSourceDiscovery.ts:198-231` | **已有等价**（与上游 suppressServer 同口径） |
| C | `isMcpServerEnabled`/`McpServerOverrideLists` | 全仓无 | **缺失**：语义内联在 resolveSourceNameLists，无共享判定 |
| C | `/mcp` 命令/名单写回 | 无 slash-commands 层；nodeServer 路由 `router.ts:983-1012`；启停即 isActive（store:366） | **形态不同**，判定见下 |
| D | tool-challenge 重试 | `McpClientRuntime.ts:1415-1420`（仅 401）、`mcpAuthRetryCore.ts` | **部分等价**：401 有，403 insufficient_scope 无 |
| D | reauth/scope 并集 | `McpService.ts:308`、`mcpAuthGovernanceCore.ts:52`、`mcpOAuthResourceMetadataCore.ts:221-236`（chooseAuthScope 为选择制） | scope 并集化是 D 组改造点 |

**C 组判定**：本仓启停是两套形态——配置库制已完备（DB isActive + UI `/mcp/update-server`）；工作区发现制半缺（disabledServers/forcedEnabled 名单门已实现，但 `readUserLists` 仅默认空名单、无运行时接线、无名单写回 API）。**判定：无需移植 /mcp slash 命令；最小落地 = 抽 `isMcpServerEnabled` 共享判定 + 单测；完整落地另需 readUserLists 接线 + 名单写回 nodeServer 路由**。

**实操顺序与验收**：
1. **B 先**（3 行内）：peers.ts:110-115 加版本过滤。验收：discover 仅握手版本时 probe 回落 legacy（扩 legacyHost/remoteErrors 用例）。
2. **A 次**：重写 probeStdio 为 initialize-first + openLegacySession 复用 + `Outcome<T>` 泛型化。验收：新增 strictStdioServer.mjs 夹具（首请求非 initialize 即 exit）+ era=legacy、serverInfo 经 `_meta` 透出、进程存活验证。
3. **C 后**：抽 isMcpServerEnabled（落 mcpSourceDiscovery 或新 core）+ readUserLists 接线评估；回归 `mcpSourceDiscovery.test.ts:77-100`。
4. **D 最后**：McpClientRuntime callTool 403 分支 + chooseAuthScope 并集化 + reauthorizeMcpServer；回归 mcpAuthRetryCore/mcpOAuthResourceMetadataCore。

注意：A/B 同落 peers.ts 但函数不同、无冲突；上游 `Bun.sleep` 换本地 `sleep`（peers.ts:146）；`Outcome<T>` 泛型化必须随 A 一起带入。

---

## 8. 深挖 8：breaking 导出迁移清单与升级阻断判定

**breaking 全清单**（汇总上游 CHANGELOG）：
- coding-agent：errorMessage→pi-utils/type-guards；flattenLine→pi-tui/text/sanitize；fuzzyHits→utils/fuzzy；stripInlineMarkdown→plan-mode/plan-toc；fileToUri/uriToFile/EquivalentUriMap→lsp/uri；包根不再 re-export pi-tui；ctx.ui.setEditorComponent/getEditorComponent 删除→composer hooks；--no-tools 收紧；providers.fetch native/trafilatura/lynx→local；parse*Args/print*Help 删除；Hindsight fork 只保留新增 turns。
- tui：oneLine 删除→flattenLine。
- utils：getToolsDir() 删除（Unreleased）；getProviderInFlightRoot() 删除（19.2.0）。
- ai：maxInFlightRequests 改进程内作用域，跨进程 lease 目录移除，需 ProviderSlotBroker 协调。
- natives：vcs `watch`/`HEAD_WATCH_INTERVAL_MS` 删除（19.2.0）；htmlToMarkdown/htmlToText/LynxSession→renderHtml/Reader（Unreleased）。
- 18.20.2 之上：xd:// 设备→bash tool commands；computer.backgroundFallback→computer.takeover。

**本仓引用扫描**：
- `src/` 全仓**零** `@oh-my-pi/*` import：全部命中项均为本仓自有实现（`src/shared/ide/askForm/data.ts` 的 oneLine 是本地函数；htmlToMarkdown/htmlToText 来自 `aiRuntime/mcp/builtins/fetch/htmlToText.ts` 与 `ai/tools/websearch/scrapers/utils.ts`，与 pi-natives 无关）。
- `xd://`：`src/renderer/packages/ide/src/types/xdevDispatch.ts`（+agentChatSegments 内部 URL 判定/测试）把 `read/write xd://<tool>` 投影为卡片——worker 输出兼容层而非编译依赖。
- `build/ide-tool-poc`（唯一真实 omp 消费点，锁 18.20.2）：import 包根 `BUILTIN_TOOLS/HIDDEN_TOOLS/Settings` 与 pi-ai `toolWireSchema`——origin/main 四者仍在根导出，**可直接升级**。

**必改/适配清单**：① xdevDispatch.ts 及测试——xd:// 设备调用消失（改 bash 工具命令行），卡片逻辑需兼容新形态或降级为死分支；② fetch/Reader 输出结构变化（向后兼容，验证解析容忍度）；③ computer.takeover 快照字段改名（若消费）。

**升级阻断项：无。** `native-host-manifest` 缺陷：origin/main 的 manifest 本体已改 `./protocol` + pi-utils，跨包相对引用仅残留在 monorepo 内部 test 文件；npm 19.2.1 不含该跨包引用。本仓无 browser-relay/extension/messages 引用（browserRelayRpc.ts/browserRelay.ts 均为本仓自有实现）。唯一硬约束：pi-natives 原生二进制必须与 JS 包同版本（19.2.1）。

---

## 9. 深挖 9：reader 引擎与 fetch 接入面

**上游 Reader 架构**：泵循环（web/read.ts:37-107 `readUrl`）：`new Reader(readerOptions).open(url)` → while step.kind!=="done" → page/refetch/ua-retry/refresh/remote 走 HttpSession.request、browse 走 browse() → reader.resolve(response) 回灌 Rust → 终态 step.output 即 ReaderOutput。ReaderOptions.browser 判定链：tools/fetch.ts:593-606 `browser: !raw, sites: !raw`；read.ts:54-58 `browser: !fetchOverride && readerOptions.browser`。browse 步用 puppeteer-core scratch page（stealth/viewport/网络静默 2s settle）。cookie jar：HttpSession 实例内 Map，RFC 6265 匹配，301/302 POST→GET 改写，跨域重定向剥离 authorization/cookie/referer；进程级共享。ReaderOutput：`kind/url/status/contentType/mime/extension/strategy/verdict("wall")/content/notes/truncated`；ReadOutput 叠加 bytes/responseHeaders/error/errorBody。providers.fetch 现值 `["auto","local","parallel","firecrawl","jina"]`，default "auto"。

**本仓 fetch 现状**：自研 `webFetchTool`（`src/main/utils/ai/tools/openclaw/webFetch/tool.ts:114`，注册于 registerLegacyTools.ts:250）。链路：fetchWithSsrFGuard → detectBotWall（2xx 挑战页也识别，tool.ts:900-906）→ 站点处理器 siteReadersCore.ts:8（reddit/readthedocs/sec-edgar）→ readability+turndown（大页面下沉 worker 线程 extractHtmlOffMain）→ firecrawl → Electron 隐藏 BrowserWindow 渲染兜底（websearch/jsRenderHost.ts:132，非 puppeteer）。另有内置 MCP fetch server（undici+linkedom/readability/turndown，四工具）。输出 payload 已有 `extractor/readerAttempts/status/contentType/finalUrl`（tool.ts:1040-1066）。**不消费 providers.fetch，无 jina/parallel 后端；不走内核 Reader；src/main 零处 import @oh-my-pi/pi-natives**。

**接入面判定**：升级 19.2.1 后风险点在内核内部路径（search/read 间接走 readUrl）触发 pi-natives（含 crates/web Reader）在 Bun/Electron worker 环境的加载。puppeteer：本仓无（仅 playwright-core 1.62.1）；Reader 的 browse 步会因缺 puppeteer-core 失败（browse.ts catch 后返回 `{status:0,error}`，引擎继续本地链，不中断但降级静默）。**browser 关闭路径**：包装层 `new Reader({browser:false,...})` 或 fetchOverride 强制关闭；可用本仓 Electron 渲染兜底替代 browse 步。

**改动与验证清单**：① 字段消费：strategy→payload.extractor 展示；verdict==="wall" 与本仓 detectBotWall 语义对齐（避免双份墙判定）；ext 用于二进制/下载分支。② providers.fetch 设置面如需暴露，本仓 settings 新增枚举并映射 remote 列表。③ UI：yuna agentChatSegments.ts:1119-1121 已归并 web_fetch→Fetch 活动行，建议 Fetch 行附 strategy/blocked 标签。④ 验证：worker 19.2.1 实机加载 pi-natives 成功；ReaderOptions.browser:false 下全链不触达 browse；webFetch 回归（readerAttempts 链、firecrawl 兜底、Electron 兜底）；renderHtml 替代内置 fetch_html/markdown 的输出比对。

---

## 10. 深挖 10：新 provider 接入面

**接入要素表**：

| Provider/提交 | 凭据 | 发现 | 特殊规则 |
|---|---|---|---|
| Refuseless b5a4fb45f8 | API key（abl_…），auth/refuseless.kdl 用 `/v1/models` 401 校验，env REFUSELESS_API_KEY | keyed GET api.refuseless.com/v1/models，authoritative，缓存按 key+baseUrl 命名空间 | rows 映射 reasoning_efforts/vision/context_length/pricing；effort 别名 medium/xhigh→high/max |
| ArkaneCloud 5200b3ab4a | API key（ak_…），console.arkanecloud.com/api/v2/models 校验，key 决定可见模型与价格 | authoritative + per-key 缓存 | wire shape 在 providers/arkanecloud.kdl：thinking-format "openai"、reasoning-disable-mode "cline-enabled-false" |
| Z.AI discovery + GLM-5.4 | 既有 zai key | coding plan /models 只回 id，非 authoritative，bundled reference 补元数据 | glm.kdl 把 `*glm-5.4` 并入强制思考 ladder（low/high/max、default max）；zhipu-coding-plan.kdl 补 seed+limits-patch（1M/131K、text+image） |
| openrouter discovery cf275e3c5b | provider 自身 key | models.yml `discovery.type: openrouter`，公共目录 | omp coding-agent 配置面 |
| pi-native d9e1abacb3 | auth gateway bearer | GET /v1/pi/models roster | 仅 omp auth gateway 提供 |
| Devin /fast 0ba99d7b35 | OAuth | devin discovery 内 | -fast 折进 base priority lane |

**本仓 provider 面现状**：UI 目录 `modelBridgeCatalog.ts` 纯函数派生不持清单；vendor 清单封闭静态枚举（`src/main/utils/openclaw/shared/providers/types.ts:1-41` BUILTIN_PROVIDER_TYPES + `registry.ts:447-492` ProviderDefinition）；目录构建三层（本地设置快照 → openclawModelBridge.ts:110 平台桥，gateway 在线以 worker 为准、离线回退 registry 静态 models → modelBridgePlatform.ts:41 前缀合并）。本仓无 models.yml、无 KDL 本地打包。

**接入判定**：
- **自动获得**：模型枚举、定价、思考 ladder（GLM-5.4、zai discovery、refuseless/arkanecloud 发现与 wire 规则）全部随 worker 升级生效，经 `/openclaw/models/catalog` 透出，UI 桥接无需改。
- **需显式接入**（仅当设置页要供用户直接建账户）：① `openclaw/shared/providers/types.ts:1-41` 加 `refuseless`、`arkanecloud` 进两个枚举；② `registry.ts`（PROVIDER_DEFINITIONS，custom 行前）各加一行——refuseless：envVar REFUSELESS_API_KEY、baseUrl api.refuseless.com/v1、api 'openai-completions'、seed 5 模型；arkanecloud：ARKANECLOUD_API_KEY、console.arkanecloud.com、default deepseek-ai/DeepSeek-V4-Flash；③ `features/yuna/utils/providerIcons.ts:26-45` 补图标（缺省 custom.svg 兜底可接受）；④ 可选：zai/zhipu 静态 models 补 `glm-5.4`（仅影响 gateway 离线兜底）。
- **暂不接入**：pi-native roster（本仓 gateway 非 omp auth gateway）、openrouter discovery.type（omp 配置面）、Devin fast lane（本仓无 devin）。
- 不确定点：worker 是否已升级到含上述 catalog 的版本；未升级则"自动获得"依赖 worker 发版节奏。
