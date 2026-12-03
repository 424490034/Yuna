# 第十一轮 R8-09：packages 未覆盖功能再扫描（66/67/68 之外的新可搬运逻辑）

> 角色：第十一轮 OMP 同步第八轮（R8）探索代理 R8-09。
> 上游只读：`D:\code\oh-my-pi`，交付目标 `v19.4.0`（分析 HEAD `2c974c4c` = tag `v19.4.1`，**未发版**，仅用于版本归属核对）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区含其他会话未提交改动；本文**只读、只写本文件**，未改业务代码、未提交、未安装/构建）。
> 任务：逐包扫描 `packages/`，找出 66/67/68 尚未登记的可搬运逻辑，重点纯函数/协议/解析/格式化。
> 必读输入：66（§2/§3/§4/§12）、67（§4/§6/§10）、68（§3/§4/§5）、`phase11-r7-02/05/06/08/09/10`、`phase11-08-infra-collab`。
> 日期：2026-12-03。

---

## 0. 范围修正（先说明，避免误扫）

任务给出的包清单含 `markit`、`voice`、`sdk`，但 **v19.4.0/19.4.1 的 `packages/` 下并不存在这三个包**：

- `markit` 是 `packages/coding-agent/src/utils/markit.ts` + `packages/coding-agent/src/markit/converters/*`（已在 R7-06 C-06 登记，不整体搬）。
- `voice` 是 `packages/coding-agent/src/tools/tts*` + `packages/coding-agent/src/stt/*`（已在 R7-06 C-08~C-10 登记）。
- `sdk` 在**仓库根** `sdk/{go,python,rust}`，是 `omp --mode rpc` 语言绑定（已在 R7-08 N-07 判 N/A）。

`packages/` 实际目录：`agent`、`ai`、`browser-relay`、`catalog`、`coding-agent`、`collab-web`、`metaharness`、`mnemopi`、`natives`、`omptype`、`snapcompact`、`stats`、`tui`、`typescript-edit-benchmark`、`utils`、`wire`。本文只扫任务点名的面（`agent/ai/coding-agent/natives/tui` 属 66 主链，不在本轨）。

**去重基线（关键）**：`phase11-08-infra-collab.md:33-42` 已登记 stats 的 `chunked-insert`/`side-channels`/`usage-windows`/`user-metrics`/`frustration`/`spotlight-*`/`trace.ts`/`gain-aggregator`/`port-conflict`，以及 utils 的 `fetch-retry`/`sqlite`/`prompt`/`chalk`/`timing-buffer`/`aes-gcm`/`seeded-random`/`graphemes`/`view-split`；R7-09 已登记 AIU/fork/缺价/agentType/serviceTier/dated cards/rollup/tool_approvals。**这些不再重复登记。** 另经核对，下游已实测移植：`knowledgeQueryIntent`（mnemopi query-intent）、`weibullDecay`（mnemopi weibull）、`sideChannelsCore`、`term` 相关、`resources/browser-relay/extension/{teach,overlay,worker/schedules,worker/identity}`。本文只登记**仍缺**的部分。

**搬运性口径**：`L`=纯逻辑/纯函数；`U`=需 UI/i18n；`P`=需平台权限/构建环境；`N/A`=架构不适用。价值 P0/P1/P2/P3；工作量 S(≤1 人日)/M(2-4)/L(≥1 周)。

---

## 1. 结论摘要

