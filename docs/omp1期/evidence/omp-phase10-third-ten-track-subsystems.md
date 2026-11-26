# 第十期第三轮十路探索：上游剩余功能子系统盘点（eval/task、命令交互、archive/导出、记忆目标、自动化、二进制分析、流与压缩、远程协作、配置提示、工具渲染细节）

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：10 路只读并行；前两轮已覆盖主线（TUI/工具/AI/会话/性能/安全/MCP/Web/VCS/升级路径），本轮扫剩余子系统。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md)。

---

## 0. 十路任务与主结论

| 路 | 范围 | 主结论 | 影响 |
|---|---|---|---|
| 1 | eval 内核与 task 系统 | bun stub 五连修复收敛（PATH 大写键 Windows 直接相关）；task 卡片渲染三连修复（防 resume 崩溃）；wait/job 事件驱动 | P0 两条随升级 |
| 2 | slash-commands/plan-mode/autocomplete | 命令无增删；autocomplete 全新区值得借鉴；plan 残留指令修复 | P1/P2 |
| 3 | archive/export/internal-urls | archive 三源搜索成熟；agent:// 写协议新能力；本仓自建归档无破坏面 | P1（全文搜索评估） |
| 4 | memories/goals/hindsight | memories 零变化；goals 预算"洗白"死循环修复值得评估回灌 | P1 |
| 5 | speculation/prewalk/auto-* | speculation 守卫确无新实现（P9-11 结论成立）；prewalk escalate 全套为本轮实质行为变更 | P9-11 复核成立 |
| 6 | tiny/disasm/ghidra/ida/binja | 仅重构/微调（净 ~50 行）；范围外确认 | 范围外 |
| 7 | stream/thinking/compress/spotlight/stt/tts | 流式事件 union 未变；Gemini disarm 修复值得跟进；table-chart 增量 lex 模式可借鉴 | P1 |
| 8 | cursor/ssh/dap/irc/collab/tray | 全部低价值；tray 排序/waiting 卡片仅复刻 UI 时需要 | 范围外 |
| 9 | config/utils/system-prompt/prompts | 500ms pollFile 热重载；verification 收口提示词重写；sliced-work 新增；P9-04/05 五个新增输入 | P9-04/05 增补 |
| 10 | tools/details 渲染细节 | wire details 面稳定（details?: unknown）；task details 可能缺 results 需容错；nextSkip 仅 ast-grep | P1（容错） |

---

## 1. 路 1：eval 内核与 task 系统

**eval 内核**：JS 为 retained Bun Worker VM（docs/tools/eval.md:73），Python 为持久 IPython kernel（kernelMode session|per-call，src/eval/settings.ts:92-103）。cell 默认 30s deadline；bun stub 系列收敛：kernel PATH 追加 `~/.omp/cache/bun-stub` 的 127 stub（kernel-env.ts:55-72,102-108），**PATH 必须以大写 `PATH` 存储（Worker 的 `Bun.$` 忽略 Windows 式 `Path` 键，0731034680，本仓 worker 直接相关）**；stub 不可写降级启动（c23c742ba7）；Python kernel 补 `OMPCODE=1`（py/kernel.ts:364）。`eval.tools.enabled` 默认翻为 false（eval/settings.ts，0f0ada05bd）。RPC 空闲 kernel 不 reap 仍成立（kernel-session-registry.ts:380）。

**task 系统**：结果渲染三连修（6c24e5233d 守卫 `isTaskToolDetails` 防 resume 崩溃 ui/tools/task.tsx:361-366 → 07d3024a73 → 82cb9baeb5）；`task.crossInstance` 默认 true（task/settings.ts:512-522）；IRC broadcast 中断 waiting subagent（fbeb50d3ae）且不顶替报告（353a54c32c，executor.ts:3443-3450）；单 step 任务原样下发（1a910940b0）；tasks 载荷 JSON 字符串容错（5bac5cef1e）。

**job 事件流**：wait 进度从 500ms 轮询改 job 事件驱动（c45bbd63ce）：`jobManager.onJobsChanged`（async/job-manager.ts:394,520，可带 ids 订阅）→ tools/wait.ts:550 订阅；async-jobs 服务经 RPC 桥接（thread/services/async-jobs.ts:205）。

