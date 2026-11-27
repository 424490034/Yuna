# 60 - 第十期 OMP 同步清单（上游 0ba99d7b35）

> 前置：[56-第九期OMP同步清单](./56-第九期OMP同步清单.md) ~ [59-第九期并行开发工作区准备](./59-第九期并行开发工作区准备.md)。
> 上游源码：`D:\code\oh-my-pi`，本次由 `6f3c2844b5` 快进到 `0ba99d7b35`。
> 生产 worker：`@oh-my-pi/pi-coding-agent` 18.20.2（`build/ide/package.json`、`build/ide-tool-poc/package.json`）。
> 决策状态：**已定——所有待决策项一律按 OMP 上游设计搬运**（见 §5）。与上游语义不一致处以上游为准改造。
> 状态：**第十期探索与登记中；本文件只记录缺口、顺序与验收口径，不表示已实现**。

---

## 1. 本轮拉取结论

| 项 | 结论 |
|---|---|
| 上游源码 | `6f3c2844b5` → `0ba99d7b35` 快进成功，828 提交（非 merge 635），4637 文件变更，`+450077 / -397534` |
| 版本跨度 | `@oh-my-pi/pi-coding-agent` 19.1.0 → **19.2.1**（跨 19.1.1 / 19.2.0 / 19.2.1 三个发布） |
| npm 发布状态 | **19.2.1 已发布**（2026-11-25 17:25 UTC），`latest` tag 已指向 19.2.1；**路径 A（npm 直装）恢复可用** |
| 遗留缺陷 | `native-host-manifest` 跨包相对路径缺陷仍未修（monorepo 内可解析，npm 包外仍坏）；但 npm 包不含该 monorepo 内部引用，路径 A 可绕过 |
| 最大上游变化 | `packages/tui` 整体重建为 reactive pi-tui（`7784896434`，3148 文件，breaking）；新增 `crates/web` Rust reader 引擎（106 文件）；xd:// → tool commands（`de21c0ac45`，282 文件，19.1.0 已含） |
| 提交分布 | fix 269 / docs 108 / feat 75 / test 62 / refactor 46 / **perf 30（实际 28 个 perf + 2 相关）** / chore 19 |
| 热区 | coding-agent 185（ui 442 文件、tools 167、modes 145、web 92、session 84）、tui 72、ai 48、natives 22、shell 20、builtins 19、catalog 19 |
| 生产 worker | 继续固定 18.20.2；但 npm 直装路径已恢复，升级决策见 P10-01 |

> 结论：第十期重点不是"复制 0ba99"，而是三类工作：① worker 升级路径切换 A（npm 19.2.1）与 breaking 迁移面清点；② 第九期 P0/P1 在新基线上的基线修正（P9-13 补两个正确性修复、P9-11/P9-12 有上游现成实现可直接回灌）；③ 28 个 perf 提交中的高价值模式回灌到 IDE 内核渲染/轮询/预热链路。

---

## 2. P0 任务

### P10-01 worker 升级路径复评与切换决策（P9-14 更新）

| 项 | 内容 |
|---|---|
| 事实 | npm `19.2.1` 已发布且 latest 指向它（11-25）；第九期判断的"19.1.0 包坏"已由后续发布覆盖；`native-host-manifest` 缺陷仍未修但 npm 包不含该引用 |
| 复评 | **路径 A（npm 19.2.1 直装）：成立，且成为首选**；路径 B（源码构建 6f3c → 19.1.1）价值下降——上游已快 828 提交/两个 minor，仅剩"绕过 npm 缺陷"单一收益；路径 C（18.20.2 只同步 TS）可短持，但建议缩短窗口 |
| 升级代价 | 19.2.x breaking 面：①内部导出迁移（`errorMessage`→pi-utils/type-guards、`flattenLine`→pi-tui/text/sanitize 等）；②`providers.fetch` 值 `native/trafilatura/lynx` → 单一 `local`；③pi-tui reactive 重建（本仓不引 pi-tui 则仅影响 worker 内部）；④RPC wire 增量（bash `movedCwd`/`errexit`、`queue_update`/liveSteered 语义、`detachTools` 中断后台化、rewind 开新 session）；⑤LSP（15 提交）与 daemon（15 提交）行为大改 |
| 目标 | 完成 A 路径切换决策与 breaking 迁移清单排期；升级前完成 worker staging 验证 |
| 验收 | `verify:worker-staging` import/handshake/ping/native-call 通过；真实浏览器 relay `/ext` 与电脑控制冒烟通过；升级后 RPC 会话事件消费无回归 |
| 关键文件 | `build/ide/package.json`、`build/ide-tool-poc/package.json`、`scripts/bundle-ide-tool.mjs`、`scripts/verify-worker-staging.ts` |

### P10-02 OAuth refresh 协议变化回灌（升级面 + 安全）