1. **本轮新登记 13 项候选**（去重后），其中**建议立即 5 项**：`C-01` PTY 终端能力查询应答、`C-02` 路径树折叠格式化、`C-03` 容错/流式 JSON 解析、`C-04` 自然语言时间解析（记忆召回）、`C-06` 多 provider 图片 token 计费。
2. **下游比 66 描述的更完整**：stats 分析面、wire `relay-retry`、utils 多数零依赖工具、浏览器扩展的 `teach/overlay/schedules/identity` 均已在过往轮次落地；本轮价值集中在**「主进程运行时」与「模型-facing 解析/计费」的细粒度纯逻辑**，而非整套 UI。
3. **最被低估的三项**：`utils/src/vterm/query-responder.ts`（无终端应答的 PTY 会卡在 DA/DSR 探测）、`utils/src/json-lexer.ts`+`json-parse.ts`+`incoming-json.ts`（模型常吐非法 JSON：单引号/尾逗号/注释/Python 字面量）、`catalog/src/compat/image-tokenization.ts`（下游仅 OpenAI 平铺计费，缺 Anthropic/DeepSeek patch 口径）。
4. **判 N/A/已覆盖**：`packages/metaharness`、`packages/collab-web` 主体、`packages/omptype`、stats 全部分析模块、wire shell-trace/shell-viz（依赖 `omp-shell` native，下游未采用）、mnemopi triples/veracity/vector（bun:sqlite/向量，架构不同）。
5. 所有结论为**只读静态比对**，未运行 build/test/install；证据为 `文件:行号`。

---

## 2. 逐包扫描

> 每包：功能清单 / 下游对应物 / 未搬逻辑 / 搬运性。

### 2.1 markit（实为 coding-agent 子模块）
- 功能：文档转 Markdown 统一路由/缓存（`coding-agent/src/utils/markit.ts:22,133,173`、`markit/registry.ts:18-59`、`converters/{pdf,docx,pptx,xlsx,epub,xml}.ts`）。
- 下游对应物：`src/main/utils/ai/tools/repository/documentConvert*.ts`（pdf/docx/pptx/epub/xlsx）+ turndown；无 `xml→md`。
- 未搬：`xml→md` 转换、统一路由/字节哈希缓存。
- 搬运性：**L**（低价值；R7-06 C-06 已登记「不整体搬」）。→ 已登记。

### 2.2 voice（实为 coding-agent 子模块）
- 功能：TTS/STT 工具、云流式合成、xAI `/v1/stt`、Silero 端点检测（`tools/tts.ts`、`tts/cloud-stream.ts`、`ai/src/transcription/xai-stt.ts`、`stt/endpointer.ts`）。
- 下游对应物：`src/main/utils/aiRuntime/ide/voice/*` 基本齐全（本地/云 STT/TTS、流式播放、xai 运行器）。
- 未搬：仅局部行为（失败门控/端点切句）待核对。
- 搬运性：**L**（R7-06 C-08~C-10 已登记）。→ 已登记。

### 2.3 stats
- 功能：用量/成本/rollup/AIU/fork 去重/审批/trace/gain/frustration/spotlight/端口复用/分块插入。
- 下游对应物：`usageJournal*`、`usageRollup*`、`costAttribution*`、`costDashboard*`、`pricingCatalog*`、`metricsAudit*`、`sideChannelsCore`。
- 未搬：**无新增强项**——AIU/fork/缺价/agentType/serviceTier/dated/rollup/tool_approvals/usage-windows 已在 66/67/68+R7-09 登记；`chunked-insert/side-channels/user-metrics/frustration/spotlight/trace/gain/port-conflict` 已在 `phase11-08` §2.2 登记。
- 搬运性：**N/A（已覆盖）**。

### 2.4 wire
- 功能：collab 帧/TSP/Tape/stream/skillshare、`relay-retry`、`shell-trace`/`shell-viz`、`spotlight.ts`。
- 下游对应物：`src/main/utils/aiRuntime/ide/collab/*`（自研协议/relay）、`relayClientCore`。
- 未搬：`relay-retry`（R7-08 C-01 已登记）；`shell-trace/shell-viz` 依赖 `omp-shell` native（下游未采用，R7-11 S3 登记）；`spotlight.ts` 仅一个云端 URL（N/A）。
- 搬运性：**N/A（已登记/架构不适用）**。

### 2.5 mnemopi
- 功能：记忆后端/存储/检索；`temporal-parser`、`synonyms`、`query-intent`、`weibull`、`triples`、`veracity-consolidation`、`vector-*`、`text-window`、`token-counter`、`hindsight/outbox`。
- 下游对应物：`src/main/utils/aiRuntime/ide/memory/*`（JSON bank + FTS5/BM25 + `weibullDecay` + `knowledgeQueryIntent` + outbox）。
- 未搬：**`temporal-parser`（新）**、**`synonyms`（新）**；`triples`/`veracity`/`vector` 为 bun:sqlite/向量体系，架构不同（C08 已判 N/A）；`query-intent`/`weibull` 已移植；`text-window` 下游有分页/截断。
- 搬运性：**L**（temporal/synonyms）。

