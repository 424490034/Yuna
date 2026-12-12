# 第十二轮证据 - 01 Agent 核心与会话运行时（T01）

> 上游：`D:\code\oh-my-pi`（main，HEAD `ec6b512c22` = v19.5.1+34）
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS，分支 `vite`），本轨只读，未运行 build/test，未改动源码
> 分析区间：上游 `2c974c4c29..HEAD`；交付目标版本 **v19.5.1**（tag `1260b67459`）。`v19.5.1` 之后的 34 个提交中，仅 `fce529fb54`、`78f282f959`（模型切换立即生效 + 下一轮前压缩）与本轨主题同源且无争议，单独标注「未发版」
> 本轨范围：`packages/agent/**`（compaction/shake 归 T07，本轨只登记 agent-loop/agent/pause/types 的接线变化）；`coding-agent/src/session/**`（`compaction*`、`mnemopi` 归 T07）；`thread/**`、`task/**`、`modes/**`、`atoms/**`、`config/**`、`spotlight/**`

---

## 1. 变更概览

| 子域 | 变更文件数 | 关键提交 SHA | 一句话 |
|---|---|---|---|
| `packages/agent` 核心 | 34 | `f972b51d69`、`85bbc2ac3e`、`eb3b61c1ba`、`0425748b00`、`d76f25931e`、`3bfd36fa84`、`ed93236f4a` | 一批工具调用按 effect 依赖并行执行；watchdog 超时保留已流出文本；loop guard 成为唯一循环恢复层；拒答有界重试与外模型 reasoning 不外泄；转轮末连续标记驱动 fallback 回切；工具结果/文本脱敏与私有执行参数 |
| `session/**`（非 compaction） | 121 | `87f82365f5`、`7c9020b7cb`、`cdd6f0de72`、`5cab7d8349`、`3bfd36fa84`、`b2433bd640`、`a7fd868d39`、`83e5933da0` | 冷历史落盘释放内存、会话加载分窗；统一 in-place rewind/branch/tree 与会话树；fallback 回切；rollover 保留发起请求；daemon 会话租约与在线项目迁移；RPC 结算语义 |
| `thread/**` | 20 | `b21bae3d38`、`4d8a0e0ded`、`c1bd7059c0`、`a0ddaae184` | worker 侧异步任务协议扩展（backgroundJobs / passive / delivery settled）、会话存储继承、镜像发布 |
| `task/**` | 20 | `f4eaaf626a`、`1f1145e4d4`、`86d5d7564c`、`ecd69c8ab7`、`79e6adb66e`、`2847f53b50`、`e440107609`、`f2a53d5794` | yield 提醒梯度抽成共享驱动；增量节可替换完整结果；被动任务不顶替 yield；明确停止后不再提醒；workpool 批次自校验；按模型 effort 上限；子代理 skills/MCP 边界 |
| `modes/**` | 86 | `f3f7656df2`、`377b7033f3`、`52fc4efaaf`、`cdd6f0de72`、`3ecbec1816`、`fce529fb54`、`78f282f959`、`83e5933da0` | Esc 撤回未产出轮；重试中 Esc 走确认；空 Enter 重复不再打断；rewind 项级选择；模型切换立即生效；RPC 结算与 advisor catchup |
| `atoms/**` | 8 | `ed93236f4a` | 结构化 RichText 原子（图片/视频/粘贴/模型/技能/提及/密钥）解析、格式化、序列化与 wire 引用 |
| `config/**` | 20 | `246aaec28e`、`6bfa6424d0`、`cfc5049394` | 会话级采样覆盖；缓存预热按目录声明刷新；显式 session id（model-registry 主体与 provider 相关，另有 T04 轨） |
| `spotlight/**` | 13 | `e35eff77ee`、`913fe0c433`、`059ba32180`、`56fd5d1faa` | 跨进程共享访问判定、避免客户端切分、zstd 压缩、增量 seen 同步 |

> 注：`packages/agent/src/compaction/**`、`session/compaction/**`、`mnemopi`、`config/model-*` 的主体分别归 T07/T04，本文件只在「破坏性变更/依赖」中登记接口影响。

---

## 2. P0 表（协议/正确性/安全/交付破坏性）