| 上游提交 | 变化 | 本仓影响 |
|---|---|---|
| `611ab7a8a2`/`9bc1470158` | Claude OAuth 刷新改按 Claude Code 2.1.332 方式 POST platform.claude.com/v1/oauth/token，KDL 新增 `refresh scopes/window-ms/dead-grant` | 直接冲击 `aiRuntime/ide/chat/providerTokenRefreshCore.ts`、`providerTokenRefreshService.ts`、`providerOAuthDiscovery.ts` |
| `a12eb1023c`/`3420648fb1` | 刷新失败与 provider 拒绝 block 分离、恢复后清 backoff、org 拒绝登录隔离 | `aiRuntime/compat/providerCompatRegistry.ts` 的 block/402/UsageLimit/AccountPolicy 映射需对齐 |
| auth/types.ts | Anthropic 1-year login 带 `refreshExpires` | token 生命周期与提前告警需消费新字段 |

**验收**：真实 Anthropic 账号完成 login→refresh→拒绝→恢复全链路；dead-grant 判定与 refreshExpires 单测覆盖；错误分类映射与上游 flags.ts 对齐。

### P10-03 MCP OAuth fail-open 修复（回灌 step-up 模型）

| 项 | 内容 |
|---|---|
| 上游 | `07b10d5353a`：403 `insufficient_scope` 走 step-up——授权后仅重试一次，请求 scope 取"已授+advertised+challenge"并集（`mcp/oauth-reauth.ts`），失败仍透传 403，不 fail-open |
| 本仓缺口 | 第九期已登记：safeStorage 不可用明文、clientInfo 含 secret 明文、state 可跳过 |
| 目标 | 本仓 MCP OAuth 403 直接放行改为"challenge→授权→单次重试→仍失败透传"；safeStorage 不可用时拒绝持久化而非明文落盘；secret 不入库仅存 token+scope（借上游"拒绝即隔离 scope"思路） |
| 验收 | 构造 403 insufficient_scope 与授权成功/失败两种夹具；safeStorage 不可用时持久化被拒绝且不落明文 |

### P10-04 RPC 会话协议增量适配（升级面）

| 变化 | 上游 | 本仓动作 |
|---|---|---|
| 中断后台化 | `d514f0660c`/`79ed8f2d32`/`rpc-mode.ts:2293-2300`：有排队输入的 abort 带 `detachTools:true`，运行中 bash/eval 转后台 job，完成后以 follow-up 注入 | IDE 中断 UI 需容忍 abort 后仍收到工具事件；审批流对后台化工具的展示 |
| 队列语义 | `rpc-types.ts:222-232`、`agent-session-events.ts:112-124`、`peekDeliveringMessages`（agent.ts:1609）：liveSteered 收窄改写；队列项在 transcript 记录前保持列出 | 队列 chip 渲染逻辑对齐，防误判可撤回性 |
| bash 结果字段 | `rpc-wire.schema.json:2891-2900` 新增 `movedCwd`/`errexit` | 解析兼容（增量字段向后兼容） |
| rewind 语义 | `c1ae78e924`：rewind 分支开新 session 而非移动 leaf | session 树消费逻辑对齐 |
| 远程压缩 | `packages/agent/src/compaction/openai.ts:961` 补传 compat | 透传 |

**验收**：RPC 会话回归套件覆盖"中断+排队输入→工具后台化→follow-up 注入""队列项保留展示""rewind 开新 session"三场景。

### P10-05 P9-13 基线更新：commitReconciled 原生化（VCS）

| 项 | 内容 |
|---|---|
| 上游 | `64df5e86f34`（Fixes #20252）：共享索引对账从 TS 下沉 Rust——`repo.commitReconciled(message, options, selection)`（natives index.d.ts:1049-1052），`crates/vcs/src/git/mutate.rs:229-404` "锁下预对账→HEAD CAS 后安装"，修复 HEAD 移动后对账补丁打错索引的竞态；`27572fe3d9e`（Fixes #20176）：draft `readChunks` 大文件切块防内存 |
| 对 P9-13 的影响 | 冻结/草稿逻辑未回滚；本仓若移植的是 TS 版 apply.ts（含 INDEX_WRITE_ATTEMPTS 重试），升级到含 commitReconciled 的内核时**必须删除该段 TS 逻辑**，否则与新 API 冲突 |
| 目标 | P9-13 移植基线从 f91a840071/5f273d8a49/c57342dbe1 更新为"+64df5e86f34+27572fe3d9e"；大文件切块逻辑随基线一并移植 |
| 验收 | 二进制、非 UTF-8、>4MB、clean-filtered、草稿后继续改文件、更新提交冲突七类夹具全部通过；8MiB+ 大文件草稿内存封顶 |

### P10-06 P9-11/P9-12 上游现成实现回灌

| 项 | 内容 |
|---|---|
| P9-12（结构化日志） | 上游 `2ceccd5d41`：Laps 分阶段结构化日志（deliveryLaps：steeringMs/resumedToolsMs/pausedMs/syncContextMs/prepareProviderMs/beforeModelCallMs；agent-session.ts:9841/9906 记 prepared 阶段）——直接回灌，不再自研 |
| P9-11（失败轮定位） | 上游 `32707b85d7`：fallback 记入 `model_change.fallback{from,trigger,reason}`（trigger∈request-error/agent-loop/usage-preflight/missing-credential）；`AgentLoopError`+errorFromAgentLoop（agent-loop.ts:178）；`87e776d87e`/`e95742ecc7`：span `gen_ai.response.model` 报实际服务模型——errorId/失败轮定位按上游实现 |
| 仍需自研 | speculation 守卫与 context overrun 预判（P9-11 另一半）上游本区间无新实现 |
| 验收 | 空停重试在 session log 可见模型/provider/stop 元数据；fallback 轮可从 model_change 消息读出 trigger/reason |

