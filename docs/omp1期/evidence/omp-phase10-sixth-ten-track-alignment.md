# 第十期第六轮十路探索：provider/catalog 全量、错误分类全表、行为风险清单、snapcompact 核查、设置面、thinking/路由、xd:// 适配设计、relay E2E、LSP 设置核对、性能基线方案

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`（npm 19.2.1）。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：10 路只读并行。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md) 升级执行与回灌排期。

---

## 0. 十路任务与主结论

| 路 | 范围 | 主结论 |
|---|---|---|
| 1 | provider/catalog 全量 | 111 auth KDL / 106 provider 规则全景；新增 anthropic-long-lived、pi-native discovery、otari 重写 |
| 2 | 错误分类全表 | 上游 7 项变化；本仓 llmErrorClassifyCore 缺 7 类规则需补齐 |
| 3 | 行为风险清单 | 高危 3 项（xd:// 消失/中断后台化/rewind 开新 session）、中危 5、低危 3 |
| 4 | snapcompact 核查 | **完全兼容**（包零源码改动）；唯一候选适配=compactionMethodOrder 补 soft 隐式追加 |
| 5 | 设置面 | 本仓设置消费极窄（isolated 透传）；上游全部变化**无需强制适配** |
| 6 | thinking/路由 | 本仓 ThinkingLevel 枚举缺 minimal/xhigh（coerce 折叠丢精度）；4 个适配点 |
| 7 | xd:// 适配设计 | 本仓 xd:// 是自有实现非上游依赖；分三类处置（重写/清理/改名） |
| 8 | relay E2E 设计 | 升级触发链确认（installedOutdated→upgrade→reloadWhenIdle）；ungroup 已在 v2 扩展实现，值得补单测 |
| 9 | LSP 设置核对 | **本仓 8 键与 19.2.1 完全一致，零适配缺口**（lsp/settings.ts 区间零改动） |
| 10 | 性能基线方案 | omp-baseline 脚本 + YUNA_CHAT_LATENCY_TRACE 可复用；三组回灌的锚点×方法×阈值全设计 |

---

## 1. 路 1：provider/catalog 全景（19.2.1 时点）

111 个 auth KDL / 106 个 provider 规则（packages/catalog/src/compat/rules/）：
- **OAuth 授权码类**：openai-codex、anthropic、anthropic-long-lived（新增，1 年 token 免刷新）、google-antigravity、devin、gitlab-duo(+agent)、zai-coding-plan、stencil、openrouter（OAuth 换 key）。
- **Device-code 类**：kimi-code、muse-code、factory-droid、xai-oauth。
- **Custom hook 类**：github-copilot、cursor、kiro、antigravity-cli、google、mistral、perplexity、snowflake、xiaomi、alibaba-coding/token-plan、cloudflare-ai-gateway/workers-ai、devin-cli/windsurf、kilo、openai-codex-device、otari（6f3c 后由 api-key 重写为 custom，US/EU 区域+自托管）。
- **API-key 类**（约 70）：deepseek、moonshot、kimi/zhipu-coding-plan、zai、qwen-portal、stepfun、siliconflow(-cn)、qianfan、groq、cerebras、fireworks/firepass、together、nvidia、novita、deepinfra、huggingface、venice、xai、baseten 等。
- **网关/聚合类**：openrouter、vercel-ai-gateway、cloudflare-ai-gateway、litellm、bifrost、kilo、zenmux、aimlapi、nanogpt、synthetic、opencode-zen/go、umans、yolo-auto。
- **env/本地类**：amazon-bedrock（AWS env）、google-vertex（ADC）、azure、local/ollama/lm-studio/llama.cpp/vllm/apple/web。
- **发现机制**（discovery/ 16 文件）：openai-compatible、codex、cursor(+proto)、devin(+proto)、antigravity、gemini、kiro、factory-droid、gitlab-duo-workflow、typesafe、**pi-native（新增 GET /v1/pi/models）**。

**凭据存储模型**：SqliteAuthCredentialStore（bun:sqlite，schema v8；auth_credentials 表 + 软删 tombstone + blocks 表按 provider:type+scope 存限流冷却 + refresh lease 跨进程续租 + usage history/cache）；凭据两型 api_key/oauth，来源链 runtime→config→oauth→api_key→env；AccountPolicies 按 email/accountId/projectId/orgId 匹配（priority/reservePct 默认 10%/reclaimAbovePct）；rank.ts 按 blocks→plan→service tier→额度排序做 tier 偏好。

**对比 6f3c**：新增 anthropic-long-lived、discovery/pi-native.ts、wire/otari.ts；重写 anthropic OAuth refresh（platform.claude.com/refresh-expires-in/dead-grant/5min 窗口）与 otari login；数据更新 zai/zhipu GLM-5.4（1M ctx+vision）、opencode-go jev-1.13-free、copilot/bedrock/aiand 规则修订、models.json 全量再生成。

---

## 2. 路 2：错误分类对照与对齐动作

**上游分类器**（packages/ai/src/error/）：
- flags.ts 位图：401/403→AuthFailed；429/402(账单 body)/额度文案→UsageLimit；429(限流措辞)/5xx/超时/流截断→Transient；**终端 4xx（非 408/429）强制终态、身上的瞬态措辞不改判**；413→PayloadRejected；超上下文→ContextOverflow；模型权益拒绝→AccountPolicy；另有 Grammar/FastModeUnsupported/CacheControlUnsupported/OAuthExpiry。
- rate-limit.ts：parseRateLimitReason 优先级（GoogleRPC 结构化>quota reset/零额度>中文额度>并发>容量>账户限流/订阅墙>TPM-RPM 瞬态>通用额度>5xx）；CONCURRENT_LIMIT 非 402 不轮换；Devin 403/无状态 trailer 可轮换。
- auth-classify.ts：token-refresh/OAuthError→刷新重放；401/403、用量上限、账号策略→轮换凭据；Cline surface-gate 403 与并发上限排除；Copilot 403 不清凭据。

**6f3c 后 7 项变化**：Devin 周/日额度文案→USAGE_LIMIT；OpenRouter 402 in-flight 预扣（不算账单墙，按 retry-after-ms 等待）；antigravity Unknown model ID→AccountPolicy（mismatch 不动凭据）；OAuthError.definitive 双向判决优先于文案启发式；Anthropic 403 "OAuth token has been revoked"→按 401 刷新；org 拒绝不进轮换。

**本仓现状**：providerCompatRegistry.ts 只做请求整形（无错误分类）；实际分类在 core/llmErrorClassifyCore.ts + ide/session/providerRefusalCore.ts + core/streamErrorHandler.ts + ide/chat/autoRetryGateCore.ts；已有 GoogleRPC/CN 额度/DashScope 节流/零额度头/429-402 决策/并发排除/退避分级/同模型重放安全门。

**对齐动作表**：Devin 日/周额度正则（补）；OpenRouter in-flight 排除（补）；模型权益拒绝层 antigravity/Codex/Cursor/Anthropic404（**新增**）；OAuthError definitive 判决通道（补）；403 子类细分（revoked→刷新、org 拒绝不轮换、Copilot/Cline 豁免）；终端 4xx 禁止瞬态措辞改判（补终态否决）；BUDGET_EXCEEDED(LiteLLM 422)/free-models-per-day/账号级 403（补正则）。落点：llmErrorClassifyCore.ts、providerRefusalCore.ts、autoRetryGateCore.ts。

---

## 3. 路 3：用户可见行为风险清单（18.20.2→19.2.1 累计）

**【高】**：
1. **xd:// 消失**（19.1.0）：`agent.xdevTools/xdevDocs/xdevInlineDevices` 设置项、approvalSummaryCore.ts 审批卡解析、teamToolPoolCore/seancePolicyCore/delegationCore 的 "read xd:// 清单→write" 模式、dapToolSession 设备档位、systemPromptAssembly、xdevDispatch.ts 卡片投影——设置页文案、审批卡格式、子代理工具面文档均需适配（详见路 7）。
2. **中断后台化**（19.2.0）：abort 后 bash/eval 转后台继续跑并仍产生工具事件；ideChatService interrupt 语义与 asyncJob/卡片终态逻辑需确认"中断≠终止"的用户感知与文案。
3. **rewind 开新 session**（19.2.0）：本仓 rewindHost/chatRpc/session store 以 session id 锚定，rewind 后 id 变化影响续跑、collab、恢复列表文案。

**【中】**：工具排序稳定化（升级后首个请求 prompt cache 失效一次，"第一次变慢"一次性）；task 卡片取消文案识别；`--no-tools` 收紧（启动路径功能面收窄，文档更新）；eval.tools.enabled 默认关闭 + task.crossInstance 默认开启（设置目录补两项开关）；ask 改单个 HTML form RPC（审批/ask 卡片改整表单处理）。

**【低】**：providers.fetch 三值收敛 local（设置枚举适配）；relay 独立命令移除（本仓自研 relayCore 不受影响，仅引擎目录内扩展需随 worker 重装一次）；agent_end/agent_pause 生命周期语义（abort 同时结束 paused run，chatRpc 终态判定回归项）。

未发现本仓使用 chatOnly。回归重点：审批卡 xd:// 解析、rewind 后 session 连续性、中断后事件流、eval 工具开关。

---

## 4. 路 4：snapcompact 消费核查

**完全兼容，无需适配**：上游 packages/snapcompact 区间仅 2 文件 +4/-2（版本号+CHANGELOG），**零源码改动**，五符号（compact/getPreservedArchive/historyBlocks/viewWithoutFrames/FRAME_TOKEN_ESTIMATE）签名/行为/导出不变。本仓 ideToolWorkerFrames.ts:263-302 调用方式与上游现签名逐项一致；package.json:29 已固定 19.2.1；snapcompactReaderViewCore.ts 纯本地不触包 API。packages/agent/src/compaction 区间仅 1 行（openai.ts:958 补 compat 头）。

**唯一候选适配点**（非兼容问题）：本仓 compactionMethodOrderCore.ts:4 默认链已含 soft，但未复刻上游 4ca50193cd 的"用户自定义 methodOrder 缺 soft 时隐式追加 + 按 fallbackMethodIndex 回退"逻辑（session-maintenance.ts，手动 /compact 与 plan approval）——如需对齐上游手动压缩行为可补。

---

## 5. 路 5：设置面核查

**本仓消费极窄**：ideToolVendor.d.ts L58-59 仅声明 `Settings.isolated(点分键 overrides)`，settings 以 unknown 透传；写入点三处（lspSettingsRuntime 8 键、evalAutoBackgroundSettings 2 键、capabilitySession 的 browser/computer 组）；合并点 ideToolWorkerRuntime.ts L83/L151；主进程 sessionOverridesCore.ts 仅监听 lsp.* 段。**无 setupVersion 迁移机制**（yuna 设置走自有 store，与 omp config.yml 分离）。

**上游变化逐项判定**：bash.reapBackground 默认 true（唯一候选动作：可在 mergeSessionSettingsOverrides 注入 false 关闭，否则无动作）；tui.vim* 四项（worker 无头无影响）；tier.* 迁移（本仓从未写该键，自动迁移）；computer.takeover（新默认与旧行为等价）；eval.tools.enabled 默认 off（本仓未启用 kernel tools）；task.crossInstance 默认 true（worker 不走该通道）；setup-version=3（本仓不进 wizard）；pollFile 500ms（isolated 优先级不受影响）。**结论：全部无需强制适配。**

---

## 6. 路 6：thinking 与模型路由适配点

**上游变化**：thinking/levels.ts（off+minimal/low/medium/high/xhigh/max+auto，缩写 med/xhi；AUTO_THINKING 哨兵不进 provider effort）；auto 分类器 clampAutoThinkingEffort 低限 Low、resolveProvisionalAutoLevel 占位=defaultLevel 否则 High 硬顶 XHigh、771696bdda 模型切换 epoch 丢弃迟到分类；`^` 提及去前缀（/model /switch /prewalk 均接受）；agent://model|effort 写入（effort 走 parseCliThinkingLevel 含 auto，候选按 effort ceiling 过滤）；replaceModelRoles/previewModelRoles（批量替换+预览不落盘）；roleModelCandidates 统一候选规则；prewalk escalate/@initial；/fast 按 family 拆 tier.openai/anthropic/google/subagent/advisor/devin（openai 含 ultrafast 共 7 值）；model_change.fallback{from,trigger,reason}。

**本仓适配点（4 个）**：① `controlType.ts:68-74` piProvider/piModelId 无 effort 字段，若对齐 `provider/id:effort` 后缀选择器需扩展；② yuna 面板 `ipcTypes.ts:20` ThinkingLevel=auto|off|low|medium|high|max **缺 minimal、xhigh**，`coerceThinkingLevel` 把 minimal 折叠成 low（丢精度），i18n 缺标签（codeCli 对话框已有 xhigh）；③ auto 兜底口径不一致（一处回退 auto、一处回退 high；上游=provisional ≤xhigh + epoch 防护），统一语义与 stale 分类防护；④ 模型/角色设置 UI 接 preset/role 时支持 replaceModelRoles 批量写与 previewModelRoles 预览；prewalk 设置增加 escalate 与 @initial 选项；fallback 原因展示消费 model_change.fallback；fast/tier 开关按 family 分档展示。

---

## 7. 路 7：xd:// 适配设计（高危项细化）

**现状判定**：本仓 xd:// 是**自有实现**（自建协议栈，仅借用上游词汇），真正依赖 worker 内嵌 xd:// 行为的点极少。三类：
- **A. 本仓自有实现（需重写/清理，非自动消失）**：协议栈主体 ideXdevCore.ts（~900 行）/ideXdevRuntimeCore.ts/ideXdevProtocol.ts/ideXdevMountPlanCore.ts/ideXdevMountNoticeCore.ts/ideToolLoadModeCore.ts；消费接线 ideChatService.ts:468-501/16031/16133/16554/16703/17972-17976/21772-21810、ideNativeTools.ts:836-853（xd://resolve/reject→worker 预览决议）、ideUrlDispatch.ts:469-484、approvalSummaryCore.ts:70-80（审批卡文案）、chatHistoryReplayCore.ts:236、urlCompletionRpc.ts:54、prewalk 两文件；渲染层 xdevDispatch.ts+XdevToolCallCard.tsx+ChatMarkdown.tsx:28-33+agentChatSegments.ts:127/1540；设置五件套（catalog:213-215/registry/SettingsAgentBehaviorPanel.tsx:327-370/persistence:236/types:372）；提示词 system-base.md:47、ide-core.md:41/59；目录 JSON ide-tool-catalog.json:190,531；e2e 三例。
- **B. 随 worker 升级自动变化**：BUILTIN_TOOLS/Settings 来自上游包自动切 tool commands；ideNativeTools.ts:838 拦截的 `write xd://resolve|reject` 失效（改拦上游新命令 resolve/reject 或放行 bash）；catalog JSON 需重新生成。
- **C. 纯注释词汇**：teamToolPoolCore.ts:10、seancePolicyCore.ts:16、delegationCore.ts:11、dapToolSession.ts:37、lspToolMapping.ts:100 等 6 文件——逻辑是本仓只读名单/档位函数，改名即可。