| ID | 项 | 上游落点 | 下游现状 | 搬运建议 |
|---|---|---|---|---|
| A-1 | 同一消息的多工具调用并行执行，且按 effect 依赖排序（读等前序写/命令、bash 等前序写、同文件编辑串行、末次编辑最后刷 LSP） | `packages/agent/src/agent-loop.ts`（`executeToolCalls`/`EarlierToolCall`/`earlierSettled`）、`packages/agent/src/types.ts`（`ToolEffect`、`effect?`）、`packages/ai/src/tool-effects.ts`（`effectWaitsFor`）；`f972b51d69` | **部分/缺失**：下游由 AI SDK 执行工具，`src/main/utils/aiRuntime/ide/chat/chatHistoryReplayCore.ts:263` 已确认「AI SDK 对并行工具调用按完成序回填 tool-result」，但无 `ToolEffect`/`earlierSettled` 概念（全仓 grep 无 `effectWaitsFor/earlierSettled/ToolEffect`），同批读可能在写落盘前执行、同文件多写无串行保证 | 在工具元数据上补 `effect`（read/write/exec/edit 及目标路径），用前置依赖栅栏包装 `execute`：读等前序写与命令、写等前序命令、同文件写串行、末次编辑最后收口；无法声明 effect 的工具默认串行。不要试图逐行移植 agent-loop，按 AI SDK 的 execute 钩子实现等价语义 |
| A-2 | 自动重试 saga 的可取消收口：取消标记贯穿等待/在途请求/排队续跑，续跑被丢弃时也关闭 saga（否则 retry 指示器与 `prompt()` 永久挂起） | `session/turn-recovery.ts` `#retryCancelRequested`/`#retryContinuation`/`#armRetryWait`/`#endCancelledRetry`/`finishAbortedRetry`/`onSkip`（`fbce40a8bf`、`64a4a28e7c`、`47f78fee44` 协同） | **缺失**：`ide/chat/retryRecoveryCore.ts` 只有重试计划/流停预算，无 saga 生命周期；`autoRetryGateCore.ts:51 shouldAutoRetryTurn` 仅判定是否重试；无「取消后续跑丢弃仍需收口」路径 | 在 `ideChatService` 的重试编排上引入等价不变式：取消标记后不得再发下一次尝试；为排队的继续执行加身份号与 `onSkip` 收口；会话 abort 后等待已结束 saga 发布结果再允许下一次 prompt；配 jest「取消→无卡死指示器→下一次 prompt 可发」 |
| A-3 | `reasoning_extraction` 拒答的有界重试与外模型 reasoning 不外泄：同模型重采样一次 → 配置 fallback 不可用时单次降 effort → 终态提示本地 handoff；删除 foreign-reasoning 迁移与模型可见归档 reasoning | `session/turn-recovery.ts`（`#reasoningRefusalRetriedModel`、`firstRequestEffort`、terminalError 提示）、`session/settings.ts`（删 `relocateForeignReasoning`）、`session/transcript-view.ts`（`withoutThinkingDetail`/`PUBLIC_TRANSCRIPT_KINDS`）、`packages/ai/src/dialect/demotion.ts`（删除）；`0425748b00` | **部分**：`ide/session/providerRefusalCore.ts` 已能分类 `reasoning_extraction`，`providerRefusalRecordCore.ts` 有落盘类型；但无「同模型重采样一次 / 单次降 effort / 终态 handoff 提示」，也未确认历史/归档视图剔除归档 reasoning | 按 ADR 形态实现三段式：首拒同模型重采样一次；再拒且无可用 fallback 时仅本轮首请求降到 effort 下限；仍拒则终态文案带本地 handoff 提示。同步审查 `sessionArchiveTranscript*`/`chatHistoryReplayCore`，确保归档 reasoning 不进入模型请求 |

---

## 3. P1 表（高价值能力/性能）