**本仓建议**：P0——同步 job 事件驱动与 `onJobsChanged(ids)` 语义；同步 PATH 大写键修复（Windows worker 下 `Bun.$` 必依赖）。P1——task 卡片渲染复刻守卫链（无 `results` 的 abort/synthetic result 会崩会话恢复）；eval.tools.enabled=false 默认值透传。P2——OMPCODE=1 Python 标记、broadcast 中断语义、单 step 原样下发、JSON 字符串容错。cell 输出结构（50KiB 窗口/16 views/32KiB view 上限）无变化。

---

## 2. 路 2：命令交互面

**slash 命令**：无新增/删除命令；26 文件 diff 主体是 pi-tui 重构导入迁移。行为修复：/mcp（740dd8f198，已列 P10-09）；/prewalk、/prewalk restart、/switch、/model 解析前剥离 `^` 提及前缀（2bfc110f730，session/model-mention-syntax.ts:5）；/agents hub 换 root 后保键（246b0b5f15，纯 TUI）。

**plan-mode**：c228352c6e3 退出 plan 后从历史/队列清除只读指令，导出 `PLAN_MODE_CONTEXT_MESSAGE_TYPE="plan-mode-context"`（session/transcript/messages.ts:37）、`#dropModeContext`（agent-session.ts:8668）、恢复会话过滤旧条目（session-context.ts:495）；3cbd6f93f0 Plan Review 保存自定义路径（plan-review-model.ts:167,214）；91f3b9478e prewalk escalate。

**autocomplete（全新区）**：引擎层 `src/autocomplete/`——autocomplete.ts（@ 路径用 pi-natives fuzzyFind，150ms partial 流式、1.5s 超时防符号链接）、tokens.ts（纯词法触发判定）、model-mention.ts（^模型）、github-ref.ts（`#3164`→`pr://3164` 内部 URL，无网络）、emoji.ts、prompt-actions.ts；Composer 层 Provider 接口（getSuggestions/applyCompletion/getInlineHint）+ `inCompletionContext` 词法闸门（ui/composer/autocomplete.ts:102）；性能 530a39e8171。

**本仓建议**：命令面板经 acpSlashMapping 消费 worker ACP 命令源，无命令增删 → 无需改动，升级后获得行为修复；plan 模式自持状态机，上游改动零波及，但 18.20.2 worker 存在退出后残留只读指令 bug（c228352c6e3 修复），升级时留意；autocomplete 的 tokens.ts 词法准入 + Provider 接口可注入 yuna composer（低成本补 ^模型、# 动作、:emoji 与路径模糊补全），github-ref 暂缓。

---

## 3. 路 3：archive/export/internal-urls

**archive API 面**：统一视图层 archive.ts:151-320（archiveProjects/Sessions/Session/Search/Prompts）+ 活动扫描 activity.ts:159-310（archiveCalls/Grep/Stats/Messages），均带 since/until TimeWindow。`archiveSearch` 三源合并（标题 + idle recaps + 全文消息，archive.ts:195-252）：先同步 transcripts.db（daemon/modules/transcripts，最多等 1000ms，30s fresh 免同步），每会话保留最新 5 条命中。`archiveTranscript`（transcript.ts:38）按字符预算渲染。Rust native `crates/natives/src/transcripts.rs`（1393 行 N-API 并行 JSONL 扫描器：头部分类免解析、capped 批次按 mtime 最新优先提前停、PCRE2 grep）。

**internal-urls**：url-scheme 迁回本包；新增 completion.ts（composer `scheme://` token 模糊补全）；`agent://` 跨实例寻址（agent://peers roster、agent://<pid>/<id> 读写他实例，agent-protocol.ts:431-481）、progress 视图、superseded 横幅；**写协议**（074ad89ee4）：`write agent://<id>/model`（接受 task:high/m1 选择子）与 `/effort`（agent-protocol.ts:344-369），仅限本人或活体子 agent，plan mode 禁用；`history://` 编号 turn 视图复用 budget/detail/turns，新增 history://current/full。

**export/stats/downloads**：ttsr jevPrefix 改 natives truncateToTokens 一次截断；collab link 编解码迁入 `@oh-my-pi/pi-wire`（collab-web/src/lib/link.ts:10-23）；stats 19.1.1 引入 `readDailyActivity()` 只读连接（#19896）、heatmap 走一次性 worker 推送缓存行；downloads/file.ts 独立（重试 4 次/进度/abort 清理，:77-106）。