**上游替代形态**（settings.ts:1122-1182）：tools.commands(bool 默认 true，`<tool> --help` 出 schema 派生用法、args 走原 schema+原审批档；无 bash 会话全量保留顶层)、tools.commandDocs(inline/builtins/catalog)、tools.commandInline(glob)、tools.commandNotices；文档主题 xd://→help://（本仓已有 ideHelpUrlCore 同形 handler）；预览/plan 改用 resolve/reject/propose/report_issue 命令。

**适配设计**：重写到 tool commands 形态（中）——挂载计划/设备写分档/只读合成改"bash 命令派发+档位映射"（本仓 ideToolCommandShellCore 已有 bash 行解析雏形可作落点）；ideNativeTools:836 拦截改 resolve/reject 命令（小）。清理（小-中）——ideXdev* 六文件删除或降级为内部路由；settings 五件套改名 agent.commandTools 等；渲染卡片改投影命令行派发（details.toolCommand）；prompt/JSON/e2e 文案更新。仅改注释/文案（微）——C 类 6 文件+i18n+css 类名。help:// 主题路由、审批分档函数（dap/lsp）、只读名单逻辑原样保留复用。

---

## 8. 路 8：浏览器 relay 升级 E2E 验证设计

**触发链**：browserRelayBoot（12s 延迟调度、external+auto+已装扩展、3 次重试）→ ensureConnectionOnce 取 engineVersion → ensureBrowserRelayExtensionUpgrade → planRelayExtensionUpgrade（installedVersion 脚本戳 OMP_INSTALL_VERSION<19.2.1 → installedOutdated → action=upgrade；未安装/协议不兼容 → reinstall；文件新运行旧 → reload；installed 更新 → none 不降级）→ installBrowserRelayExtension（源 resources/download-extension，原子写 userData）→ reloadWhenIdle（connected 且 cdpClients=0 时重载，否则 reloadPending 提示）。worker relay：startRelayServer（group=Yuna/cyan、extensionDir=engine-staging 隔离、动态端口+发现文件、回退 9224）。

