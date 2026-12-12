# 第十二期 轨道 07：mnemopi / snapcompact / coding-agent(记忆·压缩·eval·hindsight) 只读分析

> 上游：`D:\code\oh-my-pi` @ `ec6b512c22`（HEAD，越过 v19.5.1），基线 `2c974c4c29`（19.4.1）。
> 区间：`2c974c4c29..HEAD`（本轨相关文件 473 commits），交付目标 **v19.5.1**（`1260b67459`）；tag 后提交仅登记无争议项。
> 下游：`D:\code\me\yuan-platform`（`vite` 分支），落点 `src/main/utils/aiRuntime/`（ide/chat、ide/memory、nativeCompaction、eval/runtimes、inference）。
> 性质：只读分析，未运行 build/test，未建 worktree；仅写本文件。

---

## 1. 变更概览

### 1.1 packages/mnemopi（记忆后端：向量召回阈值 / 嵌入健壮性 / 图形）
热点：`src/core/embeddings.ts`、`src/core/beam/recall.ts`、`src/core/polyphonic-recall.ts`、`src/core/episodic-graph.ts`、`src/core/fastembed-runtime.ts`、`src/core/runtime-options.ts`。

- **模型感知的向量召回余弦下限 `denseMinCosine`**（`0983f59e21`，19.5.1）：新增 `denseMinCosineForModel()`——`qwen3|harrier` 家族 0.5，其余 0.65；`effectiveDenseMinCosine()` 读取顺序为「运行时 `embeddings.denseMinCosine` → `MNEMOPI_DENSE_MIN_COSINE` → 家族默认」。线性召回 `scoreCandidate` 与复音召回 `VECTOR_VOICE_MIN_COSINE` 均改用该值。**算法/行为级**。
- **`denseMinCosine` 入参与校验加固**（`13e3ee2cd7`/`0f279a59af`/`d87de3bb92`）：设置经 `mnemopi.config` 透传到嵌套 `embeddings` options；`d87de3bb92` 起非有限/非正数覆盖被忽略并回退下一来源，正值上限 1；`scoreCandidate` 对 `dense===0` 且词法不达标者恒定丢弃；`enhancedRecallCacheScope` 以生效余弦为键，避免跨阈值复用缓存。
- **本地嵌入取消 512 token padding**（`89f6311fe5`）：fastembed 3.0.0 每次把输入 pad 到 512 窗口，短查询极慢并常触发自动召回超时。改为 `tokenizer.disablePadding()` + 单条前向，向量不变（cosine 1.0），短查询 CPU 约降 50×。
- **嵌入失败/初始化隔离**：`6983285507`（超时嵌入连接即断并回收卡死 init 租约）、`fd3460bc32`（embed worker 初始化等待有界）、`939c9e8fb0`（fastembed 运行时装不全时重试、默认跳过 onnxruntime-node CUDA 下载）、`5d4b9d04fd`/`1acdaf35db`（`ONNXRUNTIME_NODE_INSTALL_CUDA` 空值/用户覆盖处理）。
- **记忆图形链接上限**（`5f92ce7a71`，19.4.8）：每记忆链接数封顶、渐进裁剪存量、边读取按类型不再全扫；修复大记忆库召回/保存时终端冻结数分钟。
- **其余**：`cdecb29f23`（relevant 判定指南移入 judge state，降输入 token）；`4c4084d6f3`（预览按查询居中、共享词形态与 `useSynonyms` 处理）。

### 1.2 packages/snapcompact（快照压缩：帧形状 / 文本归档 / catalog 规则）
热点：`src/snapcompact.ts`、`test/snapcompact.test.ts`、`research/*`。