### 2.6 snapcompact
- 功能：把丢弃历史渲染成位图压缩帧（`src/snapcompact.ts`），依赖 native `renderSnapcompactPng` 与 catalog `image-tokenization`/`request-size`；`formatGroupedPaths` 用于文件清单。
- 下游对应物：无同物；`retainedPrompts`/字体回退已登记，整体属产品能力。
- 未搬：无独立纯逻辑（其纯逻辑依赖 `utils/path-tree` 与 `catalog/image-tokenization`，分列 C-02/C-06）。
- 搬运性：**N/A**（native + 产品特性）。

### 2.7 omptype
- 功能：轻量 schema/type 系统（`ark`、`from-json-schema`、`jsonschema/{pattern,validator,plan,...}`、`typebox`/`zod` 互操作）。
- 下游对应物：zod/ajv/JSON Schema 体系。
- 未搬：`jsonschema/pattern.ts` 锚定 pattern → char-code 校验编译器。
- 搬运性：**N/A**（替换整套 schema 栈成本过高；pattern 编译器价值低）。

### 2.8 catalog
- 功能：模型目录/价格/identity/compat（能力轴、prompt-cache、thinking/reasoning、image-tokenization、request-size、output-limits）/discovery/wire。
- 下游对应物：`pricingCatalog*`（长上下文分级）、`providerCompatRegistry`、`imageTokensCore`（仅 OpenAI 平铺）、`providerImageBudgetCore`/`providerImageCountBudgetCore`（请求体积/张数预算已移植）。
- 未搬：**多 regime 图片 token 计费（Anthropic 28px / DeepSeek patch / deliveredImageSize）**；**compat 算法子集**（`thinking-replay` token 计费、`reasoning-carry`、`prompt-cache-lookback/persistent/prewarm`）；`thinking-capability` 学习式探测。
- 搬运性：**L/P**（image-tokenization 为纯函数；compat 需目录元数据；能力标志族已在 66 §3 登记，仅算法细节新增）。

### 2.9 browser-relay
- 功能：Chrome 扩展（overlay/teach/panel/worker/offscreen-gif/schedules/identity/groups/foreign-frames/download-pairing）+ 主进程 relay 安装/协议。
- 下游对应物：`browser/v2/{install,protocol,nativeHost}`；`resources/browser-relay/extension` 已含 `overlay/teach/panel/worker/{schedules,identity,relay,...}`；`browserDownloadTracker`（Electron `will-download`）。
- 未搬：**offscreen GIF 录制（`offscreen/layout.ts`+`worker/gif.ts`）**；**`foreign-frames`（跨扩展 iframe 中和以恢复 debugger）**；`download-pairing`（Chrome 下载项配对，条件/N/A）；`groups`（标签组，可能内联）。
- 搬运性：**L/U**（GIF 需编码器；foreign-frames 纯 DOM 逻辑但依赖 relay debugger 场景）。

### 2.10 utils
- 功能：acp/ar（rar/7z/cab/iso/zip/tar 纯 JS 解码）、docx/dom/marked/readability/regex/vterm/turndown + 大量零依赖工具。
- 下游对应物：`linearRegexp`（regex 已移植）、`boundedJson`、`fetch-retry`、`sqlite`、`terminalProcessTreeCore`、外部 7z/unzip。
- 未搬：**`vterm/query-responder.ts`**、**`path-tree.ts`**、**`json-lexer.ts`+`json-parse.ts`+`incoming-json.ts` 容错/流式 JSON**、**`ar/*` 纯 JS 归档解码**（rar5/rar4/7z/cab/iso）。
- 搬运性：**L**（前四项均为纯逻辑/解析）。

### 2.11 sdk（仓库根，非 packages）
- 功能：`sdk/{go,python,rust}` 的 `omp --mode rpc` 客户端。
- 下游对应物：不驱动 omp RPC，IPC 为自研 nodeServer，ACP 为客户端方向。
- 搬运性：**N/A**（R7-08 N-07）。