**ungroup 与本仓关系**：上游 relay-groups.test.ts 用 SavingChrome 模拟"建组即保存"；本仓 v2 扩展（resources/browser-relay/extension/worker/tabs.js，remove 前 chrome.tabs.ungroup、ungroupTabs 按 previousGroups 恢复）**已含该行为**，jest 仅覆盖 API 调用未复刻 saved-groups 回归——值得补单测（扩展 browserRelaySandbox chrome mock）+ E2E 冒烟；v1 扩展无 ungroup 清理仅靠断连 restoreGroups 兜底。

**E2E 步骤**：① 前置（Chrome 桌面版、browserEngine=external/auto、预装旧版扩展，status 显示旧 extensionVersion）；② 安装链（action=install，验收 userData 脚本戳=19.2.1）；③ 升级触发（action=ensure → upgrade/wrote=true，空闲重载送达，忙碌 reloadPending=true UI 提示）；④ /ext WS probe（/json/version 200、extensionVersion=19.2.1、cdpClients=0、协议字段齐）；⑤ 真实冒烟（2 标签入 Yuna 组→关 1 组仍在→关最后无残留 saved 组；用户自建组不删；陈旧空白 tab reclaim；关窗无孤儿组）；⑥ 回滚（rollbackV2/uninstallNativeHost；engineVersion<installed 时 installed-newer 不降级；无发现文件回退 9224）。