---

## 3. P1 运行优化与能力补齐

| 编号 | 项目 | 上游依据 | 目标 |
|---|---|---|---|
| P10-07 | LSP 大改跟进 | lsp 15 提交：失败启动隔离、项目加载窗口、tsserver 回退、断连释放 acquire、inotify 自适应、idleTimeoutMs（#20451） | 升级 worker 后对齐 LSP 行为；`MAX_TREE_DIRS` 条目（P9-10）以上游 inotify 自适应为准修订 |
| P10-08 | 渲染性能三件套回灌 | `09d79b70d0` 已完成块帧缓存（painter CPU -51%/-63%）、`e66f8dc50a` computed(previous) 输入指纹短路、`d8fd84b52b` 帧等价跳过 | 对应 AgentChatPanel 流式重渲染（58 号 P0-13），直接代码借鉴 |
| P10-09 | MCP cherry-pick 四组补丁 | `a7c11a482b` 系（stdio initialize 探测握手）、`db6582fc08`（era 判定补充）、`740dd8f198`+`feed39002f`（/mcp precedence+cwd+enable/disable 写回）、`07b10d5353`（403 scope step-up，见 P10-03） | P9-01~03 移植范围按补丁方式并入；`isMcpServerEnabled`+`McpServerOverrideLists`、`MCPRuntimeSnapshot`（UI 状态面板）、`openLegacySession`、`skill-tokens.ts`、`${CLAUDE_PLUGIN_ROOT}` 替换可借用 |
| P10-10 | Provider 面同步 | `model_change` fallback 字段消费（`contextOverflowFallbackCore.ts`）；`GET /v1/pi/models` roster（d9e1abacb3）替代本地 models.yml 同步；新 provider refuseless/arkanecloud/glm-5.4 进 `modelBridgeCatalog.ts` | 会话条目渲染消费 trigger/reason；provider 目录 UI 补新行 |
| P10-11 | 轮询改事件 + TTL 节流回灌 | `c45bbd63ce`（wait/job 进度事件驱动+500ms 合帧）、`3312978e51`（VCS 重读 5s 节流+欠读补偿） | 对应 58 号 P1-23（knowledge 轮询）、P0-G1（Git 聚合）、P1-04（扫描 TTL） |
| P10-12 | 分片预热与延迟加载模式移植 | `64d77119c9`（sliced-work 8ms 空闲分片预热）、`b079c7c896`/`4d77921d6a`（延迟 import 拆依赖；daemon 导入图 1453→263） | model catalog/工作区索引/LSP 预热 idle 构建；主进程/daemon 模块拆分切传递依赖 |
| P10-13 | 工具面能力同步 | bash `movedCwd`/`errexit` 展示、ast-grep `nextSkip` 翻页（92489ec363）、工具排序稳定化（builtin-names.ts:144）、computer.takeover 更名、xai-stt/tts `seconds`、fetch `strategy/verdict/wall` 字段、browserRelayServer 对照 ungroup 自查 | 升级 19.2.1 后逐项适配；fetch/computer 透传字段供 UI 展示 |
| P10-14 | 安全进程模型借鉴 | OMPCODE=1 进程标记 + bun shim 不可变发布（97352f036e/dc6983ba76/0731034680）、`..name` 路径包含修复（9daa97f7e1）、bash 会话进程收割（db0979e973，`OMP_BASH_SESSION`） | worker/eval 子进程身份标记；路径包含检查统一 `relativePathWithinRoot`；computer.takeover 式"模型请求权 vs 宿主决策权"分离（P2 起步） |

### 3.1 第十一轮十八路一致性核查新增项（P0/P1）

> 证据：[omp-phase10-eleventh-eighteen-track-consistency-audit.md](./evidence/omp-phase10-eleventh-eighteen-track-consistency-audit.md)。核查范围：T1-T10 裁剪维度 + M1-M8 材料维度。