- **2048px 场合成 8on16-bw 的溢出修正**（`fa07650c11`，19.5.1）：新增 catalog 轴 `snapcompact-dense-max-frame-size`（Gemini 类设 1568），`denseCompanion(high, reader)` 在「帧边 > 读取方 dense 上限」时不再降档到 dense 中间栅格；解决 2048px `8on16-bw` 把 256×128 cell 塞进同 token 预算导致 Neon/Hydrogen/Carbon 召回骤降、Carbon 65k 思考超时。
- **按读取方帧形状重渲染 + 视图缓存键**（`5f16d761e8`/`19620`、`2dc8fab9e0`、`d2068a992b`、`4e950d001d`）：模型切换后用归档保留文本按目标模型帧形状重绘（Gemini 得 2048px 帧、有 `snapcompactShape` 用其形状、切回还原）；视图/渲染缓存键纳入 dense cutoff 与 catalog 规则版本（`revision`），并复用 hiPages。
- **文本归档读取方 `readerTakesArchiveText()`/`archiveInShape()`/`setFallbackProviderImageBudget()`**（19.4.5 新增；`fbc0309efd`/`f69fe263b5`）：无图像输入或经 catalog `snapcompact-text-archive` 指定的模型读保留文本；DeepSeek V4.1 Flash 走文本。
- **`readerImagesReadResults()` 支持 `catalog-endpoint` 规则**（`17a9c4c66c`/`e32daa3516`，19.5.1）：仅当请求直发 provider 自身 catalog 端点时把 host 作用域 `read` 结果渲染为图像，避免自定义 API/挂钩 provider 误走高成本图像通道。
- **19.4.2 破坏性**：`scanRenderability()`/`resolveShapeAndScan()`/`frames()` 由同步改 Promise（已装入已装字体扫描此前阻塞事件循环）。

### 1.3 packages/coding-agent：mnemopi / eval / hindsight / autoresearch / session compaction
- **mnemopi 集成**：`c6ae4bb16a` 把记忆 store 工作移出主线程（新增 `src/mnemopi/bank.ts`/`store-worker.ts`/`store-protocol.ts`，468 行 `state.ts` 重构），修复大记忆库处理时输入冻结；`cdecb29f23` 相关。
- **eval 单元（JS 运行时）**：
  - `d47592be0b`（19.5.1）：`tool.<name>(args, { signal })` 通过 worker 桥 `tool-cancel` 消息取消**单次**工具调用，宿主 abort 该 call 的 controller，杀正在跑的 shell，while 单元与其余调用继续；已 abort 的信号在发送前即抛。
  - `93b555fe1b`（取消即时结算）、`7e793fc1d9`（`log()` 行列/循环值渲染一致）、`57027f9b77`（JS 运行时 console/stdio 按 run 作用域隔离）、`b65d72656a`（Python 单元 `asyncio.run()`）、`5a3a2908c8`（Python 延迟 abort 至所有 deferred 阶段恢复）。
- **hindsight（外部记忆同步）**：`761fe25045`（按目录串行投递 outbox + 序号记录列出已编号事件，兼容旧扫描版）、`48128cc279`（保留序号免重扫 + drain 跳过陈旧快照）、`96c9770074`（直接 retain 后丢弃陈旧 full-session 快照）、`e0598b1247`（关机前持久化剩余轮次）、`46e0cbb773`/`8f34f7d1d6`（可配置会话标签并归一化）、`bfe1f9749e`（skill 召回用用户文本）。
- **autoresearch**：`helpers.ts`/`types.ts` 删除未用声明（`d8b3c6a30b`），`prompt.md`/`log-experiment.ts` 修正不存在的工具名/字段（`f169aa2e72`/`d15fb53bff`）；随仓库重构清理。
- **session/compaction 家族大重构**（`f68be17ed7` 等，归本轨的 `session/**/compaction*` 部分）：新增统一压缩方法注册表 `compaction/registry.ts`（remote/snapcompact/handoff/spotlight/shake/smolscan/soft + `requiresWarmPrefix`/`manualOverrides`/`rejectsFocus`）、`idle-gate.ts`（cache 冷启门：idle-timer / cold-resume，默认阈值 200K、`compaction.idleEnabled` 默认开）、`smolscan.ts`（`@smol` 扫描轮索引、标注关键轮逐字保留）、`spotlight.ts`、`handoff.ts`、`labels.ts`/`presentation.ts`；`276b053c4c`/`7a1e40092d`/`4893af068d`（shake 丢旧思考、跨 shake 保持聊天历史可见、方法标签统一）。

