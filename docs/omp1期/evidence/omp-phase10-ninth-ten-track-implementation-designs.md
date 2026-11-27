# 第十期第九轮十路探索：本仓落点实施设计（details 透传、job 事件推送、ChatMarkdown 块缓存、wait 互斥、压缩兜底、P9-04/05/01/13/OAuth 五大 P0 实施）

> 上游：`D:\code\oh-my-pi` @ `0ba99d7b35`。本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。方式：10 路只读并行实施设计。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md) 与第九期 59 号波次的执行细化。

---

## 0. 十路任务与主结论

| 路 | 范围 | 主结论 |
|---|---|---|
| 1 | ideToolProxies 透传 | details 丢弃点全链路核实；透传设计 ≤1 天量级 |
| 2 | job 事件推送 | **纠偏：数据源是 IdeAsyncJobManagerCore 非 JobManager**；async_job_update IPC 通道已通结算事件，补 jobs_changed |
| 3 | ChatMarkdown 块缓存 | 稳定前缀块+LiveTail 设计完整（append-only 前缀 O(delta) 扫描） |
| 4 | wait 互斥 | 改动仅一处分组定义（删白名单 2 项）；6 个新测试 |
| 5 | 压缩兜底 | 4 项改造（soft 兜底/空序语义/固定阈值/reserve 标记）全部定位到 file:line |
| 6 | P9-04 实施 | 已核实增补点 1 已落地；新模块 4 个；ideChatService 技能段 L6000-6700 归属划定 |
| 7 | P9-05 实施 | workspaceFileIndexSingleton 为唯一遍历源；4 个增补吸收点全部落位 |
| 8 | P9-01 实施 | 门面三文件+补丁时序 B→A→接线→C→D；era key 改 public identity |
| 9 | P9-13 实施 | **冻结未实现仍是计划**；①hash-object 冻结 blob 设计完整；③一行 API 替换+整体删除 TS 对账 |
| 10 | OAuth 实施 | P10-02/P10-03 两 PR 互不依赖；**07b10d5353=D 组=P10-03 同一改动只做一次** |

---

## 1. 路 1：ideToolProxies details 透传设计

**丢弃点核实**：ideToolProxies.ts:60-78 `ideToolResultToModelOutput` 仅读 details.fileCount/truncated；read 的 truncation/meta.truncation.nextOffset、grep 的 fileLimitReached/binaryMatches/missingPaths 全丢。两条消费链：①legacy 元工具走 toModelOutput；②IDE 聊天路径 ideNativeTools.ts:1391 `ideToolResultToText` 仅拼 content——翻页/截断提示全靠正则解析 worker 文本（nativeSearchNotesCore.ts:11-37 "Showing files X-Y of Z"、writeGuardCore.ts:36-112 isTruncatedReadProjection 文本标记决定 markFileSeen complete）。媒体/displayTargets 本仓无渲染消费点（全仓 0 引用），本期只透传不接线。

**透传方案**：
1. 新建 `proxy/ideToolResultDetails.ts`（仿 debugDetailsView 宽松解析永不抛错）——typing：IdeToolReadDetails（kind/displayTarget/truncation{truncated,truncatedBy,totalLines,totalBytes,outputLines,outputBytes}/meta.truncation.nextOffset/mediaPath/fileSize/rowPrefixes/displayReadTargets）、IdeToolGrepDetails（fileLimitReached/perFileLimitReached/truncated/binaryMatches/missingPaths/displayTargets）、IdeToolGlobDetails（fileCount/truncated/resultLimitReached）。
2. ideToolResultToModelOutput 按 tool 分支追加尾注（带防重标记）：read 截断→`[read truncated … use :{nextOffset}- to continue]`（nextOffset 缺省由 truncation.outputLines 推导）；grep 触顶→skip={fileLimitReached}+binaryMatches/missingPaths 清单；glob 补 resultLimitReached。
3. IDE 聊天路径：ideNativeTools.ts:1431-1440 appendNativeGrepTruncationNote 增可选 details 参数（有 details 用结构化值，无则回退文本正则）；isTruncatedReadProjection 保持文本判定不动（P1 再切 details.truncation）。