| 编号 | 项目 | 现状 (file:line) | 上游依据 | 目标 |
|---|---|---|---|---|
| **P10-17** | **`tools: []` 语义反转**（P0） | `subagentProfileCore.ts:38` 空数组=不限制 | `discovery/helpers.ts:342-352` 空数组=空允许清单+warn | 改为空允许清单语义；跨栈迁移不再放宽权限 |
| **P10-18** | **gateway trim 结构破坏**（P0） | `gateway/systemContextCompression.ts:111` + `messageRules.ts:202` 无 firstMessageMustBeUser | 上游 compaction 只在合法切点（tool_result 后不切） | trim 后回退到 user 边界，消除 Anthropic 400 |
| **P10-19** | **gateway trim 超窗兜底缺失**（P0） | `core/contextCompressor.ts:151-186` 不足 6 条强制保留、无单条硬顶 | `output-budget.ts:81` countContextOverrun + fitOutputTokensToContextWindow | 补单条硬顶与 overrun 预判 |
| **P10-20** | **后台投递正文未裁剪**（P0） | `chat/asyncResultMessage.ts:156-162` 直接拼 result | `async-job-delivery.ts:28-34` 12k内联/4k预览/1k尾+artifact 指针 | 移植三级裁剪+溢出指针 |
| **P10-21** | **goals 预算"洗白"死循环**（P0） | `ide/goals/goalModeRuntime.ts:352` resume 无条件 active | `goals/runtime.ts:438` isBudgetExhausted?'budget-limited':'active'（f00126007d） | 补预算耗尽判定；补 onBudgetMutated |
| **P10-22** | **LSP 诊断上限与增量去重**（P1） | `lspPullDiagnostics.ts:97-110` 无条数上限 | `lsp/diagnostics.ts:40` 50 条硬上限 + `diagnostics-ledger.ts` 跨轮只报新增 | 补 50 条上限 + ledger 机制 |
| **P10-23** | **工具描述前缀稳定性**（P1） | 无 renderToolInventory；无 findHintVisible 冻结；grep 硬编码 "use find first"（ideChatService.ts:8486） | `system-prompt.ts:1039`、`tools/index.ts:269-282` 冻结快照+hidden notice | 补清单段与描述冻结；grep 提示随 find 开关 |
| **P10-24** | **read/grep/glob 口径对齐**（P1） | 自建 read 2000行/50000**字符**/无512列；grep 20K字符切行且无列裁剪、分页文案 skip>0 恒报 1；glob 100 | 上游 3000行/50KB字节/512列；grep 50KB 保整行 + --max-columns；glob 200 | 逐项对齐数值与保整行语义 |
| **P10-25** | **子代理 soft request budget**（P1） | `subagentTurn.ts:137` 仅 maxSteps | `executor.ts:252,2004-2040` steer→1.5x 强停→+5 宽限硬中断 + midTurn 压缩 | 补三级护栏与中途压缩 |
| **P10-26** | **MCP era key 与协议面**（P0，并入 P9-01） | `mcp/host/local.ts:142-155` era 键含凭据；host 未接线致 2026-07-28 `_meta`/MRTR 全缺；工具命名规约不同 | `endpoint.ts:349/398` mcpPublicIdentity + MCP_ERA_RECHECK_MS；`protocol.ts:72-82` MRTR 循环 | 切 public identity + 补复探测；命名规约双向兼容映射 |
| **P10-27** | **技能 hint 冻结与材料残留**（P1） | `skillHintCompressor.ts:148-169` 每轮重查导致跨轮漂移；`installedSkillsBridge.ts:19,29` 仍 200 字符硬截断 | RoutingHintCatalog 首渲染冻结快照；descriptionCap 160 | 引入冻结快照；bridge 路径收敛到 160/RoutingHint |

### 3.2 第十一轮其余项（决策已定：按上游搬运，全部纳入）

> 依 §5 决策原则，原"可延后 P2"全部改为按上游设计搬运，不再降级。

- **token 级截断**：引入上游 `truncateToTokens`（保整词/NFC 快路径）替换 chars/4 折算；顺带统一渲染层与主进程 CJK 口径（现两端口径分叉可达 4 倍）
- **归档打包租约**：补 `claimSession`（session-transfer.ts:284）防并发撕裂
- **落盘裁剪默认开**：`MAX_PERSIST_CHARS=500k` + 签名块原子保全，门控默认生效（上游默认）
- **错误折叠与兜底**：错误气泡 8 行折叠 + `… +N more lines`；兜底错误消息放宽到 1000 字符
- **secrets.yml 体系**：`.omp/secrets.yml` + plain/regex + `v` flag/unicodeSets；导出匿名器补 fallback `{from,trigger,reason}`
- **eval 窗口**：50KiB / 3000 行 / 16 views / 32KiB
- **图像七项**：sidecar 描述、内容寻址、decode 探针+JPEG EOI、压缩保持、WebP 转码、video contact-sheet
- **审批与 MCP 脱敏**：审批卡过 `sanitizeText`；MCP 错误 data 按键名递归脱敏
- **字符串块 LRU(256) 与 @import 链式判环**

---

## 4. P2 续探项

> 注：§5 决策为"一律按上游搬运"，故以下仅保留**上游确无对应物或需实机后才能定**的项；与上游有明确设计的已提级至 §3/§3.1/§3.2。

- **natives/builtins 清单更新**：进程内 Perl 5 解释器（966d4c360a，约 3 万行）、`time` 资源工具、BSD tail/stat、`column` builtin、fd --exec、进程组 kill（be79a60d74）——随 npm 升级自动获得。
- **cache/catalog 持久化**：6e93a67974 静态 catalog 持久化 models.db 按多级身份键失效——随升级获得，落地后实测确认。
- **watchdog/埋点**：2da54359b9 采样降频+discard 模式，本仓埋点建设时对齐。
- **pi-tui 重建（7784896434）**：上游为终端渲染层重写，本仓 Electron 自绘不消费，仅登记。
- **voice/xai**：xai-stt runner 与 tts speed/pcm——按上游实现接入（isTranscriptionApi 门控）+ `seconds` usage 字段。
- **archive/transcripts**：native transcript 扫描（e4fe878297）与 budgeted transcript（e9af982f6a）——按上游接入 `archive.transcript(id,{detail,budget,turns})` 语义；本仓 archive 自有实现保留底层，视图层对齐。
- **跨实例 messaging/ovnfs session 归属/fork Tern tab**：按上游语义接入（`task.crossInstance` 默认 true、ovnfs `new.session` 特性协商、fork 开新 session）。

