# oh-my-pi 优化项搬运清单（第二期）

> 第一期见 [`omp-optimization-checklist.md`](./omp-optimization-checklist.md)（TS 层五轮扫描，A–J 系列）。
> 第二期换打法：用 5 路并行探查攻第一期盲区——**Rust crates / coding-agent 深水目录 / 顶层独立包 / docs 设计文档 / agent+ai 文件级核对**。

## 状态图例

| 标记 | 含义 |
|------|------|
| 🔌 | 已落地核心 + 单测 + **已接线到业务流程** |
| ✅ | 已落地核心 + 单测（业务接线待办） |
| ⏳ | 未落地 |
| ⚪ | 经评估不搬运（附理由） |

> **接线说明**：为避免一次性改动生产链路（IDE Agent 每轮对话）带来崩溃风险，
> 采用「先落核心 + 单测 → 再逐项接线」的两步法。本清单如实标注每项处于哪一步。

---

## 一、Rust crates（`oh-my-pi/crates/`，第一期完全未覆盖）

| 机制 | omp 证据 | yuna 落地 | 状态 |
|------|---------|-----------|------|
| hashline 行锚 + 内容哈希编辑协议 | `pi-edit/src/modes/hashline/types.rs:7-91` | `aiRuntime/ide/chat/tools/hashlineCore.ts` | ✅ |
| seen-lines 溯源 + no-op 守卫 | `pi-edit/src/store.rs:39,106,422-435` | `tools/editStoreCore.ts` | ✅ |
| 模糊匹配阈值阶梯（0.95/0.92/0.8） | `pi-edit/src/fuzzy.rs:16-38` | `tools/fuzzyMatch.ts` | ✅ |
| shell 输出最小化器（30+ filter，≥1000 字符才压） | `pi-shell/src/minimizer/*` | `tools/minimizer/{primitives,plan,filters,engine}.ts` | ✅ |
| 命令结构安全判定（管道/复合/子 shell 不改写） | `pi-shell/src/minimizer/plan.rs:1-64` | `tools/minimizer/plan.ts` | ✅ |
| git 危险命令守卫（stash / reset --hard / 非冲突 checkout） | `pi-shell/src/git/guard.rs:1-88` | `tools/shellGitGuard.ts` | ✅ |
| AST 摘要（折叠函数体 + 按可见行数展开） | `pi-ast/src/summary.rs:11-37` | `tools/astSummary.ts` | ✅ |
| 第 N 行语法块定位 | `pi-ast/src/block.rs:60,78-98` | `tools/astStructure.ts` | ✅ |
| 内容寻址解析缓存（哈希选桶 + 逐字节校验 LRU） | `pi-ast/src/parse_cache.rs:34-84` | `tools/parseCache.ts` | ✅ |
| 有界流式回传（批 1024 / 队列 8 / 10ms 取消轮询） | `pi-natives/src/grep.rs:41-54` | `tools/boundedStream.ts` | ✅ |
| fuzzy 路径查找（子序列打分 + 可取消 + 超时） | `pi-natives/src/fd.rs:1-44` | `tools/fuzzyPath.ts` | ✅ |
| 扫描缓存 + top-N + 心跳取消（TTL 1s / 空结果重扫） | `pi-walker/src/lib.rs:47,1213-1288` | `aiRuntime/ide/chat/fsScanCacheCore.ts` | ✅ |
| 可注入 FS provider + `scheme://` 虚拟路径 | `pi-vfs/src/provider.rs:31-90` | — | ⏳ |
| canonicalize 循环检测（环阈值 20） | `pi-vfs/src/canonicalize.rs:1-37` | — | ⏳ |
| 稳定进程身份（pid + start_time 防复用） | `pi-shell/src/process.rs:19-69` | — | ⏳ |
| 分族离线分词（族→编码映射） | `pi-natives/src/utok/mod.rs:45-68` | — | ⏳ |
| VCS 能力位抽象（`supports(feature)`） | `pi-vcs/src/lib.rs:32-39` | — | ⏳ |
| 流式预览 → stage → 宿主落盘 | `pi-edit/src/session.rs:46-75` | `tools/editStoreCore.ts`（不写盘语义） | ✅ |

---

## 二、coding-agent 深水目录