**量级与回归**：新文件 ~100 行+ideToolProxies +50+ideNativeTools +20，≤1 天。受影响测试：ideToolProxies.test.ts:145-170、ideToolSmoke.real.test.ts:128-147、nativeSearchNotesCore.test 需扩展；grep nextSkip 上游仅文本，本仓由 fileLimitReached 推导或随升级补字段。风险：提示重复（防重标记规避）；尾注方括号行会被 isReadTruncationNoticeLine 识别——仅 truncated=true 时追加。

---

## 2. 路 2：job 事件推送设计（P10-11 主项）

**关键纠偏**：面板数据源是 `IdeAsyncJobManagerCore`（asyncJobManagerCore.ts），不是任务假设的 `aiRuntime/job/JobManager.ts`（后者是文件加工作业管理器，其 jobProgressBridge.ts 已广播 socket.io job.progress 但渲染层未接）。`IdeAsyncJobManagerCore` 自带 notifyThreadJobs/subscribeJobs（仅内部唤醒 wait 内核）。**既有推送基建**：主进程 pushIdeChatEvent（ideChatService.ts:19994）→ Electron IDE_CHAT_EVENT_CHANNEL → 渲染层 window.yunaShell.subscribeChat；chatRpc.ts:5457 onJobSettled 已推 async_job_update（kind:job_settled），useAsyncJobs.ts:90-95 已监听并 refresh——**结算链路已通，缺运行中任务的注册/进度/投递态变更推送**。

**设计方案**：①通道=复用 async_job_update IPC（不新增 SSE/socket.io endpoint）；②事件源=IdeAsyncJobsWiring 增可选 onJobsChanged，在 manager core 的 notifyThreadJobs（状态迁移统一出口）触发；③合帧=chatRpc.ts initIdeAsyncJobs 装配 onJobsChanged → per-winId 500ms 防抖 Map（参照既有 3941 行范式）→ pushIdeChatEvent(winId,{type:'async_job_update',kind:'jobs_changed'})；④订阅生命周期不变（useAsyncJobs 已 active 时 subscribeChat）；⑤兜底=轮询保留降频 2500ms→30s（覆盖 worker 作业无事件源、winId 空/窗口销毁丢帧、mock shell 无 subscribeChat 三缺口）。

**改动清单**：4 文件（主进程 ~50 行+渲染 ~15 行，中低量级）：asyncJobManagerCore（构造透传+notifyThreadJobs 触发）、ideAsyncJobs（Wiring 可选字段）、chatRpc（装配+合帧 ~20 行）、useAsyncJobs（降频+事件刷新）；jest：合帧去重/事件触发 refresh/触发点。风险：事件风暴（高频 progress 不走 notifyThreadJobs，状态迁移为主+合帧兜底）、丢帧靠低频轮询、旧渲染对新 kind 自动兼容。

---

## 3. 路 3：ChatMarkdown 流式块缓存设计（P10-08 主项）

**现状**：ChatMarkdown.tsx:656-669 TypewriterMd 每 tick 整段 ReactMarkdown+remarkGfm 重解析；tick 机制（hooks/useTypewriter.ts:102-205）rAF 驱动、fullText.startsWith 保证 append-only、commitDisplayed 单调前缀推进、!active 时 revealAll 整段直出；采样钩子 ChatMarkdown.tsx:725-750 parsedSegments（>8ms debugLog 打点）。上游参照：table-chart.ts:93-129 splitTableCharts 只增量 lex、settled 缓存"已定稿前缀+段列表"；assistant-message.tsx:384-451 仅 tailIndex 块 stream=true。

