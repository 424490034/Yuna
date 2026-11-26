# 第十期第七轮十路探索：工具内核深挖（bash/edit/read/grep/glob/媒体/压缩/wait/审批/提示词/skills 增补）

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：10 路只读并行深挖。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md) 工具面回灌与 P9-04/05/09/19 增补。

---

## 0. 十路任务与主结论

| 路 | 范围 | 主结论 | 关键建议 |
|---|---|---|---|
| 1 | bash 内核 | movedCwd/errexit 机制、OMP_BASH_SESSION 进程族收割、o2ctl adopt 全解 | 本仓缺会话末 `&` 收割（P0 候选） |
| 2 | edit 引擎 | sloppy 恢复/typed Location/magic 12 轮 loop 全解 | P9-09 落地细节齐备 |
| 3 | read/grep/glob | details 结构与分页协议全解 | **P0：ideToolProxies 现丢弃全部 details，需透传 truncation/nextOffset** |
| 4 | 图像媒体 | text-only 视觉回退/内容寻址/sidecar 描述全解 | 7 项对齐建议 |
| 5 | compaction 全链路 | 手动 soft 兜底递归缺失（P0）、reserve provenance 缺失（P0） | 3 项 P0 |
| 6 | wait/async | **P9-19 官方解法确认：wait exclusive + 阶梯 [5s,240s] + 有界 reap** | 4 项可直接回灌 |
| 7 | 审批权限 | 四档模式/policyKey/审批先落盘全解；**P0：排查重试是否重放 refused 工具** | 6 项对齐 |
| 8 | 提示词体系 | Direct entry/Single-pass edits/秒级微基准等 5 条实测有效规则 | 本仓自维护段落可吸收 |
| 9 | skills/context 增补 | P9-04 四增补点 + P9-05 五增补点全列 | 单管线实现必须包含 |

---

## 1. 路 1：bash 工具内核