---

## 5. 决策已定（Sir 指令：一律按 OMP 上游设计搬运）

> **决策原则**：所有待决策项不再逐项确认，**一律按 OMP 上游设计搬运**。凡本仓与上游语义不一致处，以 OMP 为准改造（含 `tools:[]` 语义、压缩链回退、trim 结构、诊断上限、命名规约等）。仅"上游不存在的本仓增强"（如 MCP 碰撞检测、tokenizer 五级门面、perf 预算体系）保留，不反向削平。

| 决策 | 结论（按上游） | 落地位置 |
|---|---|---|
| 1. worker 升级路径 | 走路径 A（npm 19.2.1 直装），升级先行 W1；上游 19.2.1 为唯一目标基线 | P10-01、W1 五 PR |
| 2. P9-13 基线 | 采纳 `64df5e86f34`+`27572fe3d9e`，按上游拆两级：L1 冻结+封顶（W2）、L2 `commitReconciled` 根修（W3，删 TS 对账禁双轨） | P10-05 |
| 3. MCP 补丁 | cherry-pick 四组并入 P9-01~03，上游时序 **B→A→接线→C→D**；D 组 = P10-03 只做一次 | P10-09 |
| 4. 性能回灌 | 按上游模式全量搬运：渲染三件套（[kCompleted] 帧缓存 + stable 行 + sameBlock）、Job 事件驱动、sliced-work 分片预热、延迟 import；**main.ts 导入图不再"另立一期"，按上游延迟加载模式一并做** | P10-08/11/12 |
| 5. OAuth | 随升级同批（W2），完全按上游实现：Claude refresh 新协议 + tier 感知凭据 + `model_change.fallback` + MCP step-up 状态机 | P10-02、P10-03 |
| 6. LSP | 按上游 inotify 自适应四件套（预算/claim/ENOSPC 减半回收/排除域）+ 转发不计活动 + 启动失败隔离 + didOpen 锚定窗口 + tsserver fallbackPath；P9-10 原 `MAX_TREE_DIRS` 方案作废 | P10-07、P9-10 |
| 7. bun | 升到上游 CI 实际版本 **1.4.5**（floor 1.4.4），随 W1 同批 | P10-01 |
| 8. win32-arm64 natives | 按上游可用版本：有 19.2.1 用 19.2.1，缺失暂用 19.2.0 并在打包脚本标注 | P10-01 |
| 9. 波次 | 升级先行 W1；P9-01/04/05 与版本无关并行 W2；P9-13③ 硬依赖 W1 排 W3 | 第八轮 R8-8 |
| 10. xd:// | **按上游搬运 `tool commands` 形态**（`<tool> --help`/`<tool> args`/`help://`/`resolve|reject|propose|report_issue`）。本仓自有 xd 协议栈降级为内部路由层，不再作为模型可见面 | P10-13、§3.1 |

> 由此提级（原列 P2/可延后，现按上游搬运）：`tools: []` 语义 = 空允许清单；`read` 3000行/50KB/512列；`glob` 200；`eval` 50KiB/3000行/16 views；`bash` 50KB + movedCwd/errexit；错误折叠 8 行；LSP 诊断 50 条 + ledger；gateway 无 trim 兜底（改为上游 compaction 合法切点 + `countContextOverrun` + `fitOutputTokensToContextWindow`）；图像 text-only 描述 sidecar + 内容寻址；`secrets.yml` 自定义条目；归档 claimSession 租约；落盘裁剪默认开启；每消息 framing 16 token；子代理 soft request budget；技能 hint 首渲染冻结 + `${CLAUDE_PLUGIN_ROOT}` 替换；`renderToolInventory` + `findHintVisible` 冻结；祖先 AGENTS.md walk-up + 用户级上下文 + worktree extra。

---

## 6. 第二轮十路深挖结果（执行级细化）

> 详细证据见 [omp-phase10-second-ten-track-deep-dive.md](./evidence/omp-phase10-second-ten-track-deep-dive.md)（第二轮十路并行深挖全文）。