| 机制 | omp 证据 | yuna 落地 | 状态 |
|------|---------|-----------|------|
| 决策 delta 记忆（evidence 必须是 prompt 字面子串） | `sharpshooter/extract.ts:188,266`；`consolidate.ts:241-295` | `ide/memory/decisionDeltaCore.ts` + `decisionDeltaQueue.ts` | 🔌 |
| 判定答案缓存 + 候选拒绝冷却（401/402/403 冷却 5min） | `judgment/cache.ts:33-66,162-218` | `inference/judgmentAnswerCache.ts` | ✅ |
| 小模型输入预处理（剥 ANSI/XML/围栏、头 2/3 尾 1/3） | `tiny/message-preproc.ts:11-135` | `aiRuntime/core/tinyMessagePreprocess.ts` | ✅ |
|
| 会话 scratch 空间（`local://` 会话级临时目录） | `internal-urls/local-protocol.ts:48-51,239-293` | `ide/chat/localScratchCore.ts` | 🔌 |
| 技能包 SRI + lockfile（sha512 + 未完成解包标记） | `skillshare/manifest.ts:24-30,93-119` | `skills/skillIntegrityCore.ts` | 🔌 |
| 活动索引增量 tail（按字节偏移 + 半行缓冲） | `activity/index.ts:23-46,330-410` | `observability/activityTail.ts` | ✅ |
| 僵尸子代理可发现性（墓碑 `*.jsonl.tombstone`） | `registry/agent-registry.ts:28-42`；`agent-tombstone.ts:1-6` | `ide/chat/subagentTombstoneCore.ts` | 🔌 |
| 生成技能写入加固（白名单 / symlink 拒写 / O_NOFOLLOW） | `autolearn/managed-skills.ts:34-69,117-229` | `skills/SkillInstaller.ts`（部分） | ⏳ |
| 父进程看门狗（父死即 SIGKILL 自身） | `subprocess/parent-watchdog.ts:1-22` | `subprocess/parentWatchdog.ts` | 🔌 |
| 条件规则 TTSR 轻量版（作用域 + condition + repeat 门） | `capability/rule.ts:249-291` | — | ⏳ |
| 轮预算魔法 token（`+500k` / `+500k!`） | `modes/turn-budget.ts:12-31` | — | ⏳ |
| 魔法词 notice（ultrathink / orchestrate） | `modes/magic-keywords.ts:7-107` | — | ⏳ |
| 文档转换链 / 下载缓存读宽限 | `markit/`、`downloads/` | 已有（pandoc / aria2 体系） | ⚪ |

---

## 三、顶层独立包（`oh-my-pi/packages/`）

| 机制 | omp 证据 | yuna 落地 | 状态 |
|------|---------|-----------|------|
| fetch-retry 配额重置抽取（headers 5 类 + body 8 类正则） | `utils/src/fetch-retry.ts:4-29,41-129` | `aiRuntime/core/fetchRetryQuotaCore.ts` + `retryAfterCore.ts` | 🔌 |
| Weibull 分类型记忆衰减（19 类型 k/η） | `mnemopi/src/core/weibull.ts:10-38` | `ide/memory/weibullDecay.ts` | 🔌 |
| 召回 token 预算（按 token 丢尾） | `mnemopi/src/core/polyphonic-recall.ts:56-59` | `ide/memory/recallBudgetCore.ts` | 🔌 |
| 写入可信度分级（veracity / trustTier） | `mnemopi/src/core/beam/store.ts:50-64` | `ide/memory/memoryTrustCore.ts` | 🔌 |
| query intent 检索偏置（按消息类别调 FTS/向量权重） | `mnemopi/src/core/query-intent.ts:20-42` | `ai/tools/repository/knowledgeQueryIntent.ts` | 🔌 |
| 观测口径 + rollup 一致性（TTFT / cache rate） | `stats/README.md:14-22`；`stats/src/rollup.ts:1-66` | `ide/stats/usageRollupCore.ts` | ✅ |
| 活体 version 节流（1s 合并） | `stats/src/live.ts:26` | `ide/stats/liveVersionThrottle.ts` | ✅ |
| 归档自愈（data URL 原子塌缩 + thinking 段清洗） | `snapcompact/src/snapcompact.ts:899-948` | — | ⏳ |
| edit 上下文扩展至唯一（事前歧义消除） | `typescript-edit-benchmark/src/hunks.ts:22-31,189-197` | — | ⏳ |
| TSP 信用窗口 | `wire/src/tsp.ts:21-31` | — | ⏳ |
| snapcompact 整体 / natives / wire / metaharness / omptype | — | 依赖原生光栅化 / Bazel / 私有编排 / zod 全量迁移 | ⚪ |