---

## 9. 路 9：LSP 设置核对（零适配缺口）

**结论：本仓 8 键与上游 19.2.1 完全一致，零适配缺口。** 依据：① packages/coding-agent/src/lsp/settings.ts 区间零改动（8 键同序）；② 本仓 lspSettingsRuntime.ts 的 YunaLspOverrides 8 键、点分映射、超时白名单 [10,20,30,60,120,300] 与上游逐键一致（enabled=true/lazy=true/shared=true/formatOnWrite=false/diagnosticsOnWrite=true/diagnosticsOnEdit=false/diagnosticsDeduplicate=true/requestTimeout=10）；③ 区间内 LSP 变更均为内部行为不涉设置键（tsserver fallbackPath 注入、空闲回收检查器+5 分钟空闲文档关闭 OPEN_FILE_IDLE_MS、inotify 预算微调）；idleTimeoutMs 是 lsp.json 工作区配置项（非面板键，先于区间存在，如需暴露可另立配置项）；④ ideToolVendor.d.ts 声明面与 19.2.1 导出面仍匹配。

---

## 10. 路 10：性能基线实测方案（P10-08/11/12 前置）

**可复用工具**：scripts/omp-baseline/（run.ts/scenarios.ts/runtime.ts/metrics.ts：真实启动 IDE+CDP 默认 9225、OMP_BASELINE_CDP_PORT 可覆盖、TTFT/时长 P50/P95 聚合、落盘 JSON）；主进程开关 `YUNA_CHAT_LATENCY_TRACE=1`+`SAMPLE=1` → `chat:latencyMetrics` RPC（可查 assemble/contextBuild/tokenize/persistUser，九期 820/896ms、132ms、189ms 出自 evidence/ide-kernel-latency-cache.md）；ChatMarkdown.tsx:725-742 已有 parsedSegments performance.now() 采样钩子。