| ID | 项 | 上游落点 | 下游现状 | 搬运建议 |
|---|---|---|---|---|
| B-1 | 流 watchdog 超时后保留已流出文本/已完成的工具调用，丢弃未完成调用 | `packages/agent/src/agent-loop.ts`（`timedOutAfterOutput`、`retainCompletedToolCalls`）；`85bbc2ac3e` | **部分**：`ideChatService.ts:26588/27095/27453` 有 `canContinueStreamStall` 续写预算，但未见「超时以空 error 收尾时用最后一帧快照回填内容」逻辑 | 在流超时/网关空错误路径取最后一次流式快照作为内容，已完成工具调用保留、未完成丢弃，再交给续写/重试；jest：超时保留文本、未完成调用不产生 tool_result、续写后输出完整 |
| B-2 | 轮末 `continuesTurn` 在工具循环中途的下一次请求前恢复 primary 模型（含 advisor） | `packages/agent/src/agent-loop.ts`（`continuesTurn`）、`session/agent-session.ts`、`session/turn-recovery.ts`（回切前重检上下文适配）；`3bfd36fa84` | **缺失**：下游无 fallback-primary 冷却回切机制（grep `restoreRetryFallbackPrimary/cooldown-expiry` 无命中），长时间工具循环会一直停留在 fallback | 在轮末钩子区分「新轮」与「同轮续跑」；仅工具批进入新轮时执行回切，且在 mid-run 上下文维护之前；重试 saga 打开、用户显式选模型、abort 均让位于原状态；advisor 同边界处理 |
| B-3 | 拒答后单次请求级降 effort（不改进程/会话配置），`AgentContinueOptions.firstRequestEffort` 语义只在仍指向该模型且上下文尾未变时生效 | `packages/agent/src/agent.ts`（`AgentContinueOptions`、`retryTail`、`getReasoning` 覆写）；`session/turn-recovery.ts`；`0425748b00` | **缺失**：下游仅按 `autoThinkingCore` 档位与请求参数设置 effort，无「一次性首请求覆写」通道 | 在请求构造层加「仅首请求 effort 覆写」选项：校验目标模型一致、尾消息未变、`disableReasoning` 为假后写入本次请求；请求发出即清除，下一轮回原级别 |
| B-4 | 模型切换立即生效；目标窗口装不下时不再先压缩，改由下一轮前 deferred 压缩（spotlight→shake），低于 idle 阈值但目标阈值会压缩时也走该通道；取消压缩不撤销切换 | `modes/controllers/selector-controller.ts`、`session/agent-session.ts`（删 `switchOverrunsNativeCompaction`）、`session/session-maintenance.ts`、`session/compaction/idle-gate.ts`（`compactionTriggerTokens`）；`fce529fb54`、`78f282f959`（**未发版**） | **部分**：下游模型按轮解析（`ideChatService.ts:22495` 附近），切换天然在轮边界生效；但无「切换后下一轮前的前缀无关压缩通道」，也无 idle/冷恢复压缩门（`idle-gate` 无对应物） | 与 T07 协同：本轮只搬「切换立即生效 + 下一轮前检查 + 取消不撤销切换」，压缩方法选择归 T07。jest：超窗切换不发压缩请求即换模、下一轮前触发 spotlight/shake、取消压缩后模型保持目标 |
| B-5 | 统一 rewind/branch/tree 为同一 in-place move：rewind 留在当前会话文件（原路保留为 branch），notice 行可被选中/分叉，项级（消息/思考/回复/工具调用）切割并以拷贝分支，fork 家族树展示分叉计数 | `session/agent-session.ts`（`navigateTree`/`#resolveCutLeaf`/`#appendCutCopy`）、`session/conversation-tree.ts`、`modes/controllers/selector-controller.ts`；`cdd6f0de72`、`1b3505864a`、`5cab7d8349`、`3ecbec1816`、`6d49659f2f` | **部分**：`ide/chat/rewindCore.ts:53 planRewind` 只做 entry 级锚点/重挂，`ide/session/branchTreeCore.ts` 只有分支摘要与文件操作索引，`forkSessionCore.ts:141` 守卫已允许 custom_message；无会话树（split/leaf）、无项级切割、无分叉计数、无 notice 落点选择 | 先补纯函数：会话树构建（split 按用户轮吸附、leaf 记录 keys/first/latest）、项级切割（保留选中项及其工具结果，后续内容留在旧分支、选中消息拷贝为分支）；再在 rewind 主机接「运行中先停、分支摘要提示、ask 表单可重答、编辑器回填选中草稿」；jest：notice 处 fork、项级 rewind、分支计数、原文件内停留 |
| B-6 | Esc 在模型尚无任何输出（无文本/思考/工具调用）时撤回该轮：prompt（含图片）回到编辑器、分支移除用户 entry、避免重复发送；一旦有 reasoning/输出则按普通停止 | `modes/controllers/input-controller.ts`、`modes/interactive-mode.ts`、`modes/controllers/selector-controller.ts`；`f3f7656df2` | **缺失**：grep `withdrawTurn/restoreUnstarted/withdraw` 无命中；下游 Esc 停止语义只在有运行轮时生效 | 在下游 composer/停止路径加「未产出判定」：无 assistant 内容、仅用户 entry 时，回退分支 + 回填草稿（含图片/富文本），先归还排队 steer/follow-up；jest：撤回无空 interrupted 回复、重发不重复、已有 reasoning 时行为不变 |
| B-7 | TTSR 工具调用规则的声明式交付：规则被工具调用与散文同时命中只交付一次；声明在轮末释放，失败轮重试仍可交付；被中断的规则不重复进入同消息提醒；后台桥接单元保留自身桶 | `session/ttsr-coordinator.ts`（`#bridgedToolCalls`、`#dropLoopToolBuckets`、`#addPerToolInjections` 去掉 markInjected）；`3853670c5a`、`c1adc1ecbd`、`d4a49965d5`、`146d57d27b`、`4eea4d45a04`、`a95c141cb0`、`4be04f0314` | **缺失**：下游 `ide/chat/streamRules/ttsrStreamCoordinator.ts` 只有流式命中/纠偏，无 per-tool-call 声明桶、无散文与工具去重、无重试再交付 | 在 TTSR 协调器补「工具调用桶」：匹配即暂存、交付时才记重复记忆；轮末（非下一消息开始）释放未交付桶；散文路径命中时从桶中剔除同名规则；桥接单元单独登记、不随轮级清理 |
| B-8 | yield 提醒梯度共享化与结果正确性：`yield-driver.ts` 统一子代理与 `--output-schema` 的提醒/结束规则；完成后再来的增量节可替换上次完整结果；仅被动（observe-only）任务结果不顶替 yield；明确停止（Esc/ctx.abort/父级 kill）后不再发提醒轮 | `task/yield-driver.ts`（新）、`task/yield-sections.ts`、`task/executor.ts`、`task/index.ts`；`f4eaaf626a`、`1f1145e4d4`、`169a474b88`、`be4c51928d`、`86d5d7564c`、`ecd69c8ab7`、`be502949a8`、`eee639f6b9` | **部分**：下游 `ide/chat/subagentSchemaCore.ts:121` 有 schema 校验，`subagentOutputCore.ts` 有输出整合；无共享提醒梯度、无「增量节替换完整结果」、无被动任务不顶替判定、无明确停止豁免 | 抽出下游等价 `yieldDriven` 纯函数：`endsRunOnYield`、`supersedesYield`、`endedByDeliberateStop`、`remindUntilYield`；让执行器与 headless 共用；jest：完整结果后被增量节替换、被动任务结果不顶替、Esc 后零提醒、schema 非法有界重试 |
| B-9 | 任务 effort 上限改为按模型：`task.maxEffortByModel`（模型模式→effort，取较长匹配）与 `taskEffortCeiling(settings)` 函数；`TurnRecoveryHost.thinkingLevelCeiling` 改为 `(model) => Effort` 语义 | `task/settings.ts`（`cfgTaskMaxEffortByModel`、`taskEffortCeiling`）、`session/turn-recovery.ts` 多处、`thinking/levels.ts`（`assertModelFitsTaskEffortCeiling`）；`2847f53b50`、`038800ea3b` | **部分**：下游有 `subagentRequestBudgetCore`/`subagentBudgetCore` 与子代理模型配置，但无「按模型 effort 上限」与「fallback 候选按自身 ceiling 过滤」；`subagentWorkerModelCore.ts` 侧未见 ceiling 函数 | 在子代理模型解析处引入以 `provider/id` 模式匹配的 effort ceiling；回切/重试候选按候选自身 ceiling 校验（不得把低于地板的上限「抬」过界）；复活时保留 spawn 期上限标记 |
| B-10 | 冷历史内存回收 + 大会话加载性能：压缩/分支外内容移到会话旁 unlinked spill，读时回填、整体序列化与 persistCopy 不常驻；JSONL 按换行对齐分窗解析并在窗间让出事件循环；流式读按打开时大小停止、起始 64KiB 后倍增 | `session/cold-store.ts`（新）、`session/session-manager.ts`（`#stowColdEntries`/`getModelBranchView`）、`session/session-loader.ts`；`87f82365f5`、`7c9020b7cb`、`c3366b2c91`、`aa8342b843` | **部分**：下游 `ide/session/sessionLoaderCore.ts:17` 已用 `createReadStream` 流式读取并有游标分页，但无 cold spill；JSONL 解析未见「分窗让出」 | 优先搬 cold-store：压掉的 entry 内容/详情/provider payload 落 spill，字段读取惰性回填，重写保持字节一致；加载路径已流式，可只补「分窗 + 每窗让出」避免长任务卡顿。埋点：146MB 会话加载内存与首页可交互时间 |
| B-11 | 子代理复活边界：按 spawn 时的 skills 允许清单固定技能集（含 hidden）、`task.agentMcp`/`mcp:` frontmatter 限定 MCP 服务器、继承父会话自定义存储与 `backgroundLifecycle/timedPromotion` | `task/persisted-revive.ts`（`narrowedSkills`、`scopeMCPManager`、`sessionStorage`）、`task/settings.ts`（`cfgTaskAgentMcp`）；`e440107609`、`f2a53d5794`、`1541f0deef`、`a0ddaae184` | **部分**：下游 agents 配置有 `mcps` 列表与 `subagentPersistence` 迁移，`agentRegistryCore.ts` 有 parked/revive 与 sessionFile；无「按 spawn 清单固定技能」「MCP 作用域复用」与父存储继承校验 | 复活路径按持久化清单过滤技能（删除的丢弃、hidden 保持不列出）；MCP 按清单裁剪并复用进程管理器；复活校验 `agentTranscriptStorage` 与目标 backend 一致，否则按仅历史处理 |
| B-12 | 被动后台任务语义与唤醒源收口：`holdsRun`/`holdsOwnerRun`、`task.pendingJobs`（handoff/block）、交付 settled 通知，避免「无来源仍等待后台工作」；headless `--wait-async` 有界等待 | `packages/coding-agent/src/async/job-manager.ts`、`session/agent-session.ts`（`#closePassiveDeliveries`、`waitForQueueDrain`）、`task/settings.ts`（`cfgTaskPendingJobs`）；`b21bae3d38`、`4d8a0e0ded`、`7006d63914` | **部分**：`ide/chat/asyncJobManagerCore.ts:358` 有按线程 `pendingDeliveries` 队列与 `onSettle`，`ideChatService` 有 subagent 完成投递；无 hold run 概念、无交付 settled 通知、无任务结束后的被动任务交接策略 | 给任务加 `holdsRun`（被动=不持有）；新增 `onDeliverySettled`（投递完成/丢弃/重试入队）驱动会话重算唤醒源；补 `pendingJobs: handoff|block`（handoff 把正在跑的 shell 任务转交父级）；jest：最后一条来源结束后挂起轮立即结束、观察型任务不阻塞 |
| B-13 | 命名密钥与结构化 RichText 原子：粘贴凭据转 `@s:` 命名/会话级密钥芯片，落库用系统钥匙串密文，`secrets.enabled` auto/on/off，仅工具执行见明文；字符串标记替换为结构化 atom（image/video/paste/model/skill/mention/secret），模型侧投影为 `<IMG|…>` 定义 + `$$<TAG><N>$$` 引用 | `atoms/{parse,format,transform,session-refs,wire-reference,clipboard,legacy}.ts`、`packages/agent/src/agent-loop.ts`（`prepareToolExecutionArguments`/`transformToolResult`/`sanitizeToolText`）、`session/agent-session.ts`（`registerNamedSecret`/`authorizeSecrets`）；`ed93236f4a` | **部分**：下游有独立密钥脱敏/占位符（`core/secrets/*`、`ide/chat/secrets*`）与工具输出脱敏，但全仓 grep 无 `RichTextPart/RichTextAtom`；无结构化 atom 管线与模型侧引用投影 | 先定 wire 契约（atom 种类、标签、引用语法）再分两步：core 侧先落「工具参数解密 + 结果脱敏」；UI/持久化侧再接 atom 芯片与恢复。属跨 T10/T02 的大特性，建议独立排期 |