**上游机制**：movedCwd/errexit 由 crates/shell/src/shell.rs:599-612 计算（moved_cwd = session.cwd != started_in）；`CommandScope.first_run`（shell.rs:1275/1317）只在命令首次 run 下发 reset_errexit（修复分段 minimizer 链 set -e 失效，cc3a18faa4）；TS 侧 bash-executor.ts:1138-1139 透传、tools/bash.ts:633-635 追加提示。heredoc 修复（362e328e68）：解析器记录正文等待期 `&&\` 后的 `\`-换行，repairHeredocContinuations 全脚本可解析才采纳。direnv 去外部依赖（e38f7f6b56）：内建 builtin 加载项目 env + 授权快照 + SAFE_ENV_NAME 白名单。后台收割：每次 run 注入 OMP_BASH_SESSION；session-processes.ts:37-49 按环境扫描 + held 补漏；leftoverRoots 判定（父非成员即根，:55-79）；nohup 豁免（ignoresHangup/detached）；killLeftoverProcesses SIGKILL `&` 族 spareHangupIgnoring（:85-89）；leftover-processes.ts yield 时提醒（去重 pid:startedAt）、bash.reapBackground 门控（RPC 强制关）；c8fecf2d67 超时/中止杀全族。o2ctl adopt（db0979e973）：o2ctl-command.ts:71-99 `add <name> <pid|%job>` 零重启收编、ls/stop；natives 新增 listProcessesWithEnv/processInfo/killProcessFamily/heldProcesses。

**本仓现状**（ideNativeTools.ts bash→run_command，ideChatService.ts:9033+）：一次性 shell（每次独立 cwd=workspaceRoot，无持久会话/cd 持久化）；已有自动转后台、notify 行聚合、pty 会话、named service。**缺失**：movedCwd/errexit 语义、heredoc 修复、进程族标签、会话末 `&` 残留收割与提醒、零重启收编 adopt。

**对齐清单**：会话末后台 `&` 进程族收割 + yield 提醒（P0 候选，Windows 可用 taskkill /T + env 标签近似）；`&`/nohup 分类 env 注入 + SIGHUP 探测（P1）；movedCwd/errexit 上报（P2，一次性模型可简化为 cd 提示）；heredoc 修复（P2 纯文本预处理可平移）；service adopt（P2）。上游关键文件：src/exec/session-processes.ts、src/session/leftover-processes.ts、src/launch/o2ctl-command.ts、crates/shell/src/shell.rs。

---

## 2. 路 2：edit 引擎

**上游机制**：sloppy 恢复（f53e423de9）——parse.rs:355 file_alias 识别 5 种变形文件头（`*** Update File:`/`Begin Edit File:` 等），foreign_action 拒绝 Add/Delete/Move，tool_lines(:817) 仅当首行是 `***` 包装或别名头才进入 recovered 方言重写为 `*** Edit File:`；update-only hunks 独立路径 update_patch.rs：parse(:25) 整体解析、Update::apply(:110) 逐 hunk 唯一匹配（重复=ambiguous :133、乱序/重叠 :139 fail-closed）、map_files(:171) 多目标去重 canonical。typed disk locations（b3cb38ff75）——engine.rs:73 Location::Disk(PathBuf) 单变体枚举；path_policy.rs:311 canonical_key 悬空 symlink 容错；store.rs:390 快照 key 用 canonical；UrlAnswer（path_policy.rs:32）Backed/Refused 二态 + resolve():102 未命中返回 UnresolvedUrl 由宿主 provide 后重试。magic edit（src/edit/magic.ts）——MAX_TURNS=12(:52)、120s 总预算(:55)；applyDescribedChange(:160) viewLoop 多视图由窄到宽 + 12 轮 replace/read/search/DONE 工具循环(:197)、重复 replace 精确拒绝(:239)、CANNOT: 拒绝(:61)、DONE 时 tree-sitter 语法回归校验(:296) 不通过则 diagnoseBufferSyntax 反馈修复，最后经 replace 引擎原子提交+快照守卫(:300)。write 流程——session.rs apply()(:341) stage→enforce_write→逐文件写→write_drift_warning(:594，宿主 format-on-write 改写后按落盘文本重算 diff/tag)；record_edit(:272) 携带 before→after 溯源；store.rs LRU+retired；NOOP_HARD_LIMIT=3。

**本仓现状**：EditStore（tools/editStoreCore.ts）快照/seen-lines/noop=3 已对齐，但无 Location 类型、无 carried/retired 溯源、hash 用 FNV 非 xxh32、无 64MiB 总预算/4MiB 大文件 tag-only；magic（chat/magic/）**12 轮 loop 未实现**（MAGIC_MAX_ATTEMPTS=3，magicApplyCore.ts:27），无 read/search 工具、无重复 replace 去重、有语法校验但无诊断反馈修复轮；write 已有 LSP formatOnWrite+诊断回注（ideChatService.ts:12063）；URL 面有雏形非 typed；AST 多目标仅模糊锚定阶梯。

**对齐建议**：sloppy file-header 恢复（引入别名头识别+fail-closed）；update-only hunk 整体解析（唯一匹配+歧义拒绝）；typed Location/UrlAnswer 抽象；**magic 12 轮 loop 按 P9-09 落地（read/search/replace 工具+DONE 语法回归+重复拒绝）**；快照 carried/retired 随 P9 补齐；write drift 落盘后重算 diff+警告文案对齐。

---

## 3. 路 3：read/grep/glob/find

**上游机制**：read details（details/read.ts:14-68）——kind/resolvedPath/truncation(ReadTruncationStats)/fileSize/totalLines(仅 EOF 精确)/rowPrefixes/displayContent{text,startLine,lineNumbers}/mediaPath/suffixResolution/displayReadTargets+Links；分页经 truncationInfo.nextOffset + `:N-` 续读（read.ts:3295-3307）；上限 3000 行/50KB/列 512（streaming-output.ts:12-18），字节预算随行数缩放。二进制视图（read-binary.ts:53-100）：`<bin>:overview|imports|exports|strings|xrefs:<t>|<func>:asm|@arch`。grep（grep.ts:87-1065-1136）：多 scope 才可分页，文件窗 20+1、每文件 10/单文件 50、总 cap 2000、4MB 大文件窗；details 含 fileLimitReached/perFileLimitReached/displayContent/displayTargets/searchPath+cwd/missingPaths/binaryMatches/truncation；skip 越界给 "No more results"。glob（glob.ts:123-132,294-310）：5s deadline 部分结果+timedOut/forceTruncated。find 修复（3a9dcfe4c0）：reconcileBuiltinTools({refreshPrompt:false}) delta 转隐式变更，grep/glob/bash 经 findHintVisible（jfind/index.ts:76-78）读冻结 prompt 面，前缀绑定会话描述字节稳定。

**本仓现状**：read 双轨——自建 workspaceToolsCore.ts:95-145（2000 行/50KB 字符闸，纯文本尾部提示无 details）+ IDE 原生代理 ideToolProxies.ts:60-78（**仅消费 details.fileCount/truncated 给 glob 计数行，其余 details 全丢弃**）；grep 自建分页已对齐（grepRgSelectCore.ts:15-21,34-47 窗 20/每文件 10-50/nextSkip/skipOverflow + grepToolNotesCore.ts:75-148 顺序尾注含 binaryMatches/missingPaths/超时）；glob 自建 5s 超时降级+截断先行窗口，无 details 结构化；find 无 prompt 冻结机制。

**对齐清单**：**P0——ideToolProxies 透传 read 的 truncation/nextOffset 与 grep 的 nextSkip/binaryMatches**（现全部丢弃，原生代理翻页提示依赖 worker 文本）；glob 自建补 missingPaths 多路径容错。P1——read totalLines/fileSize/rowPrefixes 元数据透出；grep 单 scope 分页对齐。P2——binary `:view` 反汇编视图；glob timedOut details 结构化；find 描述冻结（findHintVisible 等价物）。

---

## 4. 路 4：图像媒体链路

**上游机制**：text-only 视觉回退（19.2.0）——src/utils/image-vision-fallback.ts ImageDescriptions(:347) 按 sendsImageInputOnWire 判定；text-only 模型请求时历史图像替换为 `<image path="local://image-<hash>">`+描述文本块；图像按内容 hash 落盘、描述写同 hash `.description.md` sidecar，resume 复读免二次付费(:247)；LRU 512/20s 超时/并发 4/失败 60s 重试/最新优先(:445)；表示保持：compaction（session-maintenance.ts:4121-4130）、side 请求（session-provider-boundary.ts:210-238）、advisor（advisor/runtime.ts:55-57,973）——持久会话不动仅瞬时请求改写。pasted-image 注释器：input-controller.ts:2602 按 hash 存 local://pasted-image-<hash>。kitty/sixel：terminal-graphics.ts TerminalGraphicsDecoder(:50)/encodeTerminalImage(:334)；image-temp.ts appendImageLinks(:30)；bash-executor.ts:848-863 输出附 "Image saved:" 行+attachment。generate_image：tools/image-gen.ts:197-234 落盘+attachments；WebP/GIF：image-resize.ts 共享 metadata parser；utils 新增 image-input（modelLacksWebpSupport:15、全量 decode 探针+JPEG EOI 走查）/image-source（SourceTaggedImage 溯源）/png-conversion/image-format/video-preview（contact-sheet）。

**本仓现状**：yunaImageAttachmentCore（relPath 虚拟路径+sha256 stale+LRU dataUrl 缓存）、imageAttachmentContract 前缀路由 SPI、imagePreprocessCore（sharp 预处理 2048/4MB/质量阶梯/GIF 直通）、terminalImageAddon、acpToolOutput MIME 映射。

**对齐建议**：text-only 视觉回退（契约 resolveDataUrl 按目标模型能力发原图或描述块，sidecar 持久化）；compaction/advisor 描述保持（侧请求前 prepareImageDescriptions，本仓缺）；内容寻址复用（附件文件名改 sha256 内容 hash，现为时间戳+uuid）；入口 decode 探针（附件写入时全量解码+JPEG EOI 校验）；kitty/sixel 捕获存盘+链接行；WebP 兼容（本地 stb 类 provider 强制转 PNG/JPEG）；video contact-sheet 溯源标记。

---

## 5. 路 5：compaction 全链路

**方法链与回退**：上游默认链 remote→snapcompact→handoff→shake→soft（compaction-methods.ts:45），与本仓 compactionMethodOrderCore.ts:17 一致。**差异**：① 上游非数组配置返回 `[]`（=禁压缩），本仓 52-63 行回退默认序（语义相反）；② 4ca50193cd 手动 /compact 在配置序末尾隐式补 soft（mode 钉死链除外）+ fallbackMethodIndex=选中方法后首个可运行方法，失败以 methodOffset 递归跳转——**本仓 manual 过滤后报 no-manual-method，无 soft 兜底递归（P0）**；③ 运行期回退本仓缺失：shake 失败→fallbackFromShake 递归（session-maintenance.ts:5724-5741）、remote 投机失败跳过(:5680)、armed 投机 claim(:5715)、experimental rollover(:2066)。

**固定阈值与 reserve**：≥窗口→promptBudget（compaction.ts:403-419）——本仓 modelCompactionThresholdCore 有 tier 但无该回退（P0）；reserve provenance 未设→小窗回退 15% 比例（:338-365）——本仓无（P0）；baseWindowTokens 仅缩放百分比阈值（:421-424）——核对。

**remote V2**（compaction-v2-streaming.ts:438-493）：headers SESSION_ID/ORIGINATOR/CODEX_BETA_FEATURES=REMOTE_COMPACTION_V2/ROUTING_HINT/RESPONSES_LITE/ACCOUNT_ID/residency；缓存键 promptCacheKey 优先 sessionId 且显式键禁止 sessionId 回退（session-maintenance.ts:4194-4199）；compat：retainedUserItems+retainedMessageBudget 夹紧 64K、previousReplacementHistory 跨 provider 失效、溢出时 providerReplayThroughEntryId 前缀二次发送。本仓 sessionAffinityCore 键序已对齐；无 V2 流式/64K 预算/前缀回退。

**对齐建议**：P0——手动 soft 兜底+fallbackMethodIndex、固定阈值 promptBudget 回退、reserve provenance 15% 比例；P1——oneshotRetry（handoff/branch/manual，720ac2168ac，:849-853）、MAX_SUMMARY_TOKENS 上限(:227)；P2——shake 链回退、speculation armed、rollover、V2 流式。

---

## 6. 路 6：wait/async 生命周期（P9-19 上游现成实现确认）

**上游机制**：**wait 互斥**——tools/wait.ts:320-321 `readonly concurrency = "exclusive"`（"等同批前置调用结算后再启动，使同批 task/bash 注册的 job 能被 wait 到"），P9-19 官方解法。**顶层窗口≠缓存 TTL**——wait.ts:45-50 阶梯 [5s, 240s]（240s < 5min 缓存）；reply/parent 等待走 agentWaitTopMs()（:67-71）= min(cacheTtl-60s 余量, 30min)；settle 屏障 WAIT_SETTLE_WINDOW_MS=1500（:562-574）。**有界 dispose**——async/job-manager.ts:1145-1173 置位 disposed→cancelAll(SHUTDOWN_REASON)→waitForAllUntil(deadline 3s)→drainDeliveries→bypassGrace→清空；配套 waitForOwnerJobs(:1039)、cancelAndReapOwnerJobs(:1066) 超时返回 AsyncJobReapResult{settled,pendingJobIds,completion}。**job 事件驱动**（c45bbd63ce）——onJobsChanged(changed, watchedIds)+widgets.subscribe（wait.ts:550-551）替代轮询，PROGRESS_COALESCE_MS=500 合帧；watch/unwatch 抑制自动投递、unwatch 未消费重新入队（job-manager.ts:874-904）。live 输出流：AsyncJobProcess.streams（:239）→proc://<id>/streams；job-widgets spec 生成（SourceLineReader 游标/validateJobWidgetSpec dry-run/便宜模型 forced respond）。

**本仓现状**：toolConcurrencyScheduler.ts:33-39 wait/wait_agent/TaskCreate/TaskOutput 均在 shared 白名单 → **同批 [wait, TaskCreate] 并行问题未修（P9-19 成立）**；waitKernelLadder.ts:6 顶层 300_000 恰等于缓存 TTL（无 240s 档与 60s 余量）；已具备事件唤醒/settle 窗口/watch-unwatch/四方竞速；缺失 job-widgets 全链路、live 输出流、owner 有界 reap。

**可直接回灌清单**：① wait/wait_agent 移出 shared 白名单改 exclusive（一行+测试）；② 阶梯改 [5s,240s]+顶层余量公式；③ AsyncJobReapResult 有界 reap 模式；④ onJobsChanged+widget subscribe 合并进度（已有 subscribeJobs，补 widget 通道）。widget spec/输出流另立任务。

---

## 7. 路 7：审批与权限模型

**上游机制**：approval.ts 四档 ApprovalMode（always-ask/always-ask-cached/write/yolo，:43）；三层决策链 tool approval→user policy→mode tier，restricted folder 强制 prompt（resolveApproval :356-380）；policyKey 记录命中规则键（:114-125，denyError :591-600 提示改哪条配置）；**legacyName 只继承 deny/prompt 不继承 allow（fail-closed :397-407）**；cached 模式按 coveringGrantKeys 目录/目标授权（:168-212）；sessionApprovalScope 仅 mode 源 prompt 可会话授权、override/restriction 源永不记忆（:580-586）。session 审批记录（19.1.0）：tool_approval_requested/resolved 条目，**请求先落盘再开 prompt**（tool-approval-records.ts:41-52），写失败不影响审批；pending 以 resolution/tool result/parentToolCallId 收口。tool-command 审批门：resolveToolTier 记录嵌套工具 tier（tool-commands.ts:447,469）。ask 单 form（19.1.0 breaking）。19.2.0 安全项：pending approval 可安全编辑；refused/pending 调用重试不重放（4c063fac39 配对后再 abort）；模型不再未经要求提交（d1d9269b9a，commit guidance 加 "When committing" 前缀）。`..name` 修复 approval.ts:494-497 委托中心检查。

**本仓现状**：approvalPolicyStore（electron-store，仅工具名级 autoApprove）；规则引擎 toolPermissionRules+policyKey（ideChatService.ts:6936-6960/8998）；审批卡 ToolApprovalCard（会话范围勾选+始终允许）；审批落盘 toolApprovalRecordHost+agentInteractionCore.ts:46-71（已有）；approvalTargets.ts:267-274 **已镜像 ..name 修复**；askToolSchema 已对齐单 form。

**对齐清单**：**P0——排查轮次重试路径是否重放 refused 工具**（4c063fac39）；P1——目录/目标级 grant 键（approvalDirectoryKey 已有基础）、重载后审批卡可改参或撤销；P2——legacyName fail-closed 继承、提交 prompt 加条件前缀防模型自行 commit、审批请求先于卡片下发（观察者异步链改顺序保证）。

---

## 8. 路 8：提示词体系

**上游变化**：system-prompt.md——Tool Commands 消歧（L88）；**Tool Policy 拆出 Direct entry**（点名文件第一轮就读、点名符号直接搜；禁止探索式 ls/find/cat/git log）**与 Single-pass edits**（含既有测试断言在内一次性批量编辑，禁止重读/重 grep 确认）（L100-104）；Exploration 增补 import/config 派生路径解析、禁止扫 `/`/`~`/祖先目录（L138-152）；ovnfs 工作流重写（land --rebase/--markers、apply 展平）。project-prompt.md L60-61：yield 前必须"最后一次编辑后验证一次"，回复必须命名所跑检查及结果。leftover-processes.md 新增（yield 时 system-reminder 列遗留进程要求注册或 kill）。perturbation：句/子句池化+词树 search&replace、MEMO_LIMIT=512 LRU、install-id sha256 选变体（每安装稳定）、池 ~17k→33k 行。**三个实测数据**：a0fe58a4d9 回复命名检查（Sonnet 17/20→20/20）；842da38ae5 verify/optimize/measure 不拓宽+秒级微基准（Terra 7.9s→0.1s）；9ce2ece7b3 ripple 规则移入 critical（Opus 3/8→8/8）。

**本仓对应面**：systemPromptAssembly.ts 自维护（稳定段/易变段/轮次块），无上游式主模板；AGENTS.md 经 contextFiles 透传；agents/{terminal,desktop,wallpaper}/prompts/*.md 子代理自维护。

**可对齐清单**：一次性验证+回复命名检查（a0fe58a4d9）→ 本仓规则全文块吸收；verify/optimize/measure 不拓宽+秒级微基准（842da38ae5）→ 同上；ripple 断言规则（9ce2ece7b3）→ worker critical 等价块；Direct entry/Single-pass edits/Exploration 路径 → 子代理提示词；leftover-processes 提醒 → 本仓 bash 执行面；perturbation 反指纹优先级低。

---

## 9. 路 9：skills/context 行为增补（P9-04/P9-05 设计增补）

**P9-04 Skills 单管线增补（4 点）**：
1. `/skill:` 词法独立模块——skill-tokens.ts:8 SKILL_TOKEN_RE（空白边界、namespace 仅一层斜杠）；:29 allowsSkillTokens（开头 /skill: 放行、其他 / 命令排除、`!`/`$` 本地执行 sigil 排除）——单管线内联解析必须含此语义。
2. pluginRoot 注入与正文替换——skills.ts:64-68 Skill 新增 pluginRoot、四处加载点透传 _source.pluginRoot；:867-876 loadSkillPromptBody 读正文时 substitutePluginRoot 替换 `${CLAUDE_PLUGIN_ROOT}`/`${OMP_PLUGIN_ROOT}`；internal-urls/skill-protocol.ts:285-292 `skill://` 读 Markdown 同样替换（非 md 原样）。
3. 描述压缩 offline 约束——skill-descriptions.ts:82-109 cfgOffline 时仅用会话 provider 池、无则不发送；getSessionProvider 选项（:74）从当前模型接线（sdk.ts:2630/4404）。
4. 描述库初始化串行化——skill-descriptions.ts:339 SkillDescriptionStore.open 全程 withFileLockSync，防两连接切 WAL 报 SQLITE_BUSY。