### 2.12 metaharness
- 功能：benchmark/experiment/task harness、trace 聚合。
- 下游对应物：无消费方。
- 搬运性：**N/A**（66 §4、R7-08 N-06）。

### 2.13 typescript-edit-benchmark
- 功能：编辑基准夹具生成：`hunks`（块定位/唯一化/重解）、`mutations`、`verify`（格式化后对比+diff 统计）、`edit-shape-stats`。
- 下游对应物：编辑工具与 `agentSnapshotCore.renderHunks`（快照渲染，语义不同）；无基准夹具框架。
- 未搬：`hunks`/`verify` 的纯逻辑（可作为编辑工具测试基建）。
- 搬运性：**L**（测试基建，非运行时）。

### 2.14 collab-web
- 功能：浏览器 guest 客户端（协议/编解码/JSONL/重连/转录轮询/工具渲染/markdown+math）。
- 下游对应物：自研 `relayGuestSession`/`protocolCore`；markdown 用 remark-math/rehype-katex；JSONL 轮询（R7-08 C-07）登记；`math`/`format` 已覆盖。
- 搬运性：**N/A**（R7-08 N-04/N-05）。

---

## 3. 新可搬运候选（表格）

> 只列 66/67/68 + `phase11-08` + R7 证据未登记的新候选。ID 前缀 `C-XX`。所有上游行号取自 `v19.4.1`（与 19.4.0 在这些纯逻辑文件上一致，已核对无版本分支）。