---

## 4. P2 / P3 / N-A 表

| ID | 等级 | 项 | 上游落点 | 下游现状 | 建议 |
|---|---|---|---|---|---|
| C-1 | P2 | 显式会话 id：`--session-id <uuid>` 与 RPC `new_session/open_session/switch_session` 的 `sessionId`；非法/重复/被租用前置拒绝 | `session/session-manager.ts`（`assertSessionIdAvailable`）、`session/session-listing.ts`、`modes/rpc/wire/commands.ts`；`cfc5049394` | 缺失（仅有 PTY 侧 `invalid-session-id`） | 若产品需要可复现/外部指定的会话 id 再搬；先补校验（小写 UUID、未被文件占用、未被租约占用） |
| C-2 | P2 | 扩展 API 破坏：`SessionModeState.plan` 去掉 `paused`；`/plan` 单次退出恢复工具与模型、不批准草稿；旧档中的 paused 计划按 inactive 读 | `modes/interactive-mode.ts`、`extensibility/extensions/types.ts`、`ui/status/*`；`461a95d398` | 下游 `ircBridgeCore.ts:53 planModeEnabled()` 已是布尔语义，**基本对齐** | 只需核对自有扩展/宿主 API 是否有 plan paused 概念；有则按 inactive 迁移 |
| C-3 | P2 | 批准计划并压缩时使用「continue with」选定模型（即使计划未用专门 plan 模型） | `session/agent-session.ts`、`session/compaction/*`；`22392` | 部分：`planModelTransitionCore.ts` 只管进入/退出 plan 的模型切换与回退 | 与 T07 协同：plan 审批压缩的模型选择改为「continue with」目标 |
| C-4 | P2 | 会话级采样覆盖 `/sampling temperature|top_p|top_k`，随会话恢复；provider 不支持则省略参数 | `session/agent-session.ts`（`setSamplingOverride`/`#restoreSamplingOverrides`）、`session/session-manager.ts`；`246aaec28e` | 缺失（下游按模型参数静态配置） | 需要时再加；provider 侧参数裁剪属 T05 |
| C-5 | P2 | `task.maxIdleAgents`（默认 16，0 不限制）：超出后最久空闲的已完成子代理立即落盘停驻、消息时复活；`task.peerMessaging` 开关对等消息 | `task/settings.ts`、`task/index.ts`；`3308f53110`、`1eac58bdcd` | 部分：`agentRegistryCore.ts` 有 parked/revive，`ircBusCore.ts` 有 reviving 投递；无数量上限与运行期裁剪、无对等消息开关 | 在 registry 上补「空闲队列 + 上限」，停驻复用现有 park；peerMessaging 作为开关裁剪 peer roster |
| C-6 | P2 | workpool 批次按自身 items 校验恢复（修复第二批起 `schema_violation: missing required fields` 误报） | `task/workpool.ts`、`task/restore.ts`；`79e6adb66e` | 缺失（下游 workpool 语义不同） | 若实现 workpool 恢复，校验必须绑定本批 items，而非首批模板 |
| C-7 | P2 | 准备阶段耗时日志：每个模型请求记录 syncContext/transformContext/convertToLlm/…/requestSetup 阶段与结果（sent/aborted/gated/failed），1s 起 warn | `packages/agent/src/agent-loop.ts`（`RequestPreparation`）、`packages/utils/src/laps.ts`；`70cc0dec40` | 缺失（下游 `requestContext.ts`/`ideChatService` 有零散日志） | 观察性能回归时再加；注意日志脱敏（复用 `sanitizeToolText`） |
| C-8 | P2 | 连接线/请求追踪：主会话请求的 headers/逐帧/提供商重试/最长静默与 stall 重启可视化 | `session/request-trace.ts`（新）、`modes/controllers/*`、`33f7a57cdb`、`ecb68eb148` | 部分：下游有流超时 watchdog 与运行事件日志，无请求级 trace 实体 | 属 UI/诊断轨（T10）优先；core 只需暴露 hook |
| C-9 | P2 | 状态栏 `cache_hit` 只统计主代理自最近压缩/重置后的 assistant 轮，排除辅助与子代理调用；`cache` 变冷即使无 time 段 | `session/session-manager.ts`（`assistantCacheUsage`）、`modes/interactive/status-line.ts`；`42af5c2d8f`、`ec509211f1` | 部分：下游有 `anthropicCache` 与 stats | 归 T10 统计口径；本轨只需保证 `assistantCacheUsage` 口径可查询 |
| C-10 | P2 | OTel：`TRACEPARENT` 环境上下文作为父 span；请求级 run 自报 telemetry | `packages/agent/src/telemetry.ts`、`5cf6ce03b0`、`eb3b61c1ba` | 部分：`aiRuntime/observability/traceCore` 有自有成本追踪 | 按需对齐父 span 语义，不与自有 trace 冲突 |
| C-11 | P2 | Spotlight：跨进程共享账号访问判定（成功缓存至登录过期、拒绝 6 小时）、避免客户端切分长行、zstd 压缩请求、seen 键增量同步 | `spotlight/access.ts`、`spotlight/scorer.ts`、`spotlight/client.ts`；`e35eff77ee`、`913fe0c433`、`059ba32180`、`56fd5d1faa` | 部分：下游 `ide/spotlight/*` 有意图/段落/策略/打分核心 | 视压缩效果排期；共享访问判定建议先做（避免重复探测与 429） |
| C-12 | P2 | 会话 UI 拆除时序与 widget 生命周期：`newSession` 提交点拆旧 UI，resetMainRun 复用；扩展 widget/终端输入按会话作用域 | `modes/interactive-mode.ts`、`session/agent-session.ts`；`6740e971f0`、`3b079a2ed3`、`58116f4529` | 部分：下游 IDE 窗口/线程生命周期由 Electron 宿主管理 | 把「会话切换提交点后再拆 UI」的语义映射到下游线程切换流程，避免旧会话事件串台 |
| C-13 | P2 | 缓存预热改为按目录声明刷新（Anthropic prewarm / Bedrock Converse replay，其余过期），5 分钟默认寿命，keepalive 默认开启 | `packages/catalog/src/compat/prompt-cache-refresh.ts`、`session/prompt-cache-status.ts`；`6bfa6424d0` | 部分：下游有 `anthropicCache` 与 keepalive 类逻辑 | 归缓存/provider 轨（T04/T05）主导；本轨登记会话状态字段 `expiresAt` 需求 |
| C-14 | P3 | `--output-schema`：headless 严格/宽松校验、退出码 4、与 task yield 共用提醒梯度 | `cli/output-schema.ts`、`modes/print-mode.ts`、`task/yield-driver.ts`；`9807c246d9` 等 | 缺失（下游 headless 走自有 HTTP 流程） | 若下游需要 CLI 批处理能力再评估；提醒梯度部分已并入 B-8 |
| C-15 | P3 | 子代理完成估算暴露到异步任务快照；查看子代理时展示其共享上下文 | `async/job-manager.ts`、`task/*`；`59d594030b`、`6977185a1f` | 缺失/部分 | 属 UI 增强，延后 |
| C-16 | P3 | 步骤摘要（`display.stepSummaries`，tiny 模型）、`/debug` 覆盖所有活跃子代理/advisor | `session/side-request.ts`、`modes/*`、`69909496ea` | 部分：下游有 tiny 路由与 debug bundle | 延后 |
| N-1 | N-A | RPC 模式与 wire 协议（`modes/rpc/**`：`session_settled`、`advisor_catchup_*`、`select.approval`、`btw.inject`、`BashResult.backgroundJobs`、`continueShortcuts`、`tokensMissing*`） | `modes/rpc/**`；`83e5933da0`、`676fc5fc3c` 等 | 下游无 RPC 模式（HTTP/IPC 自有协议） | 只吸收语义：切会话期间禁止报告「已结算」；busy 报告必须有对应结算；审批选择带 `approval` 标记。协议字段不搬 |
| N-2 | N-A | ACP 服务端（`modes/acp/**`：失败 prompt 携带 provider 错误、取消时关闭工具卡、计划模式重开恢复计划前模型） | `modes/acp/acp-agent.ts`；`18fa09cc8f` 等 | 下游是 ACP 客户端而非服务端 | 只对齐「计划模式重开恢复计划前模型/effort」到自有 plan transition |
| N-3 | N-A | TUI/终端视图（`ui/**`、`modes/interactive/**`、`modes/view-model/**`、tern 卡片、状态栏视觉） | 多处 | 下游为 React UI | 视觉语义交 T10；本轨只取行为不变式 |
| N-4 | N-A | 压缩与记忆（`packages/agent/src/compaction/**`、`session/compaction/**`、`shake`、`mnemopi`、idle 压缩默认开启） | 大量 | 归 T07 | 本轨仅登记「模型切换压缩通道」「cold-resume 触发」与 T07 的接口耦合 |
| N-5 | N-A | 项目迁移/租约（`live-project-move`、`move-control`、`project-move-broker`、`lease-client/worker`、`daemon/modules/session-leases`、`session-storage` 去 sidecar） | `session/*`、`daemon/*`；`a7fd868d39` | 下游无同构 daemon 会话租约 | 归基础设施轨（T08）；本轨只登记 `pause.hold()` 语义（见「破坏性变更」） |