---

## 2. P0

| 级别 | 事项 | 上游依据 | 下游状态 | 落点 / 结论 |
|---|---|---|---|---|
| **P0** | shake **绝不重写工具调用参数**（旧行为把 `[shaken ~N tokens]` 占位写进 `toolCall.arguments`，模型会照抄进新调用） | `efd53c27ef`（**v19.5.1 之后**，无争议 bug fix，纳入登记） | **已合规（守护）**：下游 `shakeHistoryForModelSend` 只替换 `part.result`（工具结果正文）与 user/assistant 文本/代码块，从不触碰 `part.args`；`buildShakePlaceholder` 只写结果侧 | `ide/chat/chatContextCore.ts:2051` 区段。**无需改代码，需补回归断言**：shake 后任何 `part.args` 字节不变、无 `[shaken ~` 出现在 args |
| **P0** | 远端压缩前缀「在两次转换开始分歧处」截断，避免把保留工具批次的首轮带进摘要（重放配对成 `No result provided`，摘要记为失败） | `13478e2796`（19.4.10） | **部分/需核对**：下游 `nativeCompaction` 采用另一形态（`splitCompactionPrefix` 把 system/tools/history/thinking 四段切分，非「history-only 转换再按长度截」，故扩展钩子按位置追加消息导致的 overshoot 不直接成立）；但保留边界若落在 tool 调用与结果之间仍有同类风险 | `ide/chat/nativeCompaction/anthropicCompactionPrefixCore.ts`、`compactionPrefixContextCore.ts`。**需核对** `kept` 边界不切断并行工具批次；如切断，按上游「分歧点截断 + 注入提醒后不再重复」原则加固 |

> 说明：两条 P0 都不是「下游现有代码明确出错」，而是「必须确认/守护正确性」。shake 一项目前判定为已合规，仅需测试守护；远端压缩一项目前判定为待核对，若核对发现 kept 边界会切 tool 批次则升级为实际修复。

---

## 3. P1

| 级别 | 事项 | 上游依据 | 下游状态 | 落点 |
|---|---|---|---|---|
| **P1** | 超大工具输入「随整段交换一起折叠」（清空 call 参数 + 结果侧宿主注记），无 token 预算也生效；小输入不触碰 | `efd53c27ef`、`276b053c4c`（折叠占位计入预算、`elidedOutputTokens` 只报被删参数） | **缺失**：下游 shake 只裁剪结果正文，`part.args` 从不因过大而丢，超大 `write.content`/`edit.input`/`bash.command` 仍留在历史 | `chatContextCore.ts`（新增「整交换折叠」分支）；需保持 args 字节不变这一 P0 约束 |
| **P1** | `mnemopi.denseMinCosine` 模型感知余弦阈值（Qwen3/Harrier 0.5），并透传/校验/缓存键 | `0983f59e21`、`0f279a59af`、`d87de3bb92`、`13e3ee2cd7` | **N-A（架构不同）**：下游 `mnemopiBackend` 为本地 JSON + FTS5，**无向量/嵌入召回**，不存在余弦门槛 | `ide/memory/mnemopiBackend.ts`。仅当上游若要引入 pi-mnemopi 真包时采纳 |
| **P1** | snapcompact 2048px 合成中间帧不降档 dense（catalog 轴 `snapcompact-dense-max-frame-size`；Gemini 1568） | `fa07650c11`、`d2068a992b` | **缺失**：下游仅以外部 `@oh-my-pi/snapcompact` + `src/typings/oh-my-pi-snapcompact.d.ts`（无 `denseCompanion`/该轴声明），帧布局由外部包决定 | `src/typings/oh-my-pi-snapcompact.d.ts`、`ai/tools/ide/worker/ideToolWorkerFrames.ts`。升级外部包时须同步声明并核对 2048 dense |
| **P1** | 模型切换按**读取方帧形状**重渲染归档（Gemini/GPT 形状互转、切回还原、无字体则文本） | `5f16d761e8`/`19620`、`2dc8fab9e0`、`d2068a992b` | **缺失**：下游 worker 只跑 `compact`→`getPreservedArchive`→`viewWithoutFrames`，无按读取方形状 re-render | 同上（外部包 + worker 契约） |
| **P1** | OpenAI/Codex 远端压缩请求形状对齐常规轮（Text Verbosity、Responses Lite），复用上一轮 prompt cache | `d74d0402d5`、`b14193a40c`（首个失败后前进而非重放）、`76c71f92d2`（加密压缩项整存） | **部分/架构不同**：下游 OpenAI 侧走内联 `compaction_trigger` 项（`responsesCompactionRequestCore.ts`），前缀不变；Codex 独立压缩请求的 verbosity/`Responses Lite` 对齐未见 | `nativeCompaction/responsesCompactionRequestCore.ts`、`remoteCompactionReplayCore.ts`。核对 Codex 压缩缓存命中口径 |
| **P1** | 空闲压缩（cache 冷启）默认开启 + 冷恢复路由 + 统一压缩方法注册表（含 spotlight/smolscan 方法） | `44bd70f213`、`f68be17ed7`、`4893af068d` | **部分**：下游有 85%/95% 阈值 + idle 时间（`compactTriggerCore.ts` 默认 5 分钟）与静态 `methodOrder`（remote→snapcompact→handoff→shake→soft），**无 cache 冷启门、无 spotlight/smolscan 方法、无 handoff 后台策略** | `ide/chat/compactTriggerCore.ts`、`compactionMethodOrderCore.ts`、`compactModesCore.ts` |