| ID | 包 | 能力 | 上游证据 | 下游缺口 | 搬运性 | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C-01 | utils | PTY 终端能力查询应答（DA1/DA2/DSR/OSC10/11，跨 chunk 残片） | `utils/src/vterm/query-responder.ts:32-68,76-105`；测试 `utils/test/vterm-query-responder.test.ts` | 下游仅 `node-pty`（`terminalSessionService.ts:465`、`terminalSessionPtyFactory.ts:64`），无应答器；无终端应答的 PTY（agent 会话内运行、远程终端）会阻塞在能力探测 | L | P1 | S | 低（ConPTY 首帧 cursor handshake 需 `hostCursorHandshake` 选项，避免双应答） | **立即**（先实测确有阻塞再接） | 新 `terminalQueryResponderCore.ts`，接入 PTY 输出/写回链路 | 对齐上游测试：DA/DSR/OSC、跨块残片、home 光标、host handshake |
| C-02 | utils | 路径树折叠 + 分组格式化（单子目录链折叠，模型-facing token 优化） | `utils/src/path-tree.ts:67-96,104-119,135-147`；被 `snapcompact/src/snapcompact.ts:72` 使用 | 下游无 `buildPathTree`/`walkPathTree`/`formatGroupedPaths`（检索无命中）；find/grep/compaction 文件清单未折叠共享前缀 | L | P2 | S | 低（输出格式变化，需同步快照/测试） | **立即** | 新 `pathTreeFormatCore.ts`；接入 find/grep/compaction 文件清单 | 对齐 `utils/test/path-tree.test.ts`：单链折叠、URL 条目、去重、annotate |
| C-03 | utils | 容错/流式 JSON 解析（单引号/尾逗号/注释/Python 字面量/未转义引号；增量游标） | `utils/src/json-lexer.ts:1-21`；`json-parse.ts:46,303,316,378,428`；`incoming-json.ts:1-50`；测试 `utils/test/{json-lexer-string-scan,json-parse,parse-streaming-json-throttled}.test.ts` | 下游工具参数走 `partialJson` 与原生 `JSON.parse`；仅 `speculativeReadSession.ts:99-200` 做了部分字符串抽取；`JSON5` 仅用于配置文件（`config-delivery.ts:6`），未用于模型工具参数修复 | L | P1/P2 | M | 中（与既有 partialJson 路径并存，需保留原解析回退；大文件移植面） | **立即（先接工具参数修复子集）** | 新 `tolerantJsonCore.ts`（先 `repairJson`+`parseStreamingJson` 子集）；接入工具参数/流式参数解析 | 对齐上游：单引号、尾逗号、注释、`True/None/0x`、apostrophe 恢复、截断 `incomplete` |
| C-04 | mnemopi | 自然语言时间解析（today/yesterday/last week/ago/next monday 等）+ 时间标签 | `mnemopi/src/core/temporal-parser.ts:16-70,173-329,331-359`；测试 `mnemopi/test/temporal-parser.test.ts` | 下游 memory 无自然日期解析（仅 `weibullDecay.ts:99` 的时间戳正则）；检索 `parseNlDate/event_date/temporal_tags` 于 memory 零命中 | L | P1 | M | 中（英文-centric；中文场景需补 CJK 规则；时区/参考时间需明确） | **立即评估**（先英文+基础中文） | 新 `memoryTemporalParserCore.ts`；记忆抽取/召回的 temporal 维度 | 对齐上游：ISO/斜杠/月份名/相对周/ago/in/fuzzy；CJK 用例补充 |
| C-05 | mnemopi | 查询同义词扩展 + 停用词 + canonical 分组 | `mnemopi/src/core/synonyms.ts:1-42,44-146,162-197`；测试 `mnemopi/test/query-cache-synonyms.test.ts` | 下游 memory/BM25 仅各自 `STOP_WORDS`（`BM25.ts:5`、`teamSchedulerCore.ts:54`），无跨词同义扩展（检索 `expandQuery/getSynonyms` 无命中） | L | P2 | S | 低（词表英文；中文同义需加表） | **立即**（可与 C-04 同 PR） | 新 `memoryQuerySynonymsCore.ts`；BM25/FTS 查询扩展 | 对齐上游：normalize/expand/getSynonyms、停用词、未知词原样 |
| C-06 | catalog | 多 provider 图片 token 计费（OpenAI 32px patch、Anthropic 28px patch+预算、DeepSeek patch/downsample、`fixed`；`deliveredImageSize`） | `catalog/src/compat/image-tokenization.ts:108-140,181-219,221-259,262-302`；测试 `catalog/test/image-tokenization.test.ts` | 下游 `src/main/utils/aiRuntime/core/imageTokensCore.ts:44-60` 仅 OpenAI 平铺（512px tile+85+170），无 Anthropic/DeepSeek/regime；请求体积/张数预算已由 `providerImageBudgetCore`/`providerImageCountBudgetCore` 移植 | L | P1/P2 | M | 中（需 provider identity→rule 映射；与 P0-10 目录身份键耦合） | **立即（先补 Anthropic/DeepSeek 两种）** | `imageTokensCore.ts` 增 regime 分支；图片投放前按 `deliveredImageSize` 缩放坐标系 | 对齐上游：patch 边界、resize 定点、budget 钳制、delivered size |
| C-07 | catalog | compat 算法子集：`thinking-replay` token 计费、`reasoning-carry` 跨 host、`prompt-cache-lookback/persistent/prewarm` | `compat/thinking-replay.ts:19`；`reasoning-carry.ts:30,57`；`prompt-cache-lookback.ts:15`；`prompt-cache-persistent.ts:10`；`prompt-cache-prewarm.ts:10` | 下游 `providerCompatRegistry` 有部分能力，但无这些具体算法；66 §3「能力标志族」已登记标志面，算法细节未登记 | L/P | P2 | M | 中（依赖 catalog 元数据/级联；勿与「能力标志族」重复实现） | 条件（随目录元数据） | 新 `providerCompatAlgorithmCore.ts`；消费于请求编码/计费 | 对齐上游：signature vs output token、carry 同 class/family/revision、lookback 整数校验 |
| C-08 | catalog | 学习式思考能力探测与缓存（probe format/efforts/attempts，30 天/1 天 TTL，overlay 到 unverified model） | `catalog/src/thinking-capability.ts:107-150,152-208,210-228,231-268` | 下游无运行时探测/缓存（R7 相关「reasoning 梯度对象发现」为发现侧，非探测缓存） | L/P | P3 | M-L | 中（探测请求成本、缓存键 endpoint 规范化、失败不写） | 延后 | 新 `thinkingCapabilityProbeCore.ts` + 缓存 | probe 解析/attempts 校验/TTL/overlay |
| C-09 | browser-relay | 动作 GIF 录制几何（帧布局、标签避让、拖拽箭头、进度/延迟）与导出串行化 | `browser-relay/extension/offscreen/layout.ts:10-56`；`worker/gif.ts:1-25`；`offscreen/main.ts`；测试 `test/gif-layout.test.ts` | 下游扩展资源无 `offscreen/`，无 GIF 导出；有截图（`worker/page-shot.js`） | L/U | P3 | M | 中（需 GIF 编码器/offscreen；体积/性能） | 延后（产品需要时） | 新 offscreen 文档 + `gifLayoutCore.ts`；导出串行队列 | 对齐 `gif-layout.test.ts`：frame/label/dragHead、delay |
| C-10 | browser-relay | 跨扩展 iframe 中和以恢复 debugger（`chrome-extension://` 拒绝的 retry/sweep） | `browser-relay/extension/foreign-frames.ts:1-30`（含重试 50/100/200/400ms） | 下游扩展无该文件；若下游经 relay 控制外部 Chrome 且遇密码管理器内联框会 `attach/sendCommand` 失败；Electron 内嵌浏览器场景可能不触发 | L | P3 | S-M | 中（仅 relay debugger 场景；误清空第三方 frame） | 条件 | 新 `foreignFramesCore.ts`；仅在 relay 驱动标签页启用 | sweep 注入、URL 恢复、重试退避 |
| C-11 | browser-relay | 页面下载报告与 Chrome 下载项配对（guid↔id，超龄/完成清理） | `browser-relay/extension/download-pairing.ts:20-76` | 下游 Electron 用 `will-download`（`browserDownloadTracker.ts`）；Chrome relay 扩展无该配对；场景不同 | L | P3 | S | 中（下游架构未必需要） | 待决/N-A | 若 relay 外部 Chrome 下载需精确配对再引入 | 配对/超龄/中断/完成 |
| C-12 | typescript-edit-benchmark | 编辑块唯一化与重解（`renderHunks`/`solveRenderedHunks`/`placementsFromDiff`）+ 格式化后对比与 diff 统计 | `src/hunks.ts:33-264`；`src/verify.ts:81-120`；测试 `test/hunks.test.ts`、`test/verify.test.ts` | 下游无基准夹具框架；`agentSnapshotCore.renderHunks` 为快照渲染，语义不同 | L | P3 | S-M | 低（测试基建，不进入运行时） | 延后（补编辑工具基准时） | 新 `editBenchmarkHunksCore.ts`（测试目录/脚本） | 对齐上游 hunks/verify 用例 |
| C-13 | utils | 纯 JS 归档解码（rar5/rar4/7z/cab/iso/zip/tar） | `utils/src/ar/rar/rar5-decoder.ts`(361 行)、`rar4-decoder.ts`(417)、`sevenzip/decode.ts`(184)、`cab.ts`(383)、`iso.ts`(708)、`zip.ts`(722)；测试 `utils/test/ar/*` | 下游依赖外部 7z 二进制（`filee/engineArchive.ts:24,45,75`、`engineUnpack.ts:20`）与 `unzip`；无进程内纯 JS 解码 | L | P3 | L | 中（大工程量；与内置 7z 重复；安全/边界） | 延后/不做（除非要去外部二进制） | 视需要新增 `archiveReaderCore` | 对齐 `test/ar/{rar,sevenzip,cab,iso}.test.ts` |