---

## 5. 破坏性变更 / 协议 / 依赖

1. **`TurnRecoveryHost.thinkingLevelCeiling` 签名变更**：`(): Effort | undefined` → `(model: Model): Effort | undefined`。所有 fallback/恢复候选必须按候选模型自身 ceiling 判定，不能共用会话级一个值。下游若有等价 host，需同步改签名并逐候选传入。
2. **`AgentContinueOptions` 扩展**：`continue(signal, { queuedOnly, firstRequestEffort? })`；`firstRequestEffort = { model, effort }` 只在「仍是该模型 + 上下文尾未变」时对首请求生效一次。会话层 `scheduleAgentContinue` 需透传。
3. **`AgentToolCallingOptions` 新增**：`prepareToolExecutionArguments`（仅执行可见的私有参数，如解密后的密钥）、`transformToolResult`、`sanitizeToolText`。录制的工具参数必须保持脱敏形态。
4. **工具调度模型替换**：共享/独占调度删除，改为「批次内全部启动 + `EarlierToolCall.effect` + `earlierSettled`」；`packages/ai` 新增 `ToolEffect`/`effectWaitsFor`，Cursor exec 帧按 effect 排序，`mcpEffect` 替代 `mcpConcurrency`。内置工具必须声明 effect 与目标路径，否则不安全。
5. **投机执行裁剪**：删除 `admitFinalized/admit/claim/commit` 等 finalized-call 投机通道，只保留 task 工具的 stream-session 启动。下游若有同名投机接口可删除。
6. **`onTurnEnd` 事件新增 `continuesTurn`**：为真表示下一次请求仍是同轮（pause_turn、输出上限续写、软工具强制调用、泄漏工具调用补推）。下游轮末钩子必须据此区分「新轮」与「续跑」。
7. **子代理配置/任务设置**：新增 `task.agentMcp`、`task.maxEffortByModel`、`task.maxIdleAgents`、`task.pendingJobs`、`task.peerMessaging`、`task.agentCacheRetentionOverrides`；`task.maxEffort` 语义扩展为「可为模型模式表」。`task.pendingJobs` 默认 `handoff`。bash `async` 参数移除（`cmd &` 被动任务，属 T04）。
8. **RichText atom 协议**：持久化用户消息与 RPC `RestoredQueuedMessage.richText` 从字符串标记改为结构化 atom；模型侧投影为定义块 + `$$<TAG><N>$$` 引用。任何解析持久化用户消息的下游模块都要兼容旧标记。
9. **`secrets.enabled` 变为 auto/on/off**；`relocateForeignReasoning` 设置删除；归档/诊断视图默认不向模型暴露 reasoning。
10. **会话存储**：session 文件写入改为 daemon 租约（`lease-client`/`lease-worker`），删除 per-session ownership/publish sidecar；`SessionManager` 新增 `assertSessionIdAvailable`、`takeSessionClaim/commitSessionClaim/restoreSessionClaim/giveUpSessionClaim`、`freezeProjectJournal/thawProjectJournal`。
11. **`AgentPauseGate` 语义**：新增与用户 `/pause` 独立的 `hold()`（返回 release），用于迁移 journal 等宿主操作；`pause()` 只代表用户暂停，`resume()` 只在用户暂停存在时生效。下游 `core/pause/agentPauseGate.ts` 的「hold」是等待者登记，不是门持有者，需区分。
12. **计划模式扩展 API**：`SessionModeState.plan` 仅 `inactive | active`（无 `paused`）；`/plan` 退出即恢复工具与模型。
13. **RPC wire（记录，不搬）**：`select.approval`、`continueShortcuts`、`AdvisorCatchupStart/End`、`AutoCompactionAction` 增 `spotlight`/`smolscan`、`MessageUsage.tokensMissing`、`SessionCredits.tokensMissingCalls`、`BashResult.backgroundJobs/outputIncomplete`、`PublishedShellJob`、`btw.inject`。
14. **依赖**：`packages/ai` 的 `demotion.ts` 删除、`tool-effects.ts` 新增；`packages/catalog` 的 `prompt-cache-prewarm` → `prompt-cache-refresh`。下游若引用旧轴名需同步。