---

## 四、docs 设计文档

| 机制 | omp 证据 | yuna 落地 | 状态 |
|------|---------|-----------|------|
| compaction 压缩防死循环守卫（重写后须真省空间） | `docs/compaction.md:146-150,219-221` | `ide/chat/compactionGuardCore.ts` | ✅ |
| 非压缩重试策略（`retryRecovery` 标记 + 续跑上限） | `docs/non-compaction-retry-policy.md:68,274,54` | `ide/chat/retryRecoveryCore.ts` | ✅ |
| handoff 侧请求复用主链路缓存（原地交接） | `docs/handoff-generation-pipeline.md:46-90` | `ide/chat/handoffPipelineCore.ts` | ✅ |
| provider 流双看门狗（首事件 + 空闲 300s） | `docs/provider-streaming-internals.md:12,188-201` | `aiRuntime/core/streamIdleIteratorCore.ts` + `streamTerminalGraceCore.ts` | ✅ |
| fs-scan 缓存架构（缓存键含完整 WalkOptions / TTL 1s） | `docs/fs-scan-cache-architecture.md:21-79` | `ide/chat/fsScanCacheCore.ts` | ✅ |
| system prompt 定制（cwd 内容并入唯一尾部块） | `docs/system-prompt-customization.md:14-18` | `ide/chat/systemPromptGovernanceCore.ts` | 🔌 |
| blob artifact 架构（编号 max+1 / 16MiB 上限） | `docs/blob-artifact-architecture.md:63-145` | `ide/chat/artifactOverflowCore.ts` + `commandOutputSpill.ts` | 🔌 |
| tools/todo op 级原子失败 | `docs/tools/todo.md:75-121` | `ide/chat/todoCore.ts` | 🔌 |
| context-files 发现顺序（最近非空 + 命中即停） | `docs/context-files.md:29-32,256-257` | `ide/chat/workspaceContextCore.ts` | 🔌 |
| mcp 运行时生命周期（250ms 启动闸门 + 重连熔断） | `docs/mcp-runtime-lifecycle.md:108-132` | `aiRuntime/mcp/reconnectStormGuardCore.ts`（既有） | ⏳ |
| tools/read（读前 stat 白名单拒 FIFO/设备） | `docs/tools/read.md:103,386` | `ide/chat/readLoopGuardCore.ts` + `ideReadFileCache`（既有） | ⏳ |
| tools/find（IDF 预排 + τ=0.20 + 在飞 16） | `docs/tools/find.md:49-66` | `symbolIndexCore.ts` / `multiSourceSearchCore.ts`（既有） | ⏳ |
| approval-mode（未知工具默认 exec / deny>prompt） | `docs/approval-mode.md:12-14,62,75-79` | `ide/chat/agentApprovalCore.ts`（既有） | ⏳ |
| tools/lsp（pull 失败且无新鲜 publish → 视为服务器失败） | `docs/tools/lsp.md:45,81` | `ide/chat/lspDiagnosticsNoticeCore.ts`（既有） | ⏳ |
| mcp 传输（SSE Last-Event-ID 恢复） | `docs/mcp-protocol-transports.md:99,139,159` | `aiRuntime/mcp/`（既有） | ⏳ |
| bash-tool-runtime（timeout clamp 回显请求值/生效值） | `docs/bash-tool-runtime.md:89,114-120` | `ide/chat/shellCommandCore.ts`（既有） | ⏳ |

---

## 五、packages/agent + packages/ai（第一期「已收敛」声明不成立的区域）

> 核对结论：第一期 §5 只显式引用了这两包约 1.9% 的文件，实际未覆盖「省 token / 防 400 / 防重复生成」这一层。