> 说明：C-06 的请求体积/张数预算部分（`compat/request-size.ts`）**下游已移植**（`providerImageBudgetCore`/`providerImageCountBudgetCore`），故不单列。

---

## 4. Top 10 排序

| 排名 | ID | 名称 | 价值 | 量 | 立即 | 理由 |
|---:|---|---|---|---|---|---|
| 1 | C-01 | PTY 终端能力查询应答 | P1 | S | 是 | 无应答的 PTY 会静默阻塞数秒甚至挂起；纯函数、零依赖、上游有完整测试 |
| 2 | C-03 | 容错/流式 JSON 解析 | P1/P2 | M | 是 | 模型常吐非法 JSON；直接提升工具调用成功率；下游仅碎片化解析 |
| 3 | C-06 | 多 provider 图片 token 计费 | P1/P2 | M | 是 | 直接影响上下文计量与成本口径；下游仅 OpenAI 一套 |
| 4 | C-04 | 自然语言时间解析（记忆） | P1 | M | 是 | 记忆召回的时间维度缺口；可显著改善「上周/昨天」类查询 |
| 5 | C-02 | 路径树折叠格式化 | P2 | S | 是 | 模型-facing token 优化，find/grep/compaction 通用 |
| 6 | C-05 | 查询同义词扩展 | P2 | S | 是 | 与 C-04 同域，低成本提升召回 |
| 7 | C-07 | compat 算法子集 | P2 | M | 条件 | 补计费/缓存/推理回放算法，依赖目录元数据 |
| 8 | C-09 | 动作 GIF 录制 | P3 | M | 否 | 产品型能力，需编码器/offscreen |
| 9 | C-12 | 编辑基准 hunks/verify | P3 | S-M | 否 | 测试基建，提升编辑工具回归质量 |
| 10 | C-10 | 跨扩展 iframe 中和 | P3 | S-M | 条件 | relay debugger 场景的价值高但场景窄 |