---

## 6. 测试与验收要点（jest，仅列用例，不运行）

- **A-1 工具 effect 排序**：同批 write→read 同文件读到新内容；read 在 bash 写之后；同文件两次 write 串行；末次编辑在 LSP flush 前收口；未声明 effect 的工具串行兜底。
- **A-2 重试取消**：Esc 一次取消等待中的重试；在途请求取消不重发；排队续跑被新 prompt 丢弃时 `auto_retry_end(success:false)` 必发、指示器消失；随后 prompt 可正常发送。
- **A-3 拒答**：`reasoning_extraction` 首拒同模型重采样一次；再拒无 fallback 时仅首请求降到 effort 下限；仍拒终态含本地 handoff 提示；模型请求中不出现其他模型 reasoning。
- **B-1 watchdog**：超时以空 error 收尾但已有流式文本时，内容保留、未完成工具调用无 result、续写后输出完整。
- **B-2 fallback 回切**：长工具循环回到 primary；重试 saga 期间不回切；用户选模/会话切换/abort 后不回切；回切后上下文维护按 primary 窗口。
- **B-4 模型切换**：超窗切换不发压缩即换模；下一轮前跑 spotlight→shake；取消压缩模型仍为目标；切回原模型取消触发。
- **B-5 rewind/树**：rewind 留在原会话文件、旧路径成分支；notice 行可 fork；项级切割保留对应工具结果、后续内容在旧分支；分叉计数与侧分支深度不膨胀。
- **B-6 撤回轮**：无产出时 Esc 回填 prompt 与图片、分支移除用户 entry、无空 interrupted 回复；已有 reasoning 时按普通停止；排队 steer 先回编辑器。
- **B-7 TTSR**：工具调用与散文同命中只交付一次；失败轮重试仍交付；轮末释放未交付桶；后台桥接单元不受轮级清理。
- **B-8 yield**：完整结果后的增量节替换旧结果；被动任务结果不顶替；明确停止零提醒；workpool 批次恢复按自身 items 校验。
- **B-9 effort 上限**：`task.maxEffortByModel` 较长匹配生效；候选模型的 effort 地板高于上限时跳过而非抬过界；复活保留 spawn 期上限。
- **B-10 冷存储**：压缩后内存下降；读取 spill 字段与重写前后字节一致；大 JSONL 分窗加载不长时间阻塞事件循环。
- **B-11 子代理复活**：技能清单固定（删除技能丢弃、hidden 不列出）；MCP 服按清单裁剪；存储 backend 不符时只按历史处理。
- **B-12 被动任务**：最后来源结束后挂起轮立即结束；观察型任务不阻塞 yield；handoff 模式把在跑 shell 任务转交父级并命名。
- **B-13 密钥/原子**：密钥在草稿/队列/transcript/clipboard 全表面掩码，仅工具执行见明文；重启/分支后占位符仍可解；atom 在发送/恢复/分支后往返一致。
- **C-1 会话 id**：非法格式、已被文件占用、被租约占用均在拆除当前会话前拒绝。
- **实机**：`pnpm run start:debug:ide` 起单实例，按「新建会话→多工具并行改文件→Esc 撤回→重试取消→切模型超窗→rewind/fork→子代理 yield→恢复会话」路径验证；明暗主题核对；结束后清理进程与端口。