| 深挖线 | 关键结论 | 修订/新增 |
|---|---|---|
| RPC wire 全量比对 | 无增删方法、wire 形状兼容；本仓队列/中断/bash/rewind 均为自建等价实现，无必改；**唯一 CRITICAL：上游删除 `ensureThemeSync`** | **P10-15 新增** |
| LSP 逐项回归 | 15 提交逐项落地；inotify 自适应实际在 19.1.1（基线前） | **P9-10 修订**（跟随上游自适应四件套） |
| daemon 逐项回归 | 实际 12 提交（勘误非 15）；provider-slots 机制详解；本仓 Windows cwd 占用痛点命中（a13a28bd83） | **P10-16 新增** |
| OAuth 实现级 | Claude refresh 新协议/block 状态机/MCP step-up 状态机产出实现级规格 | P10-02/P10-03 执行依据 |
| 性能落点定位 | 三组回灌在本仓 18 个精确落点（file:line）与四级优先级 | P10-08/11/12 落点清单 |
| P9-13 实操 | 本仓走 git CLI 零 natives；封顶+加固独立可做，根修必须等 19.x natives，不做双轨 | P9-13 执行分级 |
| MCP 四组补丁 | 落点全映射；实操顺序 **B→A→C→D**；C 组最小落地=抽共享判定 | P10-09 执行依据 |
| breaking 导出迁移 | 本仓 src/ 零 `@oh-my-pi/*` import；build/ide-tool-poc 根导出仍在；**升级无阻断项** | P10-01 依据强化 |
| reader/fetch 接入面 | 本仓 fetch 自研不走内核 Reader；puppeteer 缺失时 browse 步降级不中断 | P10-12 验证清单 |
| 新 provider 接入面 | 模型枚举随 worker 自动获得；设置页建账户需显式接入 4 处 | P10-10 细化 |

**第二轮新增登记项**：

### P10-15 ensureThemeSync 移除适配（升级 CRITICAL）

| 项 | 内容 |
|---|---|
| 上游 | pi-tui 全局 `theme`/`ensureThemeSync` 已移除，改为 `theme/runtime`(currentTheme/setTheme) + `theme/contract`；RPC theme getter 改 `ExtensionTheme` |
| 本仓命中 | `src/main/utils/ai/tools/ide/worker/lspCapability.ts:86-103` 的 `omp.ensureThemeSync?.()` 变静默 no-op，LspTool 渲染面无主题 |
| 验收 | 升级 19.2.1 后 LSP 工具渲染面主题正确；其余 wire 变化（movedCwd/errexit、liveSteered、detachTools、rewind 开新 session、新转发事件 3 种）本仓均为自建等价，仅需防御性确认 ideChatService 事件 switch 忽略未知类型 |

### P10-16 daemon 集成对齐

| 项 | 内容 |
|---|---|
| 上游依据 | 758714ee56（lease 添加后检查 connection.closed）、7d4dbb04e1（dropConnectionLeases + idleNotBefore 宽限）、a13a28bd83/080ad1965e（spawnDaemon cwd）、98fbaac5f5（errorMessage 统一） |
| 本仓落点 | `unitTable.ts` open() 补 closed 检查；disconnected() 抽 dropConnectionLeases 复用 `#holdIdleUntil`(15s)；`daemonClient.ts:112` spawnBroker 设 cwd=runtimeDir（**Windows 长驻进程占死项目目录痛点**）；`unitLease.ts` errorMessage 统一共享 utils |
| 验收 | 模拟 open/create 期间断连与断连后重连，lease 不泄漏不误杀；Windows 下 daemon 启动不占项目目录 |

**第二轮修订**：

- **P9-10 修订**：`MAX_TREE_DIRS` 方案废弃，改为跟随上游自适应四件套——共享预算（读 max_user_watches 份额，默认可配）+ claim/force（树根强制保留）+ ENOSPC 减半回收（回收最新最深）+ node_modules/.git/objects 永不监听；同批并入"转发 watched-file 变更不计活动"（`lspSessionDaemon.ts:495` 与上游 #20451 同病）。另有三处需移植：initialize 握手硬 deadline + 未初始化断连整杀、首次 didOpen 锚定的项目加载静默窗口、别名 TS 安装的 tsserver fallbackPath。
- **P9-13 执行分级**：独立可做=①`selectiveRepoCore.ts:204-207` HEAD blob 读取封顶（MAX_TEXT_BYTES+1）；②可选加固（合并补丁单次写+index.lock 重试退避+hook-rewrite selectedTree 回灌）。随升级才可做=③`commitReconciled` natives API 替换并**整体删除** TS 对账（避免双轨残留）。无需移植=readChunks 前半条（本仓 draft 已是串行）。根修（锁跨 CAS）CLI 无法等价实现，必须等 19.x natives。
- **P10-02 实现级规格就绪**：Claude refresh 全协议（endpoint/headers/参数/scope 六项/invalid_scope 重试/organization_id/refreshExpires 仅缩短）、KDL 字段（window-ms 300000/dead-grant except account_on_hold/1-year login expires_in 31536000）、block 生命周期状态机（isDeadGrant→CAS 禁用；瞬时→5min backoff；revoked 403→auth-recovery；org 拒绝→7 天隔离）、fast tier 选择算法、本仓三文件逐项改法。
- **P10-03 实现级规格就绪**：MCP step-up 状态机（challenge 提取自 `_meta["mcp/www_authenticate"]` 或 transport error 消息尾；仅 insufficient_scope 触发；单飞 reauthorize；scope 并集 granted∪advertised∪challenged；重试一次失败透传）。本仓 fail-open 点：`mcp/oauth/provider.ts` silent 模式抛错后上层无状态机。
- **P10-08/11/12 落点定位**：渲染三件套落 `ChatMarkdown.tsx:656/671`（帧缓存，量级中）、`LiveAssistantTail.tsx:87-111`（指纹短路，小）、`WidgetStreamingBlock.tsx:85`（跳帧，小）；轮询改事件落 18 处（`useAsyncJobs.ts:89`+JobManager 事件推送为主，knowledgeProgress/gitRpc/ThreadCost/7 个 settings hook/BrowserWindowSurface 5 处）；预热落 `main.ts` ~80 静态 import（大，建议单独一期）、`ideChatService.ts:35-262`（中）、sliced-work 三处（sessionTranscriptIndexStore/KnowledgeStartupRecovery/pluginRegistry，中）。优先级：帧缓存+指纹短路 → Job 事件/knowledge → chat service 延迟 import → main.ts 导入图。
- **P10-01 强化**：升级无阻断项。本仓 src/ 零 `@oh-my-pi/*` import；build/ide-tool-poc 消费的包根导出（BUILTIN_TOOLS/HIDDEN_TOOLS/Settings/toolWireSchema）在 origin/main 仍在；native-host-manifest 本体已改 `./protocol`，npm 19.2.1 无阻断；唯一硬约束=pi-natives 二进制与 JS 包同版本。适配项：xdevDispatch.ts 的 xd:// 卡片逻辑（设备调用消失改 bash 命令行形态）、fetch 输出新字段容忍度、computer.takeover 字段。
- **P10-10 细化**：新 provider 模型枚举随 worker 升级自动获得（经 `/openclaw/models/catalog` 透出）；设置页直接建账户需显式接入 4 处（types.ts 枚举、registry 定义行、providerIcons、可选 glm-5.4 静态兜底）；pi-native roster/openrouter discovery/Devin fast lane 暂不接入。