| 机制 | omp 证据 | yuna 落地 | 状态 |
|------|---------|-----------|------|
| output-budget（`max_tokens` 拟到窗口 − prompt − 头寸） | `agent/src/output-budget.ts:31-59,70` | `aiRuntime/core/outputBudgetCore.ts` | ✅ |
| sent-tool-definitions（保持工具定义字节稳定以护前缀缓存） | `agent/src/sent-tool-definitions.ts:21` | `aiRuntime/core/sentToolDefinitionsCore.ts` | ✅ |
| replay-policy（剔除 refusal/sensitive 的 assistant 回放） | `agent/src/replay-policy.ts:11` | `aiRuntime/core/replayPolicyCore.ts` | ✅ |
| deterministic-id（sha256 前缀形状化 UUID） | `ai/src/utils/deterministic-id.ts:1-20` | `aiRuntime/core/deterministicIdCore.ts` | ✅ |
| image-tokens（按 catalog 图片规则计价） | `agent/src/image-tokens.ts:1-77` | `aiRuntime/core/imageTokensCore.ts`（接入 `contextCompressor` 图片计价） | 🔌 |
| empty-completion 重试（预输出事件缓冲 + 有意义事件判定） | `ai/src/utils/empty-completion-retry.ts` | `aiRuntime/core/emptyCompletionRetryCore.ts` | ✅ |
| thinking 死循环检测（后缀环 / 近重复 / 停滞 / 摘要头 runaway） | `ai/src/utils/thinking-loop.ts:1-601` | `aiRuntime/core/thinkingLoopCore.ts` + `thinkingLoopDetectorCore.ts` | ✅ |
| Gemini 摘要头 runaway | 同上 | `aiRuntime/core/geminiHeaderRunCore.ts` | ✅ |
| append-only-context（稳定前缀 + 追加日志 + 最长稳定前缀差分） | `agent/src/append-only-context.ts:240,417` | — | ⏳ |
| speculative-execution（执行指纹 + 依赖 DAG + committed 门） | `agent/src/speculative-execution.ts`（962 行） | — | ⏳ |
| compaction/pruning CacheLookback（不越 provider 回看窗口） | `agent/src/compaction/pruning.ts`（688 行） | — | ⏳ |
| tokenizer（字节上界预筛 + 消息级 memo + 版本失效） | `agent/src/tokenizer.ts:52,208` | — | ⏳ |
| transcript-tokens（usage 锚点资格 + `newestPrunedAt` 失效） | `agent/src/compaction/transcript-tokens.ts` | — | ⏳ |
| run-collector（`toolsUnused` = 可用集 − 调用集覆盖 rollup） | `agent/src/run-collector.ts`（632 行） | — | ⏳ |
| soft tool requirement 提醒 → `toolChoice` 强制升级 | `agent-loop.ts:129,1611` | — | ⏳ |
| compaction/shake（块级外科削减） | `agent/src/compaction/shake.ts`（470 行） | — | ⏳ |
| DSML/Harmony 泄漏清洗与纠正回路 | `ai/src/utils/{dsml-leak,harmony-leak,stream-markup-healing,leaked-thinking-stream}.ts` | 部分（`deepseekDsmlParserFeature` 仅解析侧） | ⏳ |
| strict tool schema 校验族（`utils/schema/` 21 文件） | `ai/src/utils/schema/*` | — | ⏳ |
| 断流就地续跑（保留已完成 toolCall + 瞬态轮改判 toolUse） | `agent-loop.ts:2591,2618` | `ide/chat/streamSalvageCore.ts`（策略分歧：仅直执行只读） | ⚪（待定） |
| providers / dialect / usage / registry / auth 适配面 | `ai/src/{providers,dialect,usage,registry,auth}/*` | yuna 自有网关形态 | ⚪ |

---

## 六、注意事项

1. **不少核心模块目前是「已落地 + 有单测但未接线」**（标 ✅）。按项目规则「严禁孤儿功能」，
   这些需要在后续批次逐项接入业务流程；接入必须**逐项 + 单测 + CDP 验证**，避免一次性改动
   生产对话链路导致崩溃。
2. 本清单的 omp 路径/行号来自并行探查，**引用前建议二次核实**。
3. 第二期与第一期无重叠：第一期 A–J 系列条目均不在本表。