---

## 7. 风险与待决

1. **工具调度不可逐行移植**：下游工具经 AI SDK 执行，effect 栅栏必须挂在 `execute` 之前/之后；需要为每个内置工具补 `effect` 与目标路径，未标注者串行，避免「并行读旧内容」。
2. **下游无 RPC/ACP 服务端**：wire 差异（`session_settled` 等）只能抽象为「切会话期间不得报告已结算」「busy 必有收口」，不要造两套协议。
3. **重试/fallback 主机形态不同**：下游是 `autoRetryGateCore + retryRecoveryCore + ideChatService` 组合，不要整块搬入 `TurnRecovery`；只搬「取消标记/续跑身份/收口不变式/回切时机」。
4. **与 T07 的压缩边界**：B-4 的「下一轮前压缩」和 cold-resume 门属 T07；本轨只承诺「切换立即生效 + 取消不撤销 + 下一轮前触发检查」。需与 T07 对齐 `idle-gate` 接口与 pending 芯片。
5. **atoms/密钥跨轨**：RichText 需要 wire + UI + 持久化三处一致，建议独立变更（T02/T10 协同），本轨先落 core 的私有参数/结果脱敏。
6. **未发版提交取舍**：`fce529fb54`/`78f282f959` 属 v19.5.1 之后，行为与「模型切换」同源且修 bug；若交付严格要求只含已发版内容，可先不搬，或只搬「切换立即生效、不先压缩」与「取消压缩不改模型」两条最小语义。
7. **session 租约/项目迁移**：改动面覆盖存储与 daemon，若下游无等价 daemon，应整体排除（N-5），只保留 `pause.hold()` 这类可独立复用的门语义。
8. **脱敏要求**：准备阶段日志、请求 trace、usage 视图都可能含密钥/内部 URL，新增日志须走 `sanitizeToolText` 与本地 URL 规则（`127.0.0.1`，禁 localhost）。
9. **文件规模与注释规范**：搬运后单个文件不超过 250 行，函数/变量加中文注释且不得出现参考项目溯源表述，交付前跑 `rules:check`、`lint`、`typecheck`（串行）。

