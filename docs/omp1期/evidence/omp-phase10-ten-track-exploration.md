# 第十期十路并行探索：TUI 重建、工具面、AI/Provider、会话运行时、性能、安全、MCP/扩展、Web/电脑、VCS、新子系统与升级路径

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`（19.1.0 → 19.2.1，828 提交，4637 文件，+450077 / -397534）。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：10 路只读并行调研（因并发槽限制分两批接力），全程只读，未写任何源码。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md)。

---

## 0. 十路任务与主结论

| 探索线 | 主结论 | 影响 |
|---|---|---|
| TUI 重建与 UI 架构 | 重建是渲染层革命，RPC wire 仅 +10 行；数据面只有队列/中断/bash 结果三处行为级变化 | P10-04 |
| 工具面与执行引擎 | 中断后台化 detachTools、bash movedCwd/errexit、computer.takeover 更名、工具排序稳定化 | P10-04/P10-13 |
| AI/Provider/Auth | Claude OAuth 刷新重写、tier 感知凭据选择、model_change fallback 字段、网关 unary/routes | P10-02/P10-10 |
| 会话与 Agent 运行时 | Laps 结构化日志、AgentLoopError、detachTools、provider-slots daemon 共享 | P10-06（回灌 P9-11/P9-12） |
| 性能专项 | 28 个 perf 提交；渲染三件套、事件驱动 wait、5s TTL+补读、分片预热、延迟 import | P10-08 |
| 安全与凭据 | MCP OAuth 403 step-up（07b10d5353）、computer.takeover 门控、bun shim 不可变发布、`..name` 路径包含修复 | P10-03/P10-11 |
| MCP/扩展生态 | host 架构稳定，4 组 cherry-pick 补丁；pi-tui 重建 breaking 与本仓无关 | P10-09 |
| Web/电脑/voice | crates/web Rust reader 引擎（106 文件）、providers.fetch → `local` 破坏性变更、xai-stt/tts | P10-12/P10-13 |
| VCS/工作区 | commitReconciled 原生化下沉（64df5e86f34）、大文件切块（27572fe3d9e）、status line 去 watch 轮询 | P10-05 |
| 新子系统/升级路径 | npm 19.2.1 已发布（11-25），路径 A 恢复且成为首选；LSP/daemon 各 15 提交大改 | P10-01/P10-07 |

---

## 1. 调研线 1：TUI 重建与 UI 架构

**变化脉络**：重建由单一巨提交 **7784896434**（feat(tui)!: rebuilt the terminal ui as a reactive pi-tui）完成：`packages/tui` 重写为响应式 JSX surface，双后端渲染——原生 **Tern**（TSP，Tern Surface Protocol）或 terminal-row。伴随大搬家：原先放在 `pi-tui` 里的非 UI 逻辑（chat/messages、thinking、job-widget、todo、goal、status-line/context-usage 等）回迁进 `coding-agent/src`，并新建 `modes/view-model/`（145 文件，+18441/-10861）与 `modes/interactive/` 分层。其后约 150 个 follow-up 提交几乎全是渲染修复（IME 边框、fence 行结算、tern 焦点/滚动）与性能（减少重绘、懒加载）。

**关键提交**：7784896434（重建）；796eebc36f / ed59b2f051 / 7ab0efbeab（tern surface 恢复与事件解码）；b9593b8d2a（队列输入保留展示直至 transcript 记录）；79ed8f2d32 + d514f0660c（interrupt-and-send 时 `detachTools`，`agent-session.ts:12803`）；cc3a18faa4（bash 结果新增 `movedCwd`/`errexit`）；c1ae78e924（rewind 改为进入新 session）；f9e376917c / 83becf4dbb（编辑提示前停止活跃 turn、禁止回放被剪枝的 reasoning note）。

**数据面影响判定**：
- 与我们无关（纯 TUI）：packages/tui 全部、modes/interactive、view-model 渲染层、job-widgets 可视化（`tools/details/job-widget.ts:106` 仅渲染层未进 RPC wire）、turn states/streaming fence 渲染、tern 事件。
- 影响消费数据面（少而明确）：
  1. `queue_update` 事件与 `RpcSessionState.queuedMessages.liveSteered` 语义收窄改写（`rpc-types.ts:222-232`、`agent-session-events.ts:112-124`）：liveSteered 现在也计入"即将进入下一请求"的 steering；队列项在被 transcript 记录前保持列出。
  2. RPC abort 行为：有排队输入时 abort 带 `detachTools:true`，工具后台化继续产出（`rpc-mode.ts:2293-2300`）。
  3. wire schema 增量字段：tool result `movedCwd`/`errexit`（`rpc-wire.schema.json:2891-2900`）。
  4. RPC theme 接口由 `Theme` 改为 `ExtensionTheme`（`rpc-mode.ts:1882-1890`）。
  5. `rpc-wire.generated.ts` 仅 +10 行——RPC 会话事件协议本身基本未变；messages.ts 新增导出 `PLAN_MODE_CONTEXT_MESSAGE_TYPE`。

**建议**：P0 无；升级到 19.2.x 时必须适配 `queue_update`/liveSteered 新语义（P10-04）；rewind 变开新 session 需对齐 session 树消费（P1）；bash 结果增量字段展示与 ExtensionTheme 对齐（P2）。

---

## 2. 调研线 2：工具面与执行引擎

**工具面变化清单**（packages/coding-agent/src/tools，167 文件 +9377/-1801）：
- **中断后台化**：d514f0660c、79ed8f2d32 — `Agent.abort` 新增 `detachTools`，`AgentLoopConfig.detachSignal`（packages/agent/src/agent-loop.ts:3987、types.ts:339）在 abort 前触发协作式 steeringSignal，运行中的 bash/eval 自动转后台 job 而非被杀；Esc 带排队输入、RPC `abort_and_restore_queue`（modes/rpc/rpc-mode.ts:2299）均启用。
- **bash 会话状态上报**：cc3a18faa4 — 结果新增 `movedCwd`/`errexit`；approval reinterpret 正则修复跨空白误判（705d030691）；heredoc 续行修复（362e328e68）；后台 job 提示词含 kill deadline（tools/details/bash.ts:13）。
- **ast-grep**：79cc8c03c5（new/--inspect）、35caeece4a（test）、92489ec363 — 截断时 details 返回 `nextSkip`（tools/ast-grep.ts:383）。
- **wait**：c45bbd63ce — 进度由 500ms 轮询改 job 事件驱动；主 agent 广播可中断 reply wait。
- **computer**：925fc00609 — `computer.backgroundFallback`→`computer.takeover`（fallback/foreground/always/refuse），snapshot 字段改名（tools/computer/protocol.ts:25）。
- **fetch/read**：791261a9b9 — fetch 瘦身 1500 行，HTML 解析换统一 Rust reader（crates/web）。
- **其他**：非内建工具按名排序 `presentationOrder`（tools/builtin-names.ts:144，稳定 prompt cache 前缀，#20327）；host special tools 上报为 builtin（81ecf05fc1）；ToolError 自定义 `render()`。

**原生层**（crates，281 文件 +82516）：进程内 Perl 5 解释器（966d4c360a，约 3 万行）；sed/tail/stat 大改；direnv 去外部依赖（e38f7f6b56）；fd -exec；`time -l/-v` 资源工具（280493ae52）；超时/中止时整族进程组 kill 防 setsid 孤儿（c8fecf2d67）；`$!` 真实 pid（2a2dd35903）；残留 bash 回收 + o2ctl 服务（db0979e973）；`Process.executableName()`/`killGroup`（be79a60d74，crates/natives/src/ps.rs:109）；sloppy 外来 update hunk 精确放置（f53e423de9）。

**数据面/协议影响**：RPC wire schema 新增 `movedCwd`/`errexit`（modes/rpc/wire/rpc-wire.schema.json:2894）；中断语义变化（工具后台化 + follow-up 注入）；computer.takeover 更名；工具数组排序变化影响升级首版请求前缀（缓存失效一次）；ToolError 文案、ast-grep `nextSkip`、wait 广播中断为行为微调；fetch 引擎、perl/time/进程组 kill 对协议透明。

**建议**：P0 — 升级 19.2.1 时回归 RPC 中断路径（detachTools 后台化 + follow-up 注入）、bash 结果新字段解析兼容、computer 设置迁移；P1 — approval/heredoc 修复随升级生效、`nextSkip` 翻页与工具排序缓存一次性失效；P2 — perl/time/ast-grep 子命令、进程组 kill 等 native 增强仅更新能力清单。

---

## 3. 调研线 3：AI 协议层、Provider 目录、Auth/凭据

**Auth 模型变化**：
- **tier-aware 凭据选择**（401b81cdc5）：请求带 service tier 时优先选提供该档的 OAuth 账号（Codex `accountAccess.service_tiers`、Claude fast-mode），再看 API key；`/fast` 拒绝按凭据记录而非全局关闭。select.ts(+243)/cascade.ts(+228)/blocks.ts(+122)/rotation.ts(+117)。
- **Claude OAuth 刷新重写**（611ab7a8a2/9bc1470158/c2dd6bcf779/a12eb1023c）：改按 Claude Code 2.1.332 方式 POST platform.claude.com/v1/oauth/token，KDL 新增 `refresh scopes/window-ms/dead-grant`；OAuthError 携带 RFC6749 code+grant verdict（error/oauth.ts）；刷新失败与 provider 拒绝 block 分离，恢复后清 backoff；org 拒绝登录不入 rotation（3420648fb1）。
- Anthropic 1-year login 带 `refreshExpires`（auth/types.ts），usage 据此提前告警。

**Catalog/Provider 变化**：新 provider **Refuseless**（b5a4fb45f8，key 级 live discovery）、**ArkaneCloud**（5200b3ab4a，credential-scoped discovery）；**Z.AI coding plan discovery**（dde0a31d7c）+ **GLM-5.4**（ced3f04655，强制思考 ladder）；opencode free jev 判定路由（f73d0a7662）；exclude-models 改在 ingestion 生效（f31c626895）；Devin `/fast` fast lane uid、fusion 折叠（0ba99d7b35）；静态指纹 memo（a96d3dc418）、revision 后缀索引（7199c844d6）。

**协议修复清单**：kimi/qwen tool-call healing 泛化到 responses route（286a41350d9）；dsml 流式 healing（3007af4c177）+ 尾巴剥离/replay 清理（754b60f687a，utils/dsml-leak.ts）；xai-stt runner + xai-tts speed/pcm/60k（4853cea513）；deepseek 流式只扫新文本（c5e3d012854）；session affinity headers 统一（71ac07b36a）；网关 unary.ts 新增（68c6263b12f + f1fada3301d ValidationError→400）、`GET /v1/pi/models` roster（d9e1abacb3）、pi-native 保留自定义 Authorization（369ca431533）；antigravity unknown-model 轮换（0b2509d338a）；Devin 402/额度轮换（a28d947a726）；openrouter 402 in-flight 预扣（65f6e4dbc8）；fallback `model_change` 携带 `{from,trigger,reason}`（32707b85d7）；span `gen_ai.response.model` 报实际服务模型（87e776d87e/e95742ecc7）。

**本仓影响与建议**（worker 锁 18.20.2，build/ide-tool-poc/package.json:6）：
- **P0**（升级 19.2.x 时）：OAuth refresh 协议变化直接冲击 `src/main/utils/aiRuntime/ide/chat/providerTokenRefreshCore.ts/providerTokenRefreshService.ts/providerOAuthDiscovery.ts`，需同步 dead-grant 判定与 refreshExpires；错误分类变化需对齐 `aiRuntime/compat/providerCompatRegistry.ts` 对 402/UsageLimit/Flag.AccountPolicy 的映射。
- **P1**：`model_change` 新增 fallback 字段 — `ide/chat/contextOverflowFallbackCore.ts` 及会话条目渲染需消费 trigger/reason；`GET /v1/pi/models` roster 可替代本地 models.yml 同步；yunaPanel `modelBridgeCatalog.ts` 补 refuseless/arkanecloud/glm-5.4。
- **P2**：session affinity 头、gen_ai.response.model 遥测口径、GLM-5.4 thinking ladder。

---

## 4. 调研线 4：会话 Session、Agent 循环、compaction、subagent/wait

**Agent 循环变化**：
- **Laps 分阶段结构化日志**（2ceccd5d41）：agent-loop.ts:1305-1430 新增 deliveryLaps（steeringMs/resumedToolsMs/pausedMs/syncContextMs/prepareProviderMs/beforeModelCallMs）；agent.ts:1070 合并出队钩子并记 hooksMs/prepareMs；agent-session.ts:9841/9906 记"Queued task prepared"与"Agent start prepared"。
- **中断不杀工具**：types.ts 新增 `AgentLoopConfig.detachSignal`（agent-loop.ts:4025）；`Agent.abort(reason,{detachTools})`（agent.ts:1731），空 Enter+队列输入时先把 bash/eval 转后台再中止。
- **AgentLoopError**（agent-loop.ts:178）：软工具需求升级中止抛 AgentLoopError，标记 errorFromAgentLoop，fallback 原因记入 `model_change.fallback{from,trigger,reason}`（32707b85d7）；修复升级中止前未配对工具调用导致重试执行被拒调用（4c063fac39）。
- continue 新增 `queuedOnly`（agent.ts:1850，仅排空队列不发起模型调用）；convertToLlm 增加 model 参数、transformProviderContext 增加 signal（types.ts）；SoftToolRequirement 增加 `unsatisfiedNotice`（types.ts:155-161）；`peekDeliveringMessages`（agent.ts:1609）让已出队未落盘输入保持显示并发 queue_update。

**Session/Thread 变化**：ovnfs checkout 绑定 owning session，PI_SESSION_ID/PI_SESSION_FILE 贯通（2637ea27dc）；`/fork` window 开 Tern tab（003c84e144）；跨实例 agent messaging 默认开启（1d7c5a3a5a）；model-controls.ts 新增 selectAgentModel（074ad89ee4）；prewalk 增加 metadataResolved；reasoning 剪除/不支持时禁止重放（83becf4dbb）；session-stats 修复 token 核算（37de435f4c）；Gemini header 守卫一次性 disarm（stream-guards.ts:204,311）；sub-sessions 支持 aborted 墓碑；leftover bash 进程收割 + o2ctl services（db0979e973）；daemon：ProviderSlotBroker 经 provider-slots 模块共享跨进程 in-flight 限额，删除文件租约协议（483bfd4899，provider-slots.ts:211）；模型目录/AI provider 移出 daemon（4d77921d6a）。

**Compaction/Telemetry**：packages/agent/src/compaction 仅 1 行（openai.ts:961 远程压缩补传 compat）；大变化在 archive 侧（native transcript 扫描 + since/until、budgeted transcript 与 history:// 共用）；telemetry：gen_ai.response.model 优先 upstreamModel；@opentelemetry/api 懒加载省 ~190ms 启动；session affinity 头标准化（71ac07b36a）。

**本仓同步建议**：
- **P0**（升级 19.2.x 时破坏性面）：convertToLlm/transformProviderContext 签名变化、Agent.abort detachTools、continue queuedOnly、queue_update 语义、AgentLoopError/errorFromAgentLoop 进 turn-recovery、远程压缩 compat 透传。
- **P1**：Laps 阶段日志可直接回灌 **P9-12**；fallback trigger/reason + errorFromAgentLoop 即 **P9-11** 所需 errorId/失败轮定位，上游已有现成实现，建议按此实现而非自研；中断 detachTools 防 bash 误杀；软需求配对修复（4c063fac39）必须随 worker 版本同步。speculation 守卫与 context overrun 预判（P9-11 另一半）上游本区间无新实现，仍需本仓自研。
- **P2**：/fork Tern tab、跨实例 messaging、daemon provider-slots、ovnfs session 归属、leftover-process 收割、session affinity 头。

---

## 5. 调研线 5：性能优化专项（28 perf 提交分类）

- **启动/导入图**：b079c7c896（延迟 feature 子系统动态 import，main.ts 加载模块 2478→1501）、4d77921d6a（daemon 静态导入图 1453→263 模块，常驻内存 src 277→124MB）、ecb1839281（babel 懒加载，**已被 5af3f53b73 回滚，勿回灌**）。
- **catalog/model hub**：6e93a67974（组合后静态 catalog 持久化 models.db，按多级身份键失效）、64d77119c9（启动后 8ms 分片预热 picker，alt+p 111→14ms）、78e460a36c（预热 scope 共享给 hub）、a0210892a1（refreshIfStale 替代全量刷新）、cf72cdc70b（scope/行缓存跨开合复用，reopen 56→6ms）、667d5b5b50（模块级单槽行缓存，reopen 6→1.2ms）、4fce0dc498（ModelSearchIndex 每键一次排序）、7199c844d6（revision 后缀查找索引）、a96d3dc418（fingerprintStaticModels WeakMap 缓存）、03b9d7c3f3（无日期价格不读时钟）、3af05a791b（role 解析不组全 catalog）。
- **渲染**：09d79b70d0（已完成块渲染帧缓存在节点上，painter CPU -51%/-63%）、d8fd84b52b（sameBlock 跳过未变帧+削减环境重绘）、e66f8dc50a（status line 输入未变不渲染，4.70→1.79ms/s）、530a39e817（autocomplete 每键重算改增量候选）。
- **轮询→事件**：c45bbd63ce（wait 进度改 onJobsChanged(ids) 事件驱动+500ms 合帧，去轮询）。
- **TTL/节流**：3312978e51（vcs 重读限 1 次/5s，跳过的读由定时器补）。
- **natives/token**：4d261d9ec4（truncateToTokens 单遍原生截断）、a0bf587e11（NFC 截断下界剪枝，2.4s→9ms）、4161248f9f（NFC 规范化窗口快路径）、df02ebb830（只检查换行结尾 piece）。
- **流式**：c5e3d01285（deepseek inband 扫描只扫新增 delta）。
- **诊断**：2da54359b9（watchdog 采样 1ms→10ms+未卡顿丢弃栈）。
- **不适用**：3ece99377a/4424d2f795（perl）、de44d7472a（prompt 扰动）、dc9e7409da（D-Bus）。

**高价值实现细节**：
1. b079c7c896/4d77921d6a — 延迟加载：非启动必需子系统改 `await import()` 首用加载（`src/lsp/uri.ts` 拆分切断 daemon 对 theme/model-resolver 的传递依赖）。
2. 64d77119c9 — 空闲分片预热：`utils/sliced-work.ts` 提供 generator+END_SLICE+drainWork，8ms 时间片 idle 构建。
3. 09d79b70d0 — 节点级渲染缓存：`ui/styles/messages/assistant.ts` 用 Symbol 挂 `[kCompleted]` 帧，按 source/width/theme 键比对命中即返回。
4. e66f8dc50a/3312978e51 — 输入指纹短路：status-line 拆 session/tool/stream 三个 revision signal，computed 带 previous 比对；vcs 读加 5s 间隔+owed 定时补读。
5. c45bbd63ce — 事件驱动：`async/job-manager.ts` onJobsChanged 支持按 id 过滤，wait.ts 订阅后 500ms 合帧，删 setInterval。
6. c5e3d01285 — 增量扫描：`ai/src/dialect/deepseek.ts` InlineSpanProbe 携带 run/newline 状态续扫。

**与 58 号文档映射**：b079c7c896→P1-01/P1-02；64d77119c9→P0-01/P1-01；6e93a67974/a96d3dc418→P1-05/P0-05；09d79b70d0/d8fd84b52b→P0-13/P1-19/20；e66f8dc50a/530a39e817→P0-13/14、P0-IME2；c45bbd63ce→P1-23/P0-J2；3312978e51→P0-G1/P1-04；c5e3d01285→P1-20/P0-PR1；natives→P1-06（随升级自动获得）；2da54359b9→P2 埋点。

**回灌建议**：
- **P0（直接代码借鉴）**：渲染三件套（09d79b70d0 对应 AgentChatPanel 流式重渲染、e66f8dc50a 的 computed(previous) 模式、d8fd84b52b 的帧等价跳过）；c45bbd63ce 事件驱动模式（JobManager/工具进度、knowledge 轮询 P1-23）；3312978e51 的 5s TTL+补读（Git status 聚合 P0-G1、技能/规则扫描 P1-04）。
- **P1（模式移植）**：sliced-work 8ms 分片预热；延迟 import 拆依赖；行级缓存+revision 失效键；WeakMap 内容指纹缓存（toolsRevision 全量 hash P1-05）；增量扫描。
- **P2**：natives truncate/NFC 快路径（随 npm 升级自动获得）；watchdog 采样降频参考；**禁做**：ecb1839281 已回滚；perl/D-Bus/prompt 扰动不适用。

---

## 6. 调研线 6：安全、凭据存储、审批与权限模型

- `secrets/` 零提交无变化；`security/` 仅小改（auth.ts 统一 401 刷新判定 `refreshReasonFor`、coordinator.ts 懒加载）。
- `capability/fs.ts:11-19` 新增 `createFileReader()` 单扫描级缓存；`capability/types.ts:179-184` 新增 `pluginRoot`，Markdown 体中 `${CLAUDE_PLUGIN_ROOT}` 路径替换（#20165）。
- 审批核心 `tools/approval.ts` 无行为变更；**9daa97f7e1** 修复 `..name` 子目录被误判为越界的路径包含漏洞（`utils/src/dirs.ts` `relativePathWithinNormalizedRoot`），影响 approval/discovery/lsp 四处。
- **99f930b03c**：tool-shell 拒绝（refusal）前置列出非法 flag。
- **07b10d5353a**：MCP OAuth 403 `insufficient_scope` 走 step-up——授权后仅重试一次，请求 scope 取"已授+advertised+challenge"并集（`mcp/oauth-reauth.ts` authChallenge 通道），失败仍透传 403，**不会 fail-open**。
- **925fc00609** computer.takeover：默认 `fallback`；opt-in `foreground`/`always` 下由 omp 决策，模型传入的 takeover 参数被**拒绝并从 prompt 隐藏**（tools/computer.ts `modelChoosesTakeover`/`cfgComputerTakeover`）；旧值迁移 `backgroundFallback:refuse → takeover:refuse`。
- **db0979e9733**：bash 后台进程按 `OMP_BASH_SESSION` 跟踪，会话结束 SIGKILL `&` 进程族（nohup 豁免），`bash.reapBackground` 默认开、RPC 模式强制关。
- **bun/eval kernel 进程模型**：97352f036e（eval cell 裸 `bun` 双保险：kernel env 注入 bun shim BUN_BE_BUN=1 重入 + OMPCODE=1 标记拒绝 headless）；dc6983ba76（shim 按可执行路径哈希分目录、纯函数内容、rename 原子发布、不可变）；c23c742ba7（shim 发布失败降级启动 kernel 仍保留 OMPCODE=1 拒绝语义）；49588d022b（Python kernel 子进程补打 OMPCODE=1）；0731034680（Windows 用 `PATH` 键、跨版本保留 127 stub）。
- auth：401b81cdc5 fast service tiers（tier 拒绝记入 `service-tier:` 隔离 block scope）；3420648fb1 组织拒绝登录加 `OAUTH_ORG_POLICY_BLOCK_SCOPE`；a12eb1023c 刷新失败 block 生命周期修复；sqlite-credential-store 无加密层变化。

**本仓安全同步建议**（对照第九期 fail-open）：
- **P0**：参考 07b10d5353a 的 step-up 重授权模型——本仓 MCP OAuth state 跳过/403 直接放行应改为"challenge→授权→单次重试→仍失败透传"；safeStorage 不可用时应拒绝持久化而非明文落盘（上游"拒绝即隔离 scope"思路可回灌 clientInfo secret 明文问题：secret 不入库，仅存 token+scope）。
- **P1**：借鉴 OMPCODE=1 进程标记 + bun shim 不可变发布，给本仓 worker/eval 子进程加身份标记；路径包含检查统一到单一 `relativePathWithinRoot` 并修 `..name` 误判。
- **P2**：session 绑定后台进程收割（bash.reapBackground 模式）；computer.takeover 式"模型请求权 vs 宿主决策权"分离。

---

## 7. 调研线 7：MCP、扩展生态、skillshare

**MCP 变化**（14 文件 +139/-93，均精修无新架构）：
1. **stdio 探测握手**（a7c11a482b + 2b2dab8fc5 + 7db3d3510d + 4b5812f460）：`mcp/host/peers.ts` 探测 stdio server 时先发 `initialize` 再问 `server/discover`，返回 `{era:"modern"|"legacy", discover}`；新增 fixtures/strict-mcp.ts 与 upstream-probe.test.ts。
2. **era 判定补充**（db6582fc08）：discover 无 2026-07-28 响应时回退 handshake；era 语义收敛为"拒绝即 handshake-era"。
3. **/mcp 命令修复**（740dd8f198 + feed39002f）：`slash-commands/helpers/mcp.ts` 改用 `runtime.cwd`、引入 `mcp/config.ts` 新导出 `isMcpServerEnabled(name, config, lists)`（denylist 恒优先）、enable/disable 写回走 `setMcpServerEnabled`；`mcp/config-writer.ts` 同步；配套 370 行测试。
4. **OAuth**（07b10d5353）：403 insufficient_scope 升级到重新授权。
5. `mcp.shared`/`mcp.idleStopMinutes` **非本区间新增**（acdfffa248 在 6f3c 基线内已存在）。

**extensibility**（43 文件）：主体来自 7784896434 pi-tui 重建（breaking）；新增 `extensibility/inventory/`（mcp-runtime.ts 238 行 `MCPRuntimeSnapshot`/`snapshotMcpRuntime`/`inferMcpTransport` 展示快照抽象）、`extensions/render-types.ts`、`skill-tokens.ts`（`/skill:<name>` 词法解析）；删除 legacy-pi-tui-shim.ts；`5a5b5a4e22` 插件 Markdown 正文 `${CLAUDE_PLUGIN_ROOT}` 替换；`20287e5e30` `--no-extensions` 隔离。

**skills/skillshare**：skillshare 目录非新增（基线已有），区间内仅 98fbaac5f5 换 `errorMessage`；新 `skill-tokens.ts`、`skill-descriptions.ts`；b2dfb6d6ab ACP skill prompt 保留 image blocks。

**discovery/registry**：d9e1abacb3 auth gateway 下发 pi-native provider rosters（catalog/src/discovery/pi-native.ts 137 行）；cf275e3c5b models.yml provider 的 openrouter discovery；4d77921d6a 模型目录/AI provider 移出 daemon；de21c0ac45 feat(tools)! xd:// → bash tool commands（282 文件，大 breaking）。

**对第九期 P0 基线的影响**：
1. **基线不必整体迁移**：host/endpoint/peers/store、mcp.shared/idleStopMinutes、daemon/modules/mcp.ts 均在 6f3c 已存在，P9-01~03 架构参照不受影响。建议 **cherry-pick 式补丁移植** 4 组（a7c11a482b 系、db6582fc08、740dd8f198+feed39002f、07b10d5353）而非升基线。
2. **可借用的简化抽象**：`mcp/config.ts` 的 `isMcpServerEnabled` + `McpServerOverrideLists`；`extensibility/inventory/mcp-runtime.ts` 的 `MCPRuntimeSnapshot`（UI MCP 状态面板可直接借用）；`host/legacy-session.ts` 的 `openLegacySession`；`skill-tokens.ts` 与 `${CLAUDE_PLUGIN_ROOT}` 替换逻辑。
3. **不纳入移植**：7784896434（pi-tui 重构）与 de21c0ac45（xd:// 移除），均为大 breaking，与本仓 Electron 渲染层无关。
4. **daemon module**：本仓已参照的 daemon/modules/mcp.ts 在 HEAD 无 diff，接口稳定。

---

## 8. 调研线 8：Web reader 引擎、browser relay、computer、voice

**Web reader 引擎（791261a9b9）**：新增 Rust crate `crates/web`（106 文件、41227 行）——单一 HTML arena + reader selection pipeline（select/pipeline.rs 1184 行）、Markdown/Lynx 双 writer（write/markdown.rs 3447 行）、sans-I/O Reader（reader.rs 2216 行，UA 重试/charset/meta-refresh/wall/llms.txt/feeds/75 个站点 handler）。宿主绑定在 `crates/natives/src/web.rs`（napi 暴露 `renderHtml` + `Reader`）。

**TS 侧破坏性重构**：删除 `src/web/scrapers/*` 全部 60+ 站点处理器、`src/utils/turndown.ts`、html-to-markdown-rs 依赖；新增 `src/web/read.ts`（Reader 泵）、`browse.ts`（puppeteer headless fallback）、`http-session.ts`（内存 cookie jar + 手动重定向 MAX_REDIRECTS=10）；`tools/fetch.ts` 重写。**providers.fetch 破坏性变更**：`native/trafilatura/lynx` → 单一 `local`，现值 `["auto","local","parallel","firecrawl","jina"]`（session/settings.ts）。

**worker 可用性判断**：Reader 是 napi 原生插件——worker 升级 19.2.1 时 pi-natives 二进制必须同步可用；`read.ts` 的 browse 步骤依赖 puppeteer 栈，本仓 worker 若无 puppeteer 需关闭 `ReaderOptions.browser`。

**browser relay**：范围内 relay 改动极少（d2106fe6c5 关 tab 前 ungroup，防 Chrome 空组残留 "omp" chip）；Tern "last observed reason"：action 超时改报元素不可操作的最后原因（disabled/covered/missing），deadline 后丢弃迟到 target 坐标。第九期"npm 19.1.0 缺浏览器修复"在 19.2.1 中已随版本覆盖。

**computer/voice**：computer.takeover（925fc00609）字段更名无新增 native 依赖；WebP/GIF（e75504a6d1）仅 TUI 渲染层；voice：新增 xai-stt（packages/ai/src/transcription/xai-stt.ts，multipart POST /v1/stt），isTranscriptionApi/TRANSCRIPTION_APIS 门控；usage 结构变化：xAI 按音频时长计费现报顶层 `seconds`；xai-tts speed/pcm/60k。

**结果结构变化与建议**：① fetch/read 输出（ReaderOutput）新增 `strategy/verdict/wall/format/contentType/mime/ext` 字段（向后兼容）；② computer 快照 `backgroundFallback`→`takeover`；③ stt 转写新增 `seconds`；④ Tern action 超时错误文案变化。
- **P0**：升级 19.2.1 时验证 pi-natives 二进制在 Bun/Electron worker 环境加载正常；确认本仓 fetch 输出解析对新字段容忍度。
- **P1**：核对 `capabilitySession.ts`/`computerDesktopSession.ts` 对 computer 快照的透传；xai-stt/tts 语音转文本可评估接入 isTranscriptionApi 门控。
- **P2**：browserRelayServer 对照 ungroup 修复自查 tab group 残留；fetch 工具可透传 strategy/wall 展示读取策略。

---

## 9. 调研线 9：VCS、commit、worktree、OVNFS、archive

**commit/VCS（4 个实质提交）**：
1. **64df5e86f34（Fixes #20252，最重要）**：selective commit 共享索引对账从 TS 层下沉到 Rust。TS 侧 apply.ts 删除 `applyToSharedIndex` 重试/退避、`syncSharedIndex` 约 100 行，改调用新原生 API `repo.commitReconciled(message, options, selection)`（返回 `{sha, indexNotes}`）；Rust 侧 `crates/vcs/src/git/mutate.rs:229-404` 新增 `commit_reconciled`/`commit_with_index`：共享索引锁下预对账（含 pre-commit hook 重写的 diff_tree 补丁），HEAD CAS 成功后才安装；类型 `packages/natives/native/index.d.ts:1049-1052`。
2. **27572fe3d9e（Fixes #20176）**：`commit/selective/draft.ts:381` 新增 `readChunks`，按 `MAX_TEXT_BYTES` 切块，大文件独占一块，HEAD blob 读取封顶（draft.ts:551-556），修复草稿期一次性读入多个大文件的内存问题。
3. d95008242fc：eval prelude 中 draft 的 `details` 字段改为同步 `details()` 方法，仅影响工具提示文档。
4. **status line**：8b4f42c26f 删除 1s HEAD 轮询与 5s TTL，改为 run 开始/turn 结束/`!` 命令触发 `refreshVcs()`，并**移除 `watch` 导出**；3312978e51 加 `VCS_READ_INTERVAL_MS=5000` 节流+欠读定时补偿；e66f8dc50a JSON 相等跳过渲染；15ff64bc0f 新增 `setCheckoutHomed` + TSP `checkout` 事件（wire/src/tsp.ts）。

**ovnfs/worktree**：2637ea27dc（checkouts.ts:37-45 新增 `newCheckout()` 带 session 字段，按 daemon `new.session` feature 降级）；4ed75e0db68（/wt 提示语）；a8e653be1a2（crates/shell guard.rs + system-prompt 更新 ovnfs land --rebase/--markers 语义）；ovnfs crate 本体零变更。

**archive/transcripts**：e4fe878297 新增 `crates/natives/src/transcripts.rs`（1393 行原生扫描，可取消），archive 增加 calls/grep/stats/messages 与 since/until 时间窗；e9af982f6a 新增 `archive.transcript(id,{detail,budget,turns})`，渲染器迁至 `session/transcript-view.ts`（新增 730 行），history:// 复用；workspace-tree.ts 仅 import 调整。

**P9-13 基线更新与本仓建议**：
1. **需更新基线**：P9-13 移植源（f91a840071/5f273d8a49/c57342dbe1）之上应补 **64df5e86f34 + 27572fe3d9e**（必要时含 4b8f001ac9f、d95008242fc）。冻结/草稿逻辑未被回滚，而是修复两处正确性问题：①共享索引对账时序竞态（原 TS 重试在 HEAD 移动后可能把对账补丁打到错误索引上，现原生层"锁下预对账→CAS 后安装"）；②草稿期大文件内存。若本仓移植 TS 版 apply.ts（含 INDEX_WRITE_ATTEMPTS 重试），升级到含 commitReconciled 的内核时该段 TS 逻辑必须删除。
2. **数据面影响**：若本仓 IDE git 面板经 worker 内核消费 `@oh-my-pi/pi-natives/vcs` 的 `watch`（已移除），需改事件驱动或自研轮询；status/diff 读取路径未变；checkout-homed 与 5s 节流是 TUI 内部行为，可参照 markStale/settle 模式与 TSP `checkout` 事件；draft 端 Draft API 未变，本仓草稿审阅 UI 数据面不受影响。

---

## 10. 调研线 10：新子系统盘点、worker/native 升级路径、构建与依赖

**npm 发布状态（路径 A 成立）**：
- 版本链：…→19.1.1→**19.2.0**→**19.2.1**，`latest` tag 已指向 **19.2.1**。
- 发布时间（UTC）：19.1.1 = 11-23 05:53；19.2.0 = 11-25 09:13；19.2.1 = 11-25 17:25。
- 结论：**A 路径（npm 直装）已恢复可用**，且比 B（源码构建 6f3c）更新。含 breaking changes（19.2.1 移除多个内部导出：`errorMessage` 改自 pi-utils/type-guards、`flattenLine` 改自 pi-tui/text/sanitize 等）。

**新子系统盘点**（coding-agent/src 对比确认仅 4 个新增）：

| 目录 | 提交数 | 幅度 | 功能与价值 |
|---|---|---|---|
| autocomplete | 3(新) | 新增 | @model/emoji/github-ref/路径/prompt-actions 补全；中 |
| thinking | 新增 | 新增 | 仅 levels.ts（thinking 级别定义）；低 |
| ui | 10+(新) | 新增 | TUI 应用层重构产物：git 全屏 app、autoresearch dashboard；低（本仓自绘 UI） |
| cursor-replace-args.ts | 新增 | 新增 | 单文件；低 |
| **lsp** | **15** | **大改** | 失败启动隔离、项目加载窗口、tsserver 回退、断连释放 acquire；**高** |
| **daemon** | **15** | **大改** | 共享 provider 并发限额、idle lease 释放、bash 进程回收 + o2ctl、模型目录移出；**高** |
| autoresearch | 3 | 中 | 会话绑定 + dashboard 优化；中 |
| tiny/disasm/mnemopi/hindsight/goals/ratchet/live | 各 2 | 小 | 小修小补；低/范围外 |
| speculation/spotlight/stencil/dap/ghidra/vibe/predict/if-bench/auto-thinking/cleanse/ovnfs | 各 1 | 小 | 维护性提交；范围外 |
| ssh/ida/binja/judgment/memories/memory-backend/autolearn/cursor | 0 | 无 | 范围外 |
| tui 包（外部） | — | **breaking** | reactive pi-tui 重建；凡引用 pi-tui 渲染的都受影响 |

**构建与依赖**：
- bun floor-pin（3a69c83ccd）仅改 CI，包级 engines 仍 `bun >=1.4.4`，本地 Bun ≥1.4.4 即可满足。
- **native-host-manifest 路径缺陷未修**：`-S "browser-relay/extension/messages"` 无代码修复；main 仍以 `../../../browser-relay/extension/messages` 跨包相对路径引用（monorepo 内可解析，npm 包外仍缺陷）。走路径 A 时若本仓测试引用此模块需规避。

**P9-14 三路径复评**：
- **路径 A（npm 19.2.1 直装）：现在成立，且升级为首选**。不再需要等 npm 重发；同时绕过 native-host-manifest 缺陷。代价：需处理 19.2.x breaking（内部导出迁移、providers.fetch 值合并为 `local`、pi-tui reactive 重建）与 lsp/daemon 大量行为变化。
- **路径 B（源码构建 6f3c → 19.1.1）：价值下降**。上游已快 828+ 提交/两个 minor，锁 19.1.1 仅剩"绕过 npm 缺陷"单一收益，性价比低于 A。
- **路径 C（18.20.2 只同步 TS）：可按原计划短持**，但建议缩短窗口——lsp/daemon 的 15+15 个修复对本仓 worker 稳定性价值高，宜在下一个 P0 周期内尽快切到 A 并做 breaking 迁移评估。