### 第一轮十路角度与剩余队列

第一轮十路角度：TUI 重建与 UI 架构、工具面与执行引擎、AI 协议/Provider/Auth、会话与 Agent 运行时、性能优化专项、安全与凭据与审批、MCP 与扩展生态、Web reader/电脑控制/voice、VCS/OVNFS/archive、新子系统盘点与升级路径。

已探索到位：RPC wire 增量面（仅 +10 行 schema，行为变化集中在队列/中断/bash 字段）、MCP host 架构在区间内稳定（daemon/modules/mcp.ts 零 diff）、LSP/daemon 是本区间最大行为大改、perf 28 个提交全部归类、npm 发布状态确认。

剩余队列（十轮后全部收口，见第 7 节）：

- ~~19.2.x breaking 迁移清单逐项实测~~（第二轮：无阻断；第四轮 R4-5：必改收敛 3 处）
- ~~LSP/daemon 提交逐项回归~~（第二轮：本仓对齐点与 daemon checklist）
- ~~MCP 四组补丁落点~~（第二轮：B→A→C→D 时序；第九轮接线设计）
- ~~性能回灌落点~~（第二轮 18 落点；第九轮三大项实施设计；第六轮基线方案）
- ~~升级执行体系~~（第四轮 staging 手册/npm 实测/回滚灰度；第八轮冒烟 13 步/回滚演练 6 步/试前 11 项/风险登记/PR 拆分）
- **worker staging 实机**（执行时做）：pi-natives（含 crates/web Reader）在 Bun/Electron worker 加载验证；puppeteer 缺失时 ReaderOptions.browser 关闭路径；exports 通配解析 import 冒烟。
- **OAuth 真实凭据**（执行时做，唯一无真实环境验证面 P-r4）：Claude refresh 新协议、fast tiers、Devin 402 轮换真机验证。
- **性能基线**（执行时做）：按第六轮路 10 方案录 P10-08/11/12 前置基线（omp-baseline + YUNA_CHAT_LATENCY_TRACE）。
- **worker 侧 catalog 版本确认**：refuseless/arkanecloud/glm-5.4 是否已随当前 worker 透出（决定 P10-10"自动获得"是否即刻成立）。

---

## 7. 第三至十一轮探索汇总（九轮增量）

> 第十期共执行 **11 轮并行调研**（第 1-10 轮各 10 路，第 11 轮 18 路 = 裁剪 T1-T10 + 材料 M1-M8，累计 118 路，全程只读）。第 1-2 轮见 §6 与对应证据；第 3-11 轮增量如下。