**拆分算法**：TypewriterMd 内对 display 做块级定界拆分——边界=顶层双换行 `\n\n` 且不在未闭合围栏（``` 配平）与列表延续内；晋升条件=边界后跟新内容→晋升稳定块；尾部未终结=live 尾块；增量优化=记录 stableSourceLen，append-only 只需从 stableSourceLen 起扫增量找边界，O(delta) 非 O(n)。

**缓存键与载体**：键=hash(stableBlockSource)+colorScheme（width 仅对 Shiki html/表格图表等宽度敏感产物入键）；载体=WeakMap<object,Frame> 以 segment/message 内容对象为键（无泄漏），纯字符串块降级模块级 Map+LRU(500)；失效=键含 theme 自动失效；append-only 前缀不变块帧永不清。

**live 尾块**：渲染=[稳定块…（缓存帧复用，memo key=hash+theme）]+`<LiveTailMd text={display.slice(stableEnd)}>`；尾块每 tick 重解析但短，受既有 MARKDOWN_SHIKI_DEBOUNCE_MS=220 防抖保护；晋升瞬间该块 miss 一次，后续 tick 全命中。

**typewriter 兼容**：逐字推进只改尾块文本，稳定块 DOM 不动→无整段 reflow；跨块晋升视觉连续（同一 markdown 源拼接）；revealAll 直接全量晋升一次。

**落点与验收**：新文件 utils/markdownBlockCache.ts（拆分+缓存纯函数，jest 覆盖围栏/列表/未闭合围栏边界）；TypewriterMd 改 StablePrefixBlocks+LiveTailMd；沿用 parsedSegments >8ms 打点验证每 delta 重解析 ≥90% 下降。

---

## 4. 路 4：wait 互斥改造设计（P9-19 回灌第一项）

**现状**：调度模型（toolConcurrencyScheduler.ts）shared（白名单并行+上限 10 槽）/exclusive（屏障：启动前等前序 exclusive+全部已排队 shared，期间后续全排队）两级；白名单外 fail-safe 默认 exclusive（:56-60）；分类在 wrapTool 静态判定（:152）。wait/wait_agent/TaskList/TaskGet/TaskOutput/TaskCreate 均在 shared 白名单（:33-39）。本地阶梯 waitKernelLadder.ts:6=[5s,10s,30s,60s,300s] 顶层 300s；单目标直接取顶层（:127-132）；subagentWaitCore 默认 5min/上限 30min。

**改动点（仅一处分组定义）**：toolConcurrencyScheduler.ts:34 删 'wait'、:39 删 'wait_agent'（落入 fail-safe exclusive）；同步改 :15-19/:32 注释。调度逻辑零改动。

**影响面**：变安全——同批 [TaskCreate, wait] 不再并行，wait 必等到本批新注册 job/task（消除漏等/空等竞态）；变慢——同批 [wait, X] wait 在前时后续全工具被屏障阻塞整个窗口（顶层 300s），多 wait 串行叠加；跨轮无影响；TaskCreate/TaskOutput 快速 shared 不动。

**阶梯/余量公式套用**：阶梯改 waitKernelLadder.ts:6 常量为 [5s,240s]；agentWaitTopMs 公式套用点=resolveWaitWindowPlan 单目标分支（:127-132），需为 reply/wait_agent 场景新增 cacheTtl 派生上限入参，或仅在 ideChatService.ts:10035/:10102 两处调用点传入 min(cacheTtl-60s,30min)；wait_agent 不走阶梯（自有 5min/30min 已对齐）。

**测试**：受影响 toolConcurrencyScheduler.test.ts:30（wait 断言 shared→exclusive）；新增 6 个（classify 判定/同批 [TaskCreate,wait] 事件顺序/[wait,TaskCreate] 阻塞/双 wait 串行/exclusive 期间 shared 不启动/wait_agent 屏障）。

---

## 5. 路 5：手动压缩 soft 兜底设计（compaction P0）

**① manual 隐式补 soft+递归回退**：ideChatService.ts:4193-4202 manualCommand 过滤后为空时不再返回 no-manual-method，改 `manualMethodOrder=[...methodOrder.filter(isManual),'soft']`（对齐上游 1473 行；compactModesCore 显式模式链不补）；执行循环携带 fallback 索引，失败从下一 manual 方法继续（含 soft 兜底），全部失败才报 method-failed。量级中（~30 行+重试分支）。

**② 非数组配置语义对齐**：compactionMethodOrderCore.ts:52-63 非数组与空数组一律返回 []（禁压缩），删默认序回退；调用方：ideChatService.ts:4186 手动 length===0→no-manual-method（保留），自动路径→跳过压缩（新增 skipReason:'method-order-disabled'，compactCommandCore.ts:21/346 补枚举文案）；speculationLeadCore 空数组自然禁用投机。量级小（核心 5 行+调用方 10 行）。

**③ 固定阈值 promptBudget 回退**：modelCompactionThresholdCore.ts:251-258 fixedTokens≥contextWindow 时回退 computeCompactTokenLimit（promptBudget 口径）并标 source:'fallback'；<window 保持精确，去掉无条件 Math.min 钳制；ideChatService.ts:4141-4144 thresholdTokensOverride 直用处同步加守卫。量级小（~15 行）。

**④ reserve provenance**：src/shared/ai/ideContextWindow.ts:46-63 computeReserveTokens 已实现 max(15%,配置/16384)，仅补返回 `{reserveTokens,source:'ratio'|'configured'}`。量级极小（~10 行）。

**受影响测试**：compactionMethodOrderCore.test.ts:14-31 两条反转为返回 []；budgetTrimPersist.test.ts:582-600 'handoff' 手动用例反转为补 soft、:602 remote-only 失败改断言递归回退；compactCommandCore.test.ts:446/458 保留文案+新增 method-order-disabled 用例；modelCompactionThresholdCore.test.ts:156-183 三条钳制改为回退断言；thresholdCompactionGateCore/yunaCompactionTriggers 各补空序禁用回归。

---

## 6. 路 6：P9-04 Skills 单管线实施设计

**现状核实**：已建——aiRuntime/prompt/skills.ts 完整漏斗（enabled→provider×level→disabled/ignore→碰撞 identical/命名空间化→include→manualSkills→排序）；skillTokens.ts 已含 SKILL_TOKEN_RE+allowsSkillTokens（**增补点 1 已落地**）；skillProviderAssemblyCore；skillHintCompressor+skillHintStore（SQLite 路由提示缓存）；ideSkillUrlCore containment。缺口：①ideChatService.loadWorkspaceDiskSkills（L5184）自持 13 目录表，插件/继承/installed 回合内二次合并，快照未成唯一事实源；②Skill 无 pluginRoot、正文不替换 ${CLAUDE_PLUGIN_ROOT}；③压缩无 offline 会话池约束；④skillHintStore open 无 withFileLockSync；⑤ecosystemScanSources 缺 managed/openclaw/codex/.agents/.github/祖先 walk-up/插件根。

**模块清单**：①ide/ecosystem/skillCapabilitySources.ts（统一来源表超集+插件根+managed/openclaw+祖先 walk-up+custom，快照与生态面板共用）；②ide/chat/skillCapabilitySnapshotService.ts（唯一快照入口：来源表→loadSkills→toAgentPrepSkill 正文 pluginRoot 替换→assembleSkillsByProvider→{skills,warnings,shadowed,summary,scannedAt}，TTL 缓存+失效钩子）；③prompt/skillPluginRoot.ts（substitutePluginRoot 纯核心+skillTypes._source 扩展）；④改 skillHintStore（withFileLockSync）+skillHintCompressor（getSessionProvider offline 约束）。

**快照数据流**：provider 来源（workspace/user/managed/claude/cursor/opencode/codex/agents/github/openclaw/plugin/builtin）→loadSkills 碰撞裁决→装配二道门→快照→回合消费（sortSkillsByRelevance→prepareAgentUserTurn 索引→stabilizeThreadSkillPresentation→syncProcessSkills→rediscovery hook 触发失效重建）。

**接线点**：ideChatService L6346 loadWorkspaceDiskSkills 替换为 snapshotService.get；删除回合内 mergeAgentWithPluginRuntime/getInheritedSkillsCached/installed 二次合并；L6426 装配移为快照内步骤；L6432 hints 接当前会话模型 resolver；L6554 rediscovery→invalidate+rebuild。

**所有权（59 号 W2）**：P9-04 独占 aiRuntime/prompt/skill*、ide/chat/skill*、skillCapabilitySources+快照服务；ideChatService 仅技能段（约 L6000-6700）归 P9-04；P9-01=mcp/*、P9-05=workspaceContextCore/agentMessagePrepCore/contextFiles、P9-13=vcs/selective*，零文件交集。

---

## 7. 路 7：P9-05 Workspace 单次索引实施设计

**数据流**：workspaceFileIndexSingleton（已有多根隔离/子树增量/落盘快照/warm 复用）为唯一遍历来源。新建 workspaceContextBundleCore.ts：每轮对主根+参考根各调一次 index.list(root, TURN_WALK_OPTIONS)，纯函数派生四产物——①文件清单（@ 匹配/atPaths/glob 规则源）；②buildWorkspaceTreeSummary 树摘要；③嵌套上下文候选（collectDirContextEntries 泛化为全深度 AGENTS.md/CLAUDE.md/GEMINI.md+祖先 walk-up+用户级 ~/.yuna/AGENTS.md 拼入）；④规则/技能候选（规则目录文件从清单前缀过滤，替代 loadWorkspaceRules/collectRuleDirFiles 二次 readdir）。workspaceContextCore.listWorkspaceRelativeFiles 降级兼容壳；collectMultiRootCandidateGroups 多根循环改走 index（删旁路 FsScanCache），消除双遍历。

**增补吸收**：①mergeLoadResults 同构合并助手（items+warnings，rules/skills/commands/上下文四 loader 统一收敛）；②createFileReader——atImportExpandCore 已留 reader 注入位（:195），readExpanded 换 per-turn Map 缓存（同扫描同 absPath 只读一次）；③contextFiles.extra additive——contextFiles.ts 已有 scope:additive:<abs> 键，补 discovery 接线（用户级+worktree 主检出同名 extra 二次读取→dedupeContextFilesByScope→dedupeContainedContextFiles→systemPromptAssembly）；④..name containment——新建 relativePathWithinNormalizedRoot 单一判定核，替换 isInsideStructuredRoot 等 15 处散落 startsWith（approval 侧已镜像同语义）。

**depth 去重与 additive**：嵌套上下文装为 ContextFile{level:'project',depth=目录距离}（负深度钳 0）；dedupeContextFilesByScope 每深度仅留首份（近 cwd 权威覆盖远）；additive 永不占槽；段落去重后进稳定段护前缀缓存。

**缓存与失效**：派生层挂 createThreadScopedSnapshotCache 线程快照，失效键绑索引 generation/写后 invalidate；规则与技能发现随同失效不设独立 TTL。

**所有权**：owned=workspaceContextCore.ts、新建 bundleCore/containmentCore/mergeLoadResultsCore、prompt/contextFiles.ts、atImportExpandCore.ts、agentMessagePrepCore.ts；ideChatService.ts 为 W2 热文件单 owner 串行改接线（prep 并行层与 22578/17884 三处消费点）；workspaceFileIndexService.ts 归 P9-PAR-03（已合并）本任务仅消费，扩接口报主控。验收对照 56 号：多层 monorepo 祖先顺序/additive 不遮蔽/重启索引复用/遍历次数下降。

---

## 8. 路 8：P9-01 MCP host 单栈接线实施设计

**现状**：host 栈（host/local.ts LocalMcpHost、host/daemon.ts DaemonMcpHostAccess、endpoint/link/store/peers）完备但主链路未接——daemon.ts:135 detectMcpDaemon() 恒返 undefined；local.ts:144/149 era 记录用带凭据 mcpIdentity（应改 contract.ts:246 mcpPublicIdentity）；IDE 会话仍走 McpClientRuntime+McpToolAdapter 双栈。

**门面（新增 mcp/dataPlane/ 三文件）**：mcpDataPlane.ts——legacy|host|auto 选择器；auto 规则=stdio/sse/streamableHttp+已信任+非 builtin+无 auth/oauth→host（openMcpLink）；inMemory/builtin/未信任 stdio/远程 OAuth→legacy（包装 McpClientRuntime）。hostDataPlane.ts——McpLink+工具/资源/提示快照；legacyDataPlane.ts——旧 runtime 适配。单 server 回退：host resolve/attach 抛 MCPTransportError 时该 server 降级 legacy（按 serverId 粒度缓存决议）。调用面改造：McpToolAdapter、resolveAssistantMcpTools、ideChatService、ideMcpProviderCore、McpService、acpMcpStartup、createSdkMcpServerInstance、externalMcpBridge、gateway/routes/mcp.ts、PluginManagerService。

**era key**：local.ts resolve/attach 与 daemonModule 同步改 mcpPublicIdentity；store 旧键随 P9-02 schema v2 迁移清 eras 保 results。

**P10-09 四组补丁并入时序**：B 先（peers.ts:110 discoverResultOf 加 2026-07-28 过滤，3 行内）→A 次（peers.ts:581 probeStdio 整函数重写 initialize-first+复用 openLegacySession+Outcome<T> 泛型化；新增 strictStdioServer.mjs 夹具）→接线（门面落地）→C 后（抽 isMcpServerEnabled/McpServerOverrideLists 落 mcpSourceDiscovery 复活死代码+单测，不移植 /mcp 命令）→D 最后。

**所有权**：peers/local/store/daemonModule 归 P9-01（与 P9-02 store v2 同文件需波次内排序）；McpClientRuntime/McpService/OAuth 核归 D 组与 P10-03；mcpSourceDiscovery 归 C 组+P9-03。

**P10-03 关系**：D 组依赖 P10-03 的 reauthorizeMcpServer/step-up 状态机（fail-open 点=mcp/oauth/provider.ts silent 模式）；D 只接 callTool 403 触发点，状态机本体归 P10-03，**D 排 P10-03 之后或同批**。

**验收**：①真实 stdio+remote 各一条经主会话 discover/list/call；②两会话共享同一 modern 上游（同 unitId/租约）；③daemon 不可用回退 in-process 且 describeMcpHostMode 正确；④strict stdio 探测 era=legacy 不 exit；⑤OAuth server 走 legacy 不经 host。

---

## 9. 路 9：P9-13 两级实施设计

**现状结论：冻结未实现，仍是计划**——selectiveDraftFileCore.ts:73-79 whole() 对 content 类整体文件置 head:null/work:null 仅 symlink/mode 保留文本快照（selectiveDraft.ts:104-128）；提交时 selectiveCommitPatchCore.ts:40-53 才 git diff head--path 读工作区（草稿审阅后改文件会混入未审阅内容）；无 clean filter/EOL 处理、无 selectiveBlobCore.ts、HEAD blob 无封顶（selectiveRepoCore.ts:204-207 整读）。

**①冻结+封顶（W2）**：新增 selectiveBlobCore.ts——草稿构建期用 `git hash-object --path=<rel> -w --stdin`（含 clean filter/EOL）冻结工作区 blob oid，HEAD 侧取 ls-tree oid；FileChange 增 frozen:{headOid,workOid,mode}；selectiveCommitPatchCore.ts 整体改动改渲染 `git diff --binary <headOid> <workOid>`（added 用冻结 oid 对空树），删除提交期工作区读取；封顶：readHeadBytes 前置 `git cat-file -s`，超 MAX_TEXT_BYTES+1 不读直接走 whole('content')。

**②可选加固（W2，①后可并行审查）**：selectiveSharedIndexCore.ts 改 joinPatches 单次合并写+index.lock 5 次退避重试，失败逐路径 reverse-check 保留+note（现 32-48 逐路径写）；selectiveCommitCore.ts hook-rewrite 回灌——hooks 前先 write-tree 记 selectedTree，提交后 diff(selectedTree..sha) 路径补同步共享索引。

**③根修（W3，硬依赖 W1 升级）**：commitReconciled(message, options, selection, signal)→{sha,indexNotes}（Rust 持共享 index.lock 预对账+锁跨 CAS）；commitSelection 的私有索引构建/hooks/write-tree/commit-tree/update-ref 循环（selectiveCommitCore.ts:140-229）替换为单调用；**整体删除** selectiveSharedIndexCore.ts 及其测试、applyToSharedIndex 调用（:231）、②的加固、CAS 重试循环；保留 patch 渲染/composeMessage/journal/remainingDraft。不做双轨。

**测试规划**：新增 selectiveBlobFreeze.test.ts（二进制/非UTF-8/>4MB/clean-filtered/added 整文件/草稿后继续改文件=冻结 oid；封顶用例并入）；selectiveSharedIndexCore.test 扩合并写/重试/回灌；selectiveCommit.test 扩 hook-rewrite 回灌与"更新提交改写冻结路径拒绝"；③落地随文件删除测试。

---

## 10. 路 10：OAuth 实施组织（P10-02/P10-03）

**现状核对**：providerTokenRefreshCore.refreshClaudeToken 无 scope/organization_id/refreshExpires、无结构化错误码；providerTokenRefreshService claude 提前量固定 4h（TOKEN_REFRESH_LEAD_MS）失败仅 warn；providerOAuthDiscovery 纯静态表无协议改动点；mcp/oauth/provider.ts silent 模式 redirectToAuthorization 抛错；McpClientRuntime.ts:1354-1430 已有 401/403 单次重试+challenge 重试但 silent 抛错后无 step-up 状态机；mcpOAuthResourceMetadataCore.selectAuthScope 为选择制（challenge>metadata>client）非并集。

**P10-02 顺序（四文件，单一 PR）**：①Core：补 Accept/UA 头、body scope 六项+invalid_scope 去 scope 重试一次、organization_id；Result 增 refreshExpiresAtMs、错误带 RFC6749 code 结构化类（先写 jest 用例）；②Service：提前量 4h→5min（window-ms 语义）；写回仅 Math.min 缩短；失败分类 dead-grant（→禁用凭证+提示重登）/瞬时（5min backoff）/403 revoked 进刷新钩子比对被拒 access；③Discovery：默认零改动，tier 感知可拆后续；④providerCompatRegistry：block/402/UsageLimit/AccountPolicy 映射对齐上游 flags。验收：真实链路+单测。

**P10-03 落点（单一 PR）**：①provider.ts silent 模式由"抛错终止"改为可回调出交互授权（状态机入口）；②McpClientRuntime callTool：403 insufficient_scope（_meta["mcp/www_authenticate"] 或 MCPTransportError 尾部 challenge）→persistAuthChallengeHint→reauthorizeMcpServer（单飞）→新连接重试一次，失败透传 403 不 fail-open 不循环；③selectAuthScope→并集化（已授+advertised+challenge），回归 mcpOAuthResourceMetadataCore.test/mcpAuthRetryCore。验收：403 授权成功/失败两夹具+safeStorage 不可用拒绝持久化不落明文。

**PR 组织**：P10-02 与 P10-03 互不依赖可并行；P10-02 先落（Core 纯逻辑易审）。

**与 P9-01 关系**：07b10d5353 即 P10-03 的唯一上游依据，也是 P10-09 四组补丁 D 组——**同一改动只做一次**，落在现行 McpClientRuntime 栈（host 不在主链路）；若后续 P9-01 统一接 host 需将状态机移植至 tool-bridge，登记技术债即可，不构成本次前置依赖。