> C-08/C-11/C-13 并列延后：C-08 探测成本高、C-11 架构可能不需要、C-13 工程量大且已有外部 7z。

---

## 5. 不搬 / N/A / 已覆盖

| 项 | 归属 | 原因 |
|---|---|---|
| stats `AIU/fork/缺价/agentType/serviceTier/dated/rollup/tool_approvals/usage-windows` | R7-09 / phase11-08 | 已登记 |
| stats `chunked-insert/side-channels/user-metrics/frustration/spotlight-*/trace/gain-aggregator/port-conflict` | phase11-08 §2.2 | 已登记（且 `sideChannelsCore` 下游已实现） |
| wire `relay-retry` | R7-08 C-01 | 已登记 |
| wire `shell-trace`/`shell-viz` | R7-11 S3 / 66 | 依赖 `omp-shell` native，下游未采用；N/A |
| mnemopi `query-intent` | 下游 `knowledgeQueryIntent.ts` | 已移植（含中文模式扩展） |
| mnemopi `weibull` | 下游 `weibullDecay.ts` | 已移植 |
| mnemopi `triples`/`veracity-consolidation`/`vector-*` | C08 N/A | bun:sqlite/向量体系，下游 JSON bank 架构不同（只借鉴「NULL/非文本不阻塞」原则） |
| utils `snowflake` | 下游 `goalModeCore.ts` 注释 | 下游已明确用 `goal-<ts>-<rand36>` 替代 Snowflake（有意为之，不作缺口） |
| utils `graphemes`/`view-split`/`fetch-retry`/`sqlite`/`prompt`/`chalk`/`timing-buffer`/`aes-gcm`/`seeded-random` | phase11-08 §2.1 | 已登记 |
| utils `math-delimiters` | — | 下游 markdown 用 remark-math/rehype-katex（`MarkdownPreview.tsx:7-8`） |
| utils `regex`（linear regexp） | 下游 `src/main/utils/regex/*` | 已移植（Pike VM） |
| utils `incoming-json` 的全量 RPC 流式用法 | 下游 nodeServer | 已由 partialJson/nodeServer 承担；仅 C-03 取工具参数修复子集 |
| catalog 能力标志族（supports*/omit*/portable 布尔） | 66 §3 P1「能力标志族」 | 已登记；仅 C-07 的算法细节为新增 |
| catalog `model-tokenizer` 家族映射 | 66 §5.2 R2「模型→编码映射」 | 已登记为 tokenizer 轨，不重复；可作 R2 输入 |
| catalog discovery/wire/collapse/model-catalog-format | 66 P0-10 / §4 | 与上游目录/编译体系强绑定，下游自有体系；N/A |
| omptype 全量 | — | 替换 zod/ajv 成本过高；N/A |
| snapcompact 主体 | — | native 渲染 + 产品特性；retainedPrompts/字体已登记 |
| metaharness 全量 | 66 §4 / R7-08 N-06 | 无消费方；N/A |
| collab-web 主体 | R7-08 N-04/N-05 | 自研协作模型；N/A |
| sdk go/python/rust | R7-08 N-07 | 不驱动 omp RPC；N/A |
| browser-relay `teach/overlay/schedules/identity` | 下游 `resources/browser-relay/extension` | 已移植 |
| browser-relay `download-pairing` | R7-06 C-07 邻域 | 下游 Electron `will-download` 架构不同，条件/N/A（C-11） |