| 轮 | 主题 | 证据文件 | 关键产出 |
|---|---|---|---|
| 3 | 上游剩余功能子系统盘点 | [omp-phase10-third-ten-track-subsystems.md](./evidence/omp-phase10-third-ten-track-subsystems.md) | eval/task/命令交互/archive/记忆目标/自动化/二进制/流媒体/协作/配置提示/渲染细节十面收口；P9-11 复核成立（speculation 无新实现）；P9-04/05 五个设计增补点 |
| 4 | 升级执行准备 | [omp-phase10-fourth-ten-track-upgrade-readiness.md](./evidence/omp-phase10-fourth-ten-track-upgrade-readiness.md) | staging 7 阶段手册、npm 包实测（win32-arm64 缺版）、RPC 握手兼容、回滚灰度、消费 API 矩阵（**必改收敛 3 处**）、relay 迁移、**bun 1.4.2 阻断**、jest 回归清单、版本上报、CHANGELOG 盲区（40% 未记录） |
| 5 | 上游测试与夹具 | [omp-phase10-fifth-ten-track-test-references.md](./evidence/omp-phase10-fifth-ten-track-test-references.md) | MCP/RPC/tools/auth/LSP/daemon/session-vcs/agent/web 全套测试参照表（验收用例级） |
| 6 | 对齐与适配 | [omp-phase10-sixth-ten-track-alignment.md](./evidence/omp-phase10-sixth-ten-track-alignment.md) | provider 全景 111 KDL、错误分类对照 7 项补齐、行为风险清单（高3中5低3）、snapcompact 零适配、设置面零强制适配、thinking 4 适配点、xd:// 三类处置设计、relay E2E、**LSP 8 键零缺口**、性能基线方案 |
| 7 | 工具内核深挖 | [omp-phase10-seventh-ten-track-tool-kernels.md](./evidence/omp-phase10-seventh-ten-track-tool-kernels.md) | bash（movedCwd/进程族收割/o2ctl）、edit（sloppy/magic 12 轮）、read/grep/glob（**ideToolProxies 丢 details=P0**）、图像媒体 7 项、压缩链 4 项（手动 soft 兜底 P0）、**P9-19 官方解法四件**、审批 6 项（重试重放 P0）、提示词 5 条实测规则、skills 9 增补点 |
| 8 | 升级验收与发布体系 | [omp-phase10-eighth-ten-track-upgrade-acceptance.md](./evidence/omp-phase10-eighth-ten-track-upgrade-acceptance.md) | 冒烟 13 步、e2e 回归命令序、回滚演练 6 步、灰度四阶段、试前 11 项、**回归总清单 6 层（A-F）**、应急预案 8 类、**P0 依赖修正（W1 升级先行→W2 并行四路→W3 根修）**、版本面同步清单、PR 拆分 5 个含 commit 草案 |
| 9 | 本仓实施设计 | [omp-phase10-ninth-ten-track-implementation-designs.md](./evidence/omp-phase10-ninth-ten-track-implementation-designs.md) | details 透传、job 事件推送（纠偏数据源）、ChatMarkdown 块缓存、wait 互斥（一处分组改动）、压缩兜底四项、**P9-04/05/01/13 四大 P0 实施设计 + OAuth 两 PR 组织** |
| 10 | 交付组织定稿 | [omp-phase10-tenth-ten-track-delivery.md](./evidence/omp-phase10-tenth-ten-track-delivery.md) | **联合任务分解总表（W0-W3 × 14 worktree）**、61 号骨架、决策收敛 10 项（§5）、风险登记簿 15 条（Top5）、技术债 17 条 |
| 11 | 十八路一致性核查 | [omp-phase10-eleventh-eighteen-track-consistency-audit.md](./evidence/omp-phase10-eleventh-eighteen-track-consistency-audit.md) | 裁剪维度 T1-T10 + 材料维度 M1-M8 全量对比：一致 8 组；**P0 新增 7 项**（P10-17~21、26）、P1 新增 4 项（P10-22~25、27）、P2 8 条；Top5 修复优先级 |

> 十轮总结论：① 升级面最终收敛为 **3 处必改 + bun 1.4.5 一处环境阻断**，其余全部零适配或随升级自动获得；② 第九期 P0 五项全部完成实施设计并修正波次（升级先行，P9-13 拆两级，MCP 补丁 B→A→C→D）；③ 第十期性能回灌三大项全部有落点+设计+基线方案；④ 交付体系（任务分解/验收/回滚/风险/债务）齐备，61 号波次文档可据第十轮骨架直接起草。
>
> 十一轮补论（十八路一致性核查）：裁剪与材料逻辑一致率约三成——一致 8 组（压缩数值、grep 参数、图像预算表、contextFiles 去重、六桶漏斗、技能漏斗、output budget、snapcompact/LSP/设置面）；**新增 P0 七项**（tools:[] 语义反转、gateway trim 结构破坏→400、trim 超窗、后台投递未裁剪、goals 预算洗白、MCP era key 带凭据+host 未接线）；P1 四项（LSP 诊断上限、工具描述前缀稳定、read/grep/glob 口径、子代理 soft budget、技能 hint 冻结）；P2 八条。Top5 修复序：tools:[] → gateway trim → 后台投递 → details 透传 → goals 预算。

---

## 7. 验收命令与边界

- 相关改动：Jest 专项、`pnpm run typecheck`、`pnpm run lint`、`pnpm run rules:check`、`git diff --check`。
- 涉及界面/设置：明暗双主题实机核对，无空白、重复标题、字段或消息。
- 外部能力无法实测：标记 `skipped` 并写明原因、影响与后续验证步骤；不得用 mock 冒充完成。
- 本文件不修改 `build/ide`、`build/ide-tool-poc` 或 npm 锁文件；worker 升级必须先完成 P10-01 复评确认。