**锚点×方法×阈值**：
- **P10-08 渲染三件套**（ChatMarkdown.tsx:656/671、WidgetStreamingBlock.tsx:85、AgentChatPanel.tsx:1328-1404）：锚点=每 delta remark 重解析 ms、React commit 次数、流式期 p95 frame、>100ms longtask 数。方法：CDP Runtime.evaluate 注入 PerformanceObserver(longtask)+统计 window.__mdSamples（复用 :727 计时），固定长 markdown 提示词触发 5k 行回复采样 3 轮。阈值：每 delta 解析 p95 较基线 -90%（<5ms）、frame p95<16.7ms、无 >100ms longtask；改后对比帧缓存命中次数（Symbol 挂帧命中≈已完成块数）。
- **P10-11 轮询改事件**（useAsyncJobs 2.5s/knowledgeProgress 1.5s/2s/useGitAutofetch 5s 等）：锚点=60s 空闲窗内各通道轮询请求数、事件驱动后进度 UI 延迟。方法：CDP Network.requestWillBeSent 计数器（前后各测 60s）+ nodeServer metrics:audit。阈值：空闲轮询 -80%、进度端到端 <500ms（合帧预算）、兜底轮询保留不计回归。
- **P10-12 延迟 import/分片**（main.ts ~80 静态 import、ideChatService 40+、sessionTranscriptIndexStore.ts:461、KnowledgeStartupRecovery、pluginRegistry.ts:427）：锚点=launch→nodeServerPort 就绪耗时（runtime.ts ready 探测）、主进程导入图模块数、rebuildIndex 单片最大阻塞、首轮 assemble/TTFT（回归守卫）。方法：start:debug ready.json 时间戳 + Inspector CPU profiler 启动段 + performance.now 包裹 rebuild。阈值：启动就绪较基线下降（先录基线定幅）、单片阻塞 ≤8ms、assemble 仍在 820-896ms 区间、TTFT 不劣化。

**执行步骤**：① 干净工作树跑 omp-baseline longtask+compaction 产出 omp-baseline-p10-before-*.json；② 分别录 P10-08/11/12 前置基线；③ 每组改完后同参数复测，阈值对照，差值落 evidence。