---

## 4. P2 / P3 / N-A

| 级别 | 事项 | 上游依据 | 下游状态 | 落点 |
|---|---|---|---|---|
| P2 | eval 单工具调用 `{ signal }` 取消（worker `tool-cancel`，只杀该 call，单元继续） | `d47592be0b`、`93b555fe1b` | **N-A**：下游无 OMP eval JS 单元内核；dsh 工具桥（`runtimes/dsh/*`）已有 `signal` 透传到 `callTool`，但非「单元内单调用取消」语义 | `runtimes/dsh/DshMcpToolBridge.ts`（已具备 signal 基础） |
| P2 | 记忆嵌入隔离：本地嵌入取消 512 padding、store 移出主线程、embed init 截止、图形链接上限、fastembed 运行时装不全重试 | `89f6311fe5`、`c6ae4bb16a`、`6983285507`、`fd3460bc32`、`5f92ce7a71`、`939c9e8fb0` | **N-A/部分**：下游记忆无向量后端；但「嵌入/模型初始化有界等待」「运行时装不全重试」理念对下游 `inference/*`（onnx/transformers 本地推理）可借鉴 | `ide/memory/*`（N-A）、`inference/*`（借鉴） |
| P2 | Gemini 3.5 Flash-Lite 文本归档（catalog `snapcompact-text-archive`，`family "lite"` `>=3.5 <3.6`） | `c221404411`/`53f9508108` | **缺失**：下游无 catalog 规则消费，文本归档由外部包模型规则决定 | 外部 snapcompact / 无 catalog 层 |
| P2 | hindsight outbox 串行投递、序号记录、关机前持久化、可配置会话标签、full-session/last-turn 保存 | `761fe25045`、`48128cc279`、`96c9770074`、`e0598b1247`、`46e0cbb773`、`8f34f7d1d6`、`bfe1f9749e` | **缺失（未启用）**：下游 `memory.backend` 枚举含 `hindsight`，但 `resolveMemoryBackend` 将其解析为 `off`，无实际实现 | `ide/memory/resolveMemoryBackend.ts`、`memoryBackendTypes.ts` |
| P3 | autoresearch 提示词去不存在工具名/字段 | `f169aa2e72`、`d15fb53bff`、`d8b3c6a30b` | **N-A**：下游 `ide/research/researchGitCore.ts` 是 git 实验分支（`autoresearch/` 前缀）不同实现 | `ide/research/*` |
| N-A | 其它 compaction/session 主体（压缩后释放内存 `87f82365f5`、跨 rollover 保留原始用户请求 `b2433bd640`、跨 shake 历史可见 `7a1e40092d`、truncation、status-line cache_hit 口径 `42af5c2d8f`） | 多条 | 归 **T01 session 轨**，本轨不重复 | `session/*`（除 `session/**/compaction*`） |
| N-A | 字体渲染/native worker/PNG 编码（snapcompact 二进制侧） | 历史 | 外部包 + IDE writing 轨 | 不在本轨代码级移植 |