**P9-05 Workspace 上下文增补（5 点）**：
5. contextFiles.extra additive 已含于 6f3c——capability/context-file.ts:45 additive 键 `scope:additive:<abs>` 不占 scope 槽；discovery/custom-context-files.ts:74-92 worktree 主检出同名 extra 二次读取、:94-108 用户级。
6. 发现结果合并统一——discovery/helpers.ts mergeLoadResults（525614994f），19 个 loader 统一 items/warnings 合并——P9-05 capability 汇总应同构。
7. 路径 containment 修复——9daa97f7e1 pi-utils `..name` 子路径视为根内，影响 resolveContainedPath（skill:// containment 与 scope 判定），需随 worker 升级带入。
8. 规则重建持久化——sdk.ts:4465-4472 rebuild 时 loadCapability(rule) 必须传 extensionRoots+disabledExtensions，否则 config overlay 的 extension 规则重建即消失（bdede77249）；be9c045ff4 session 级 disabledExtensions 加入启动发现（同 overlay 规则不同 session 设置互不串）。
9. ACP skill prompt 携带图片——b2dfb6d6ab4 acp-agent.ts #tryRunSkillCommand(record, text, images)，promptCustomMessage content 为 [text,...images]。

---

## 10. 路 6 补充：P9-19 汇总

见第 6 节。核心：wait concurrency="exclusive"（wait.ts:320-321）+ 阶梯 [5s,240s]+agentWaitTopMs 公式（min(cacheTtl-60s, 30min)）+ AsyncJobReapResult 有界 dispose + onJobsChanged 事件驱动——四件全部可直接回灌本仓 toolConcurrencyScheduler/waitKernelLadder。