**本仓建议**：自建归档（sessionPackArchive*）未消费 agent:///history:///archive API，升级无破坏面；agent://<id>/model|effort 写协议对本仓无直接价值（本仓经 piProvider/piModelId 直接控 worker，controlType.ts:68-74）；**archive 全文搜索值得评估接入**（三源搜索 + transcripts.db 增量同步 + native 扫描器成熟度远高于自建索引，可仿照"索引先行、超时降级"模式或在 worker 内调用 archiveSearch，不建议复刻 transcripts.rs）；后续会话分享/协作直接引 pi-wire。

---

## 4. 路 4：记忆与目标体系

- **memories/memory-backend：区间内 0 提交**。"--no-tools 下 memory 不读不存"实现在 cli/main/interactive-mode（8f6cd5955d，restrictToolNames 排除 memory backend/auto-learn/Auto-QA/MCP/extension）；"mnemopi embedding server 15 分钟卸载"实现在 daemon/modules/infer.ts（56c5f52e208，INFER_LINGER_MS=10s + unit 15min 空闲停止）。
- **goals**：f00126007d（#20455）修复 resumeGoal 把 tokensUsed≥tokenBudget 的 goal 重置 active 的"洗白"死循环——新增 `isBudgetExhausted`（goals/runtime.ts:118），resume 保留 budget-limited（runtime.ts:437），todo-tracker.ts:256 停止续跑提醒。8f6cd5955d 限制会话禁止 goal。
- **hindsight**：d6e952c9b4（#20259）fork 只保留新增 turns（retain 边界持久化，state.ts/transcript.ts）；advisor 41f745f2d8（重新启用刷新 WATCHDOG 导入）、2fa92ed0f1（RPC 补发 config/advisor session 事件）。
- **judgment/mnemopi**：judgment 零 diff（仅测试）；mnemopi 仅删 114 行无调用者 getter（纯清理）。

**价值判定**：goals 预算修复**中~高**（若 worker 启用 goal/budget 模式是真实死循环 bug，需对照 18.20.2 改造回灌）；hindsight fork 边界**中**；--no-tools 限制**中**（headless 跑批防污染 profile，易移植）；#20452 卸载**低~中**；memories/judgment/mnemopi 范围外。

---

## 5. 路 5：自动化体系

- **speculation 复核**：范围内仅 7784896434 改 import（host.ts:35 isVideoPath 路径）。序列化/竞态修复（不可重试失败闩锁、降级、停止重发、陈旧失效、远端压缩端点）经 merge-base 验证**全部早于 6f3c 基线**。
- **prewalk 体系**（19.2.0 本轮实质行为变更）：91f3b9478e——`prewalk.auto` 新增 `escalate` 档（judge 1s 超时 fail-open，classifier.ts AUTO_PREWALK_ESCALATE_TIMEOUT_MS=1000）、`prewalk.autoTarget:"@initial"`、**metadataResolved 由本提交引入**（prewalk.ts:107/637、model-controls.ts:346、agent-session.ts:2374）、`PrewalkHandoff.restoreTo` 记录起始模型；57ff12382f（escalate judge 期间保留用户选择）；45ee621c44（@initial 与 cost cap 一致性）。
- **auto-thinking/auto-parallel/auto-graph/autolearn：区间内零提交**。
- **autoresearch**：4461dc2556（首结果前即可展开 dashboard）、2637ea27dc（run-experiment 注入 PI_SESSION_ID/FILE 会话绑定）。
- **predict**：crates/predict 仅 tokenizer.rs 静态正则→手写扫描器（~167 行）；src/predict 仅 import 改路径。
- **P9-11 复核结论：成立**。speculation 守卫与 context overrun 预判确无上游新实现；范围内压缩侧仅 4ca50193cd（手动压缩无方法回退 soft）与 83becf4dbb（剪枝 reasoning 不重放）两处小修。

---

## 6. 路 6：二进制分析面

仅 4 个提交，全部重构/微调（7784896434 import 调整、98fbaac5f5 errorMessage 收敛、88bdd3c072 downloadFile 移 downloads、e9af982f6a tiny/message-preproc clean 新增 placeholders 选项供 archive.transcript 复用）。集成模型（binja/ghidra/ida 统一注册 disasm/backend.ts，Python worker 后端，11 月中旬已接 Binary Ninja）全部早于 6f3c。read 的二进制处理（tools/read-binary.ts `<binary>:view` 后缀/@arch 切片/.i64/.idb/.bndb 识别）无新能力。**判定：范围外，无必回灌项。**