---

## 5. 破坏性 / 协议 / 依赖

- **packages/mnemopi**：`MnemopiEmbeddingRuntimeOptions` 新增 `denseMinCosine?`（`runtime-options.ts`）；新增导出 `denseMinCosineForModel`/`effectiveDenseMinCosine`（`embeddings.ts`）。向量召回行为默认值改变（Qwen3/Harrier 由 0.65→0.5，召回更多但精度阈值下降）。无 wire 破坏。
- **packages/snapcompact**：
  - **19.4.2 破坏性**：`scanRenderability()`/`resolveShapeAndScan()`/`frames()` 同步→Promise。
  - **19.4.5 新增 API**：`readerTakesArchiveText()`、`archiveInShape()`、`setFallbackProviderImageBudget()`；`denseCompanion` 签名由 `(high, api)` → `(high, reader?)`；catalog 新增轴 `snapcompact-dense-max-frame-size`、规则 `snapcompact-text-archive`。
  - 下游 `oh-my-pi-snapcompact.d.ts` 仍是**旧的最小同步声明**（`compact`/`getPreservedArchive`/`historyBlocks`/`viewWithoutFrames`），无 `readerTakesArchiveText`/`archiveInShape`/`denseCompanion`/`FRAME_TOKEN_ESTIMATE` 之外的新增项。升级外部包必须同步类型与 `ideToolWorkerFrames.ts` 调用点（`compact`/`getPreservedArchive` 已 `await`）。
- **packages/coding-agent**：eval JS worker 协议新增 `WorkerOutbound = { type: "tool-cancel"; id; runId }`，`RuntimeHooks.callTool(name, args, signal?)` 增可选第三参（向后兼容）；session 压缩方法注册表/`CompactionMethod` 枚举与 `compaction.methodOrder` 默认序变化（`remote→snapcompact→handoff→spotlight→shake→smolscan→soft`）；`compaction.idleEnabled` 默认开。
- **协议层**：Anthropic remote compaction 摘要口径（不再记 `No result provided`）属内容层，无 wire 字段破坏；OpenAI/Codex 压缩请求对齐常规轮（Text Verbosity/Responses Lite）属请求形状对齐，缓存命中口径变化。

---

## 6. 测试与验收

- **上游测试**（只读确认存在）：`packages/mnemopi/test/stale-model-vector-recall.test.ts`（#21805 家族：每模型阈值、NaN/0 覆盖被忽略、constructor 透传）；`test/graph-link-cap.test.ts`；`packages/snapcompact/test/snapcompact.test.ts`（dense cutoff/reuse hiPages）；`coding-agent/test/agent-session-snapcompact-reader.test.ts`；`test/eval/js-tool-call-cancel.test.ts`；`test/agent-session-anthropic-native-compaction.test.ts`（扩展 context 钩子追加消息 + 保留并行工具批次）；`test/hindsight-outbox.test.ts`。
- **下游验收建议**：
  1. shake 回归（无需改码）：断言喂入含含大 `args` 的 assistant 工具调用，`shakeHistoryForModelSend` 后 `part.args` 逐字段不变、结果正文按预期占位、无 `[shaken ~` 进入 args（当前 `contextShakeCore.test.ts` 已覆盖文本块/结果，缺 args 不变断言）。
  2. 远端压缩待核对：构造 keep 边界落在并行工具批次中间的场景，执行下游 Anthropic native compaction，断言摘要含 `No result provided` 或遗漏结果→加固（新增 jest 用例）。
  3. 超大工具输入折叠（若落地）：新增「strip args + 结果注记」单测，并断言 args 未被占位改写（与验收 1 互补）。
  4. snapcompact（若升级外部包）：2048px Gemini 归档中间帧仍保持 1568 上限的 dense 判定；模型切换后归档按目标帧形状重绘；无字体走文本。
  5. 空闲压缩（若引入冷启门）：cache 冷（无持久缓存）且在阈值以上 → 下一轮 prompt 前触发；持久缓存模型跳过。