---

## 8. 建议摘要

- **立即（P0，3 项）**：A-1 工具 effect 依赖排序；A-2 重试 saga 取消收口；A-3 拒答有界重试与 reasoning 不外泄。
- **本轮搬（P1，13 项）**：B-1 超时保留输出；B-2 `continuesTurn` 回切 primary；B-3 单次降 effort；B-4 切换立即生效（未发版，需决策）；B-5 统一 rewind/会话树/项级切割；B-6 Esc 撤回未产出轮；B-7 TTSR 工具调用声明；B-8 yield 驱动与结果正确性；B-9 按模型 effort 上限；B-10 冷历史 spill 与加载分窗；B-11 子代理复活边界；B-12 被动任务与唤醒源；B-13 命名密钥/RichText（跨轨，建议拆分）。
- **延后/按需（P2，13 项 + P3，3 项）**：显式会话 id、plan paused 移除核对、plan 审批模型、采样覆盖、空闲代理上限、workpool 自校验、请求阶段日志、连接线 trace、cache_hit 口径、OTel、Spotlight 改进、会话 UI 拆除时序、缓存预热刷新；output-schema、完成估算/共享上下文、步骤摘要与 per-agent debug。
- **排除（N-A，5 类）**：RPC wire、ACP 服务端、TUI 视图、压缩/记忆（T07）、项目迁移/租约（T08）。

> 统计：P0 = 3，P1 = 13，P2 = 13，P3 = 3，N-A = 5（按类别计；其中 RPC/ACP/TUI/压缩/基础设施为整类排除）。