---

## 7. 路 7：流与压缩聚焦面

- **stream**：流式事件结构无变化（packages/ai/src/stream.ts 改动仅 ProviderSlotBroker 与 service-tier 路由）；packages/agent/src/types.ts 仅加 SoftToolCall/unsatisfiedNotice/loadCursorExecHandlers、convertToLlm 加 model 参数——事件 union（message_update/thinking_* 等）未变。Gemini header 守卫 disarm（94421d388e：首个 reminder 后按 promptSequence 解除武装，直到 toolcall_start 或新 prompt 才重新武装，stream-guards.ts:204,231,291,314）。TTSR 中断评估无变化；jevPrefix 改 truncateToTokens。
- **流式表/图表 lexing**：新增 session/transcript/table-chart.ts:93 splitTableCharts——已定稿表格后仅重 lex 未定稿尾部（渲染层，不影响事件）。
- **thinking**：新目录仅 levels.ts（CLI 级别选择器元数据 off/min/low/medium/high/xhigh/max+auto，来源仍 pi-agent-core ThinkingLevel）；auto-thinking/classifier.ts 仅改 import。
- **compress**：`omp compress` CLI（LLM 压缩源文件），与 compaction 无关；本区间仅 import。spotlight/stencil 仅迁移。
- **stt/tts**：isTranscriptionApi 门控（transcription/index.ts:16，stt-controller.ts:246,262 与网关 routes/transcriptions.ts:13 共用）；xai-stt/tts 已知；网关 transcriptions/embeddings/rerank 统一 skeleton + 有界请求体（68c6263b12、9a66da0e80）；tts 保持 15k 上限。

**本仓建议**：P0 无（流式事件 union 与 thinking 块结构未变，消费面兼容）；P1——跟进 Gemini disarm 修复（防思考流反复中断重启）、table-chart"只 lex 未定稿尾部"模式；P2——convertToLlm model 参数、push-to-talk caret 协议、xai-stt/tts 按需选配。

---

## 8. 路 8：远程协作面

- **cursor**：仅 2 提交——b079c7c896（Cursor 桥移出启动 import 图动态加载，cursor-replace-args.ts 81 行拆分：识别 Cursor 注入 StrReplace/Edit 类 MCP 名投影为 replace kwargs，无行为变化）+ pi-tui 适配。功能层（StrReplace 原生帧等）均在 6f3c 前。
- **ssh 零提交**（P9-16 SSH 原子写无新推进）；**dap 仅 be79a60d74**（natives Process.executableName() 替代 shell 探测选 attach 适配器，顺带修 Windows 探测缺陷，低价值）。
- **irc/collab/tray**（已知 3 项外新增 4 项）：ddf639d73a（tray 卡片排序 live→settled→done）、a08de8115c（tray.card waiting 属性，标记仅阻塞在自身 wait 的子代理，停脉冲）、005761acb9（collab link codec 收敛进 pi-wire）、d514f0660c（Esc 带排队输入后台化）。
- **其余**：live 6f1acd65ad（/live 后台任务挂起取不到答复，agent_pause 补答案）；vibe/cleanse/ratchet 仅迁移；**secrets 零提交**；security 仅 611ab7a8a2 顺带；capability 5a5b5a4e22/41f745f2d8 已知；exa 仅重构。

**判定**：全部低价值/范围外，无必回灌项。留意 b079c7c896 启动模块裁剪模式（本仓启动优化可参考）、tray 两项仅复刻 UI 时需要。

---

## 9. 路 9：配置与提示面