---

## 6. 风险与待决

1. **版本口径**：本轮锁 `v19.4.0`。C-01/C-02/C-03/C-04/C-05/C-06/C-13 均为纯逻辑，`v19.4.0..v19.4.1` 无相关分支；C-07/C-08 依赖目录元数据，需按 19.4.0 目录核对。
2. **PTY 应答重复（C-01）**：ConPTY 主机自带一次 cursor handshake（`PSEUDOCONSOLE_INHERIT_CURSOR`），必须按上游 `hostCursorHandshake` 跳过首帧，否则把多余应答喂回程序。需在 Windows ConPTY + 渲染 xterm 同时在场时实测「不双答、不误答」。
3. **JSON 解析并存（C-03）**：下游已有 partialJson/严格 `JSON.parse`；移植需保留回退与开关，避免把「宽容解析」用于不可信/安全敏感字段（如配置、权限）。建议只用于模型工具参数/流式增量。
4. **图片计费映射（C-06）**：需要 provider identity→rule 映射，与 66 P0-10「provider 身份键」耦合；未建立映射前只能对已知 provider 生效，未知回落平铺。
5. **记忆解析语言（C-04/C-05）**：上游词表/正则英文为主；下游中文用户需要 CJK 时间词与同义词表，需产品确认精度/误报容忍度。
6. **GIF/foreign-frames（C-09/C-10）**：均属 Chrome 扩展场景，且 GIF 需 offscreen + 编码器（体积/性能）；foreign-frames 只在「relay 驱动外部 Chrome 且遇密码管理器内联框」时触发，需实测确认下游是否复现。
7. **归档解码（C-13）**：纯 JS rar/7z 工程量大、安全面大；下游已有内置 7z 二进制与 unzip，除非明确「去外部依赖」否则不做。
8. **未确认项**（单列）：
   - 下游 agent 会话内 PTY / 远程终端是否真的会因 DA/DSR 阻塞（C-01 需实测）。
   - 下游是否存在除 `speculativeReadSession` 外的容错 JSON 入口（C-03 落点需再核）。
   - 多 provider 图片 token 的实际账单是否已由 provider 侧 usage 覆盖（若覆盖，C-06 价值下调）。
   - 下游 relay 外部 Chrome 下载是否需要 `download-pairing`（C-11）。
   - `thinking-capability` 探测是否符合下游成本/隐私策略（C-08）。

---

## 7. 结论

1. 66/67/68 主链与 R7 已覆盖绝大多数 `packages/` 可搬逻辑；本轮**真正的新缺口集中在四个纯逻辑面**：**PTY 能力应答（utils/vterm）**、**容错/流式 JSON（utils/json-*）**、**自然语言时间+同义词（mnemopi）**、**多 regime 图片 token 计费（catalog）**，以及一个通用 **路径树折叠格式化（utils/path-tree）**。
2. 建议**立即 5 项**：`C-01`、`C-02`、`C-03`、`C-04`、`C-06`；其中 `C-05` 可作为 `C-04` 的低成本同 PR 增量，`C-07` 随目录元数据条件推进。
3. 其余为产品/测试基建/高工程量项（GIF、iframe 中和、下载配对、编辑基准、纯 JS 归档解码），不阻塞 W0/W1 主链，登记待决。
4. 所有候选均不新增对上游 `@oh-my-pi/*` 包的依赖，可按下游风格改写为纯 TS 模块并补 Jest；实施前须按各自风险项做开关与回退。

---

*证据边界：本文基于上游 `D:\code\oh-my-pi` 与下游 `D:\code\me\yuan-platform` 的只读源码检索/比对；未运行 build/test/install，未修改业务代码、上游仓库或其他文档。下游工作区存在其他会话改动，行号以当前工作区为准。*