- **门禁**（任务完成时执行，串行）：`pnpm run lint` → `pnpm run typecheck` → `pnpm test`（jest）。本轨只读分析不执行。

---

## 7. 风险与待决

- **待决 1（压缩方法体系）**：下游目前是「阈值/空闲触发 + 静态 methodOrder(5)」。上游 v19.4.9~19.5.1 演进为「统一注册表 + spotlight/smolscan + 冷启门 + 默认空闲压缩」。这是**大功能**而非 bug 修复，是否在 v19.5.1 周期同步需产品定夺；若只做 bug 同步，可暂不引入 spotlight/smolscan，仅评估 idle-gate 冷启门。
- **待决 2（远端压缩前缀）**：下游 `nativeCompaction` 切分模型与上游不同，需先实测 kept 边界是否切断并行工具批次；不断则降为「已验证无同类问题」，断则按上游分歧点截断法修复。改动触碰 native compaction 主链，需与 T01 session 轨先认领文件（`agent-session.ts` 在上游由 session 轨处理，本轨只改 `nativeCompaction/*`）。
- **待决 3（snapcompact 外部包）**：2048 dense、读取方形状、文本归档均依赖外部 `@oh-my-pi/snapcompact` 升级；下游若仍跑旧包，帧布局收益无法获得，且需同步 `oh-my-pi-snapcompact.d.ts` 与 `ideToolWorkerFrames.ts`（异步/新 API）。
- **风险 A**：`denseMinCosine` 默认 0.5 会提升召回率但可能引入误召回；下游当前无向量后端，暂不受影响，未来接入需评测。
- **风险 B**：`mnemopiBackend` 是本地 JSON 而非真 pi-mnemopi，本轨多数 mnemopi 变更对下游**不适用**；若误把上游 `denseMinCosine`/嵌入隔离当作「必修」，会做无效工。须明确「记忆后端架构不同」这一边界。
- **风险 C**：shake 折叠超大输入若实现不当，可能删掉模型发力所需的 `edit`/`write` 参数，导致重放/续跑失败；需保留 `path`/`file` 等标识字段（上游仅清空超大字符串参数并整段折叠），并保证会话落库原文不变。
- **未纳入**：`packages/agent` 的 `ThinkingLevel.Persistent`、`onTurnEnd.continuesTurn`、V2 streaming compaction 形状等属 agent/ai 轨；session 主体（模型切换、rollover、tree/rewind）归 T01。

---

## 8. 建议摘要

- **本轨 v19.5.1 同步优先级**：P0 两项以「守护/核对」为主——shake 已合规需补测试；远端压缩前缀需实测 kept 边界。P1 中真正对下游有落点的是「超大工具输入整交换折叠」「空闲压缩冷启门（可选）」「snapcompact 外部包升级（需先定升级计划）」。
- **强烈建议不做**：`denseMinCosine`、记忆嵌入隔离的代码级移植（下游无对应向量后端，N-A）；hindsight outbox（下游 `hindsight` 未启用，先落地后端再谈同步）。
- **明确边界**：本轨只改 `ide/chat/nativeCompaction/*`、`ide/memory/*`（若启用）、`inference/*`（借鉴）；`session/*` 主体与模型切换归 T01，避免同文件冲突。
- **可交付**：①shake 回归测试（零功能改动）；②远端压缩 kept 边界核对报告 + 必要加固；③若产品接受空闲压缩，引入 `idle-gate` 冷启门纯核心（低风险，纯函数可 TDD）。