**config**（27 文件，config.ts 未变；多数 diff 是 pi-tui 迁移路径改写）：
- settings.ts：`fs.watch` 目录监听 → **pollFile 500ms stat 轮询**（c10dcd942e；settings.ts:165 CONFIG_POLL_INTERVAL_MS=500，新依赖 pi-natives/file-poll）；`Settings.replaceModelRoles/previewModelRoles`；旧值迁移 computer.backgroundFallback→takeover（settings.ts:3991）。
- 设置项增删：新增 bash.reapBackground（exec/settings.ts）、tui.vimShowCommand/vimYankToClipboard/vimStartMode、tier.devin+cfgTiers、computer.takeover；删除 computer.backgroundFallback。新文件：settings-defs.ts、keybindings/*7、frame-rate、spinner-interval、status-line-schema、setup-version（CURRENT_SETUP_VERSION=3）、model-selector。
- models.yml 解析本体未变；新增 openrouter 发现（model-discovery.ts:514）；model-registry +842（catalog 投影/预热/revision-suffix 索引）、model-resolver +228、model-presets roleModelCandidates。

**系统提示**：verification 收口（9a73531ef8/03597e34f1/9ce2ece7b3）——system-prompt.md:208-241 Verify 段重写（最后一次编辑后仅验证一次、行为保持类只跑静态 check、禁整包 suite）；project-prompt.md:60 yield 前必命名所跑 check；critical 块新增"编辑间禁跑检查/改动输出补跑 callers 测试"（:249-256）；新增 leftover-processes.md 片段。perturbation.ts 重写为句/从句级 rewrite + LRU memo(512)，pool +25k 行。

**utils**：删除 tools-manager.ts、turndown.ts；新增 fuzzy、file-links、image-input/source/format、lang-from-path、local-date、png-conversion、render-utils、sixel-passthrough、text-width、ttyid、video-preview、**sliced-work.ts**（8ms 分片 generator：runSlicedWork/END_SLICE/drainWork，setImmediate 让出事件循环）。

**discovery/registry/capability/skillshare**：helpers.ts 新增 mergeLoadResults；at-imports.ts 支持注入 caller 级 readFile 缓存；capability/fs.ts createFileReader()（单次 scan 缓存）；claude-plugins/omp-plugins 扫描时即做 `${CLAUDE_PLUGIN_ROOT}` 替换并写 `_source.pluginRoot`；registry 拆 persisted-scan.ts（流式扫描+Hub 指标）+ agent-hub-types.ts，agent-registry 加 parentSessionKey。skillshare 仅重构。

**P9-04/P9-05 新增输入（5 项）**：① 500ms pollFile 热重载机制；② createFileReader/at-imports readFile 注入——Workspace 单次索引可复用 per-scan 缓存；③ skill 正文 `${CLAUDE_PLUGIN_ROOT}` 替换 + `_source.pluginRoot`；④ mergeLoadResults 统一 loader 合并；⑤ verification 收口提示词规则与 perturbation 句级重写可随系统提示移植。另：新设置项清单与 openrouter 发现可作为 schema 增量。

---

## 10. 路 10：工具描述与渲染细节

- **details 渲染面**：7784896434 把 details 类型收编到 `tools/details/*.ts`（29 个），UI 渲染器进 `ui/tools/*.tsx`（38 个）；工具渲染改节点式 renderCall/renderResult（packages/agent/src/types.ts:1331-1338），RenderResultOptions 扩展（details/renderer.ts:5-46）；破坏性移除 describeCall/describeResult 与 ctx.ui.setEditorComponent。**对外 wire 面未变**：`ToolResultMessage.details?: unknown`（packages/wire/src/index.ts:91-99）。
- **排序与缓存**：8745fb889a 新增 presentationOrder()（builtin-names.ts:151-154，builtin 保声明序、其余按名排序，应用于 session-tools.ts:1516 与 sdk.ts:4792，修 #20327 稳定 prompt cache 前缀）；81ecf05fc1 将 propose/resolve/reject/report_issue 计入 builtin（#20180）；3a9dcfe4c0 find/grep/glob/bash 描述字节稳定（#20325）。
- **ToolError**：tool-errors.ts 零提交；错误跨 worker 走 WorkerErrorPayload.isToolError 重建（tool-errors.ts:62-81）。对本仓无变化。
- **各工具修复**：bash heredoc 续行剥离（362e328e68）；edit sloppy 恢复（f53e423de9）+ typed disk locations 修 symlink 快照 key（b3cb38ff75/626deb0ada/bd292d3a36）；ask textarea/title 按 rcdata 解码实体保留 `<…>` 文本（539793785d，#20301）、表单粘贴（1a81c7de60/b05208f7ab）、外部编辑器挂起（9656e66682）；read/write/todo/glob/computer 无行为级提交。
- **本仓影响**：wire details 面稳定可放心消费；details 字段有增量（grep displayContent/displayTargets/missingPaths/binaryMatches、glob timedOut/cwd）按需适配；通用分页仅文本 "skip=N"，details.nextSkip 只在 ast-grep；**task details 可能缺 `results`，需容错**；审批面仅路径包含修复，无展示面变化。
