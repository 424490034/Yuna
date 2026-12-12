# 第十二期 OMP 同步 · G2 Provider/认证/模型/传输 · 遗漏扫描（只读）

> 上游：`D:\code\oh-my-pi`，区间 `2c974c4c29..HEAD`（HEAD `ec6b512c22`=`v19.5.1`+34）；下游：`D:\code\me\yuan-platform`（`vite`）。
> 扫描范围：`packages/ai/**`、`packages/catalog/**`、`packages/omptype/**`、`coding-agent/src/{secrets,config}/**`、`crates/{predict,voice,web}/**`。
> 方法：`git log/diff --stat`（本区间 G2 文件集 **493 文件，+26722/−5636**）、读 `packages/ai/CHANGELOG.md` 与 `packages/catalog/CHANGELOG.md` 的 `[Unreleased]`~`[19.4.2]` 全段、定向 `git show`、下游 grep/读源码判定。**只读**，未改源码、未建 worktree、未跑 build/test。
> 去重前提：已读 `70-第十二期OMP同步清单.md` §2/§3 与 T04/T05/T06 逐轨证据；本文件**只登记新增候选**，重复项见 §5。
> 口径：P1=高价值能力/正确性缺口；P2=次要/可灰度机制；P3=记录/延后；N-A=架构不适用或数据类。

---

## 1 概览

- **`crates/predict` / `crates/voice` 本区间 0 提交**（`git log 2c974c4c29..HEAD -- crates/predict crates/voice` 为空）→ 整轨 N/A（见 §4）。
- **`crates/web` 仅 10 提交但 +1417/−569 行**，`write/math.rs` 新增 405 行、`write/markdown.rs` 重写 944 行：web reader 的**代码/公式/表格保真、整页渲染、UA 阶梯 + 导航头**是明确新能力；T02 仅覆盖「accept-encoding 首请求压缩」，未覆盖这些（见 G2-09/G2-10）。
- **`coding-agent/src/config` 新增 4 个文件**（`cache-retention.ts`/`closest-value.ts`/`endpoint-type-probe.ts`/`provider-endpoint-type.ts`）与 `service-tier.ts` 大幅扩展：对应 **prompt-cache 保留配置面、serving-engine 指纹探测、模型 `:<speed>` 选择器**（见 G2-02/03/04）。
- **`packages/ai` 余下未登记机制**：thinking-off 多编码并发探测（`dialectUnverified`/`forceReasoningOff`）、`thinkingProgressUpdates`、`onProviderRetry`+`stallSignal`、Claude Code 订阅对齐、Antigravity CLI 作为 provider（架构不同，见 §4）。
- **`packages/catalog`**：MiniMax tokenizer（新 tokenizer 族，下游已服务 MiniMax 但无其 tokenizer）、9 个本地 serving-engine 兼容规则（下游仅 5 个）、`endpoint-types`/别名/`closestValue`。
- 下游事实基线：worker 运行时 `@oh-my-pi/pi-ai` 仍锁 **19.4.0**；下游自研等价层在 `src/main/utils/aiRuntime/core/**`（`llmErrorClassifyCore`/`thinkingLadderCore`/`serviceTierCore`/`imageTokensCore`/`tokenCounterCore`/`connectionPrewarmCore` 等）与 `aiHelper/ai/provider/omp/**`。

---

## 2 新增候选表

> ID 前缀 G2=本轨。优先级判定基于「下游是否有等价能力」；「部分」=有框架/子集但语义或覆盖面不足。

| ID | 能力 | 上游落点/提交 | 下游现状 | 优先级 |
|---|---|---|---|---|
| **G2-01** | **thinking-off 多编码并发探测 + `thinking.dialectUnverified` + `forceReasoningOff`**：对 dialect 未定的 openai-completions 模型，关闭思考时**并发**探测 5 种 off 编码（resolved / `reasoning_effort:"none"` / `chat_template_kwargs.thinking+enable_thinking=false` / 顶层 `enable_thinking:false` / `reasoning:{enabled:false}`），首个被接受即缓存；`forceReasoningOff` 永不探测只用缓存 | 19.4.2；`packages/ai/src/utils/thinking-loop.ts`、`types.ts`、`providers/*`；`ThinkingCapability{enable,disable}` 双向形状 | `aiHelper/ai/provider/omp/thinkingProbe.ts` 有多格式 probe（`resolveOmpThinkingProbeFormats` 分组、含 `none`），但**无** `dialectUnverified` 门控、**无** `forceReasoningOff`（全仓 0 命中）、未见 5 编码并发与「首个接受即缓存」语义 | P2（部分） |
| **G2-02** | **本地 serving-engine 兼容规则扩展 + 端点指纹探测**：新增 `tensorrt-llm`/`dynamo`/`lmdeploy`/`mlx-lm`/`mistral.rs`/`tabbyapi`/`koboldcpp`/`localai`/`xinference` 引擎规则（各自 thinking/effort 通道：template kwargs / 顶层 `reasoning_effort` / 顶层 `enable_thinking`）；`compat/endpoint-detection`（GET-only `/models`+引擎路由指纹，7d/1d 缓存）、`endpointTypes()`/别名、`closestValue` 模糊匹配配置 | 19.4.2；`catalog/src/compat/{providers,axes,endpoint-detection,remote-image-urls}.ts`、`rules/providers/*.kdl`（sglang/tensorrt-llm/dynamo/lmdeploy/mlx-lm/mistral.rs/tabbyapi/koboldcpp/localai/xinference）；`coding-agent/src/config/{provider-endpoint-type,endpoint-type-probe,closest-value}.ts` | `compat/requestCompatPolicyCore.ts:193` `CHAT_TEMPLATE_VENDORS` 仅 `vllm/sglang/ollama/lmstudio/llamacpp`；**无** 9 个新引擎、**无**端点指纹探测、无 `endpointTypes`/别名、无 `closestValue` 模糊 | **P1**（部分） |
| **G2-03** | **prompt-cache 保留配置面**：`providers.cacheRetention`（`auto/short/long/none`）+ `task.agentCacheRetentionOverrides`（按 agent 名的稀疏覆盖 map，`null` 清除低优先项） | `coding-agent/src/config/cache-retention.ts`（`CACHE_RETENTION_SETTING_VALUES`/`validateAgentCacheRetentionOverrides`） | 下游 `CacheRetentionMode = 'none'|'short'|'long'`（`core/types.ts:9`）仅**运行时**用于一次性记忆=`none`（`oneshotCacheRetentionCore`），**无** `auto` 语义、**无**配置级 per-provider/per-agent 覆盖面 | P2（部分） |
| **G2-04** | **模型 `:<speed>` 选择器 + ultrafast→priority 降级**：`:fast/:ultrafast/:slow/:std` 后缀（`^opus:fast`、`--model opus:fast`），`parseModelSpeed`/`supportedModelSpeeds`/`MODEL_SPEED_TIERS`，`realizesServiceTierSetting` 对「只实现 priority 回退」的模型放行 ultrafast 并降级 Fast | `coding-agent/src/config/service-tier.ts`（+`resolveModelServiceTier` 降级，`ai/types` `realizesPriorityServiceTier`/`shouldSendServiceTier`） | 下游 `serviceTierSettingsCore.ts` 有 `modelSupportsUltrafast` 布尔，但**无** `:<speed>` 后缀解析、无 `supportedModelSpeeds`、无 ultrafast→priority 家族降级规则 | P2（部分） |
| **G2-05** | **`thinkingProgressUpdates` 流选项**：Claude 在工具调用间写进度更新时，显示进度而非 thinking 摘要 | 19.4.3；`packages/ai` `StreamOptions.thinkingProgressUpdates` | 全仓 0 命中 `thinkingProgressUpdates` | P2（缺失） |
| **G2-06** | **`onProviderRetry` + `stallSignal` 流选项**：重试前回调（attempt/HTTP status/reason/backoff）；abort stall 信号标记在飞请求为 stalled 以便重试 | 19.4.9；`packages/ai` `StreamOptions.onProviderRetry/stallSignal` | 全仓 0 命中 `onProviderRetry`；`stallSignal` 无（仅 UI 的 `localInstallSignal` 同名无关） | P2（缺失） |
| **G2-07** | **MiniMax tokenizer 族**：MiniMax M1–M3.x 使用自有 tokenizer 而非 OpenAI 回退 | 19.4.3；`catalog/src/model-tokenizer.ts` + tokenizer 表 | 下游 `tokenizer/tokenizerCatalog.ts` 家族仅 `openai/qwen/deepseek/kimi/glm`；**无** minimax/mimo/gemini4 族；下游已服务 MiniMax（`minimax-*` 1M ctx 启发）但 token 估算回退 OpenAI | P2（缺失） |
| **G2-08** | **Claude Code 2.1.336 订阅对齐**：版本/`beta` 列表与顺序/每请求归因头/billing 头内含 prompt+turn 字段/`diagnostics`/`metadata.user_id` 键序；usage probe 仅发 OAuth beta；自定义 baseUrl 不发顶层 `diagnostics` | 19.4.3 / 19.4.4；`providers/anthropic-headers.ts`、`anthropic-identity.ts`、`claude-code-fingerprint.ts` | 下游 `core/anthropicHeaders.ts`+`anthropicApiVersionCore.ts`+`aiHelper/ai/feature/anthropicHeadersFeature.ts` 有 Anthropic 头机制，但无此轮 Claude Code 指纹/beta 顺序/diagnostics 抑制的精确对齐 | P2（部分） |
| **G2-09** | **web reader 代码/公式/表格保真 + 整页渲染**：保留高亮源码布局与语言（忽略行号槽/非活动编辑器）；从 `\(\)`/`\[\]`/`$$`/MathJax/KaTeX/MathML 恢复 TeX 源、去视觉重复；保留语义表格行/跨列、摊平布局网格；`read <url>` 默认整页模式、链接文档经 reader 选择探测 | `0bfefe3664`（math.rs +323、markdown +867）、`5e91ed5d9c`、`4ff706c0e8`；`crates/web/src/write/{math,markdown}.rs`、`reader.rs`、`select/pipeline.rs` | 下游 `ai/tools/openclaw/webFetch/{readabilityCore,readerChainCore,readerPipeline}.ts` 为自研 readability 链；grep 无 `mathml/katex/mathjax`/公式恢复，无整页渲染契约（默认主内容选择） | P2（部分） |
| **G2-10** | **web fetch 动态 UA 阶梯 + 导航头**：`agent_ladder(now_ms)` 由 Chrome 131 发布日 + 4 周节奏推导当前 major（替代固定 UA 列表）；发送 `Sec-Fetch-Dest/Mode/Site/User` + `Upgrade-Insecure-Requests`（部分边缘拒绝缺这些头的浏览器 UA）；首请求协商压缩 | `cf0d307819`、`b3e9aa96b0`、`9a47bc6524`；`crates/web/src/{remote,strategy,sniff}.rs` + utils UA | 下游 `webFetchUtils.ts`/`webShared.ts` 无 `Sec-Fetch`/`agent_ladder`（grep 0 命中）；`remote`/首请求压缩见 T02 已登记（部分重叠） | P2（缺失） |
| **G2-11** | **GLM 4.7+ reasoning 跨轮保留（Z.ai/Zhipu）** | 19.4.10；`providers/zhipu*` | 下游 `core/zhipuTransport.ts` + `requestCompatPolicyCore` GLM 支持；是否保留跨轮 reasoning 待复核（`reasoningContentReplay` 测试存在） | P2（待复核） |
| **G2-12** | **Kiro 计费 credits 上报 + 缺失 token 记 unknown 而非 0** | 19.4.10；`providers/kiro/*` | 下游无 kiro provider（grep 1 命中为无关） | N-A |
| **G2-13** | **Amazon Ergo（Bedrock）reasoning summaries 作 thinking + 跨轮保留** | 19.4.8；`providers/amazon-bedrock.ts` | 下游 bedrock 支持薄（grep 14，多为类型）；无 ergo reasoning 显示 | P3 |
| **G2-14** | **GitHub Copilot AI credits 记账 + Gemini 无 billing 帧记 unknown** | 19.4.7；`providers/github-copilot*` | 下游 copilot 仅 6 命中（非原生 provider） | N-A |
| **G2-15** | **Mistral `model_length` finish reason 归为 length stop 而非 provider error** | 19.4.7；`error/finalize.ts` | 下游 `llmErrorClassifyCore` 是否区分该 finish reason 待复核 | P3 |
| **G2-16** | **`omitThinking` 对 Cursor 生效；Kimi K3 保留 thinking（历史依赖它）** | 19.4.7；`omitThinking`/cursor | 下游无 cursor provider | N-A |
| **G2-17** | **认证：`from="<instant>"` 定时 disable provider（公告停服） + OAuth `fallback-port` 第二回调端口（codex 1457）** | 19.4.5 / 19.4.4；`catalog rules/auth/*.kdl`、`registry/oauth/callback-server.ts` | 下游无 `fallbackPort`/`from=<instant>` 调度（grep 0 命中）；OAuth 走自研 `oauthPkce`/`deviceCode`/`callback-server` | P3 |
| **G2-18** | **图像生成/编辑尊重 `compat.extraBody` provider 专有字段**（如 SenseNova `watermark:false`） | 19.4.10；`images/openai-images.ts`、`compat.extraBody` | 下游 `imagePipelineCore`/`imageEncodeCore` 是否透传 provider 专有 extraBody 待复核 | P3 |
| **G2-19** | **Antigravity CLI 作为 pi-ai provider**：会话存储跨多工具/`/shake`/压缩保持、历史重放超限报错不丢最新 prompt、绕过 ~10KB 工具输出限、idle 进程回收、pay-as-you-go 等价成本 | 19.4.8~19.4.10；`providers/antigravity-cli/**`、`images/antigravity-cli*` | 下游为 **Cloud Code Assist 信封**路线（`core/antigravityEnvelopeCore.ts`/`antigravityResponseCore.ts`，直连 API）而非 spawn CLI 作 provider；CLI 仅 `codeCli/antigravity.ts` 启动器 | N-A（架构不同） |
| **G2-20** | **Anthropic 连接预热探 `/api/hello`（对齐 Claude Code，消除 `cowork transport rejected 404`）+ 预热后连接复用恢复** | 19.4.3 / 19.4.10；`providers/connection-prewarm.ts` | 下游 `core/connectionPrewarmCore.ts` 存在，探活路径是否 `/api/hello` 待复核 | P3 |
| **G2-21** | **工具调用参数缺失/未知时错误列出期望参数并标注必需项** | 19.4.9；`utils/tool-choice.ts`/参数校验 | 下游 `core/strictToolValidation.ts` 校验存在，错误文案是否列必需参数待复核 | P3 |
| **G2-22** | **工具参数字符串为完整 JSON + 尾随 `}`/`]`（如 `{"a":1}}`）容错** | 19.4.7；工具参数解析 | 下游 `core/toolArgumentsCore.ts` 容错能力待复核 | P3 |
| **G2-23** | **`ThinkingCapability` 双向 `{enable,disable}` + `ThinkingDisableCapability`（学习到的关思考开关+证据）；旧单形回填为 `enable`** | 19.4.2；`catalog/src/thinking-capability.ts`、`types.ts` | 下游 `thinkingLadderCore` 有 effort 阶梯与 `suppressWhenOff`，无「学习型 disable 开关+probe 证据」持久化结构 | P2（部分） |
| **G2-24** | **OpenRouter side 请求带父会话 `session_id` 命中粘性缓存** | Unreleased；`#22582` | 见 T05 P2（已登记），此处不重复 | — |
| **G2-25** | **`prompt-cache-refresh(prewarm|replay)` 轴** | 19.5.0 | 见 T06 P2-1（已登记） | — |
| **G2-26** | **catalog `accountAccess` 付费/计划门槛** | 19.4.x | 见 T06 P2-2（已登记） | — |
| **G2-27** | **snapcompact per-model 轴（frame-size/variant/text-archive/image-reads）** | 19.4.5 / 19.5.x | 见 T06 P2-3（已登记） | — |

> **计数**：P1=1（G2-02）；P2=11（G2-01/03/04/05/06/07/08/09/10/11/23，其中 G2-11 待复核）；P3=7（G2-13/15/17/18/20/21/22，G2-15/18/20/21/22 待复核）；N-A=4（G2-12/14/16/19）；已登记不重复=4（G2-24~27）。**新增合计 23 项**（P1×1、P2×11、P3×7、N-A×4），另 4 项去重指回 70 号，详表见 §2。

---

## 3 重点项详述（Top）

### G2-02 [P1] serving-engine 规则扩展 + 端点指纹探测（最值得搬）
- **上游**：`catalog/src/compat/rules/providers/` 新增 `sglang/tensorrt-llm/dynamo/lmdeploy/mlx-lm/mistral.rs/tabbyapi/koboldcpp/localai/xinference` 共 9 族 KDL；`compat/endpoint-detection.ts` 仅用 GET（`/models`+少量引擎路由）指纹识别后端引擎/gateway，per-provider+baseUrl 缓存（检出 7d / 未检出 1d）；`config/provider-endpoint-type.ts` 提供 `resolveProviderEndpointType`/`endpointTypeOfName`/`closestEndpointType`（`closest-value.ts` 做大小写/标点归一 + 唯一缩写 + 2 编辑距离的保守模糊匹配）。
- **下游**：`compat/requestCompatPolicyCore.ts:193` 只认 `vllm/sglang/ollama/lmstudio/llamacpp` 五个 `CHAT_TEMPLATE_VENDORS`，且靠 vendor 名判定，无指纹探测。
- **影响**：接入 TensorRT-LLM/Dynamo/LMDeploy/MLX LM/TabbyAPI/KoboldCpp/LocalAI/Xinference 的用户，thinking on/off 与 effort 通道发错 → 关思考不生效/effort 被忽略；自建 OpenAI 兼容端点无法自动识别引擎。
- **建议**：① 扩展引擎 compat 表（各引擎 thinking/effort 通道）；② 落地 GET-only 指纹探测 + 缓存；③ 引入 `endpointTypes()`/别名与 `closestValue` 供自定义 provider 配 `type`。均为机制，无 provider 数据行依赖，可灰度。

### G2-09 [P2] web reader 代码/公式/表格保真 + 整页渲染
- **上游**：`write/math.rs`（TeX delimited 优先于视觉渲染器、MathJax/KaTeX/MathML 去重）、`write/markdown.rs` 重写（保留高亮源码、语义表格跨列、空白/缩进）；`reader.rs` 默认整页、链接文档经 reader 选择探测。WebMainBench `read` 34.59%→41.56%、`tab.extract` 35.01%→42.01%（后续到 92% 级）。
- **下游**：`openclaw/webFetch/{readabilityCore,readerChainCore,readerPipeline}` 无公式恢复、无整页契约、表格跨列待核。
- **建议**：优先公式（MathML/KaTeX 恢复）+ 表格结构（跨行跨列），其次整页模式开关；与 T02 的 accept-encoding 项不冲突。

### G2-01 [P2] thinking-off 多编码并发探测 + forceReasoningOff
- 下游已有 `runOmpThinkingProbe` 与分组格式（含 `none`），但缺 `dialectUnverified` 门控（何时才探测）、`forceReasoningOff`（绝不探测只用缓存）与「5 编码并发、首个接受即缓存」语义；补齐可避免对不支持关思考的端点反复误发/误判。

### G2-06 [P2] onProviderRetry + stallSignal
- 下游无重试前回调与 stall 信号（0 命中），缺失的是**可观测性**与「卡住流可被中止并重试」的恢复通道；与 T01 的「自动重试 saga 取消收口」（P0-02）互补：P0-02 管取消收口，本项管重试前上报/stall 重试。

### G2-07 [P2] MiniMax tokenizer
- 下游已服务 `minimax-*`（1M ctx 启发）却无 tokenizer 族，token 估算回退 OpenAI，会偏；补 MiniMax（及 MiMo/gemini4）族可提升成本/压缩预算精度。

### G2-03 [P2] prompt-cache 保留配置面
- 下游只有运行时 `CacheRetentionMode(none|short|long)` 一次性场景；OMP 增加配置级 `providers.cacheRetention`（含 `auto`）与 `task.agentCacheRetentionOverrides`（per-agent 稀疏覆盖 + `null` 清除），让不同 agent/任务可分别控制缓存保留与成本。

### G2-04 [P2] 模型 `:<speed>` 选择器
- 下游仅有 `modelSupportsUltrafast` 布尔；OMP 增加 `:fast/:ultrafast/:slow/:std` 后缀与 `parseModelSpeed`/`supportedModelSpeeds`/`MODEL_SPEED_TIERS`，并将「只实现 priority 回退」的 ultrafast 选择降级为 Fast（`realizesServiceTierSetting`）。属 UX + 正确性（避免对不支持 ultrafast 的模型误发）。

### G2-05 [P2] thinkingProgressUpdates
- Claude 工具调用间的进度更新改为展示进度而非 thinking 摘要；下游 0 命中，属流式展示语义缺口（与 T09 thinking timeline 相关但落点在 packages/ai 流选项）。

### G2-08 [P2] Claude Code 2.1.336 订阅对齐
- 版本/beta 顺序/归因头/billing 头 prompt+turn/`diagnostics`/`metadata.user_id` 键序的精确对齐，配合「自定义 baseUrl 不发顶层 diagnostics」的修；影响 Claude 订阅 OAuth 的稳定与不触发 400。

### G2-10 [P2] 动态 UA 阶梯 + Sec-Fetch 导航头
- 固定 UA 列表会被边缘拒绝；`agent_ladder(now_ms)` 动态推导 + 补齐 `Sec-Fetch-*`/`Upgrade-Insecure-Requests`；下游 webFetch 无这些头（0 命中），影响抓取成功率。（首请求压缩与 T02 重叠，仅记差异部分。）

---

## 4 N/A 与排除

- **`crates/predict` / `crates/voice`**：本区间 **0 提交** → 整轨 N/A（voice 的 GigaAM dictation 模型属 catalog 数据，非 crate 能力；下游语音为转写路线，数据 N/A）。
- **Antigravity CLI 作为 pi-ai provider（G2-19）**：下游采用 Cloud Code Assist 信封直连（`antigravityEnvelopeCore`/`antigravityResponseCore`），不 spawn CLI 作 provider；CLI 仅作独立 code-cli 启动器。会话存储/idle 回收/10KB 工具输出绕过属该架构专有 → N/A。
- **Kiro / Copilot / Cursor / Devin / cowork / factory-droid / gitlab-duo 专有修复（G2-12/14/16 等）**：下游无这些原生命名 provider（grep 命中极少且非 provider 路径）→ N/A。
- **模型行数据类**：GPT-6.3 Astra / Muse Ember 1.1 / CoralBricks / google-ai-ultra / OpenRouter 下线 / Copilot -1m / healthcare 临床索引 / Qwen4 本地 thinking 档 / dated-snapshot 智能分继承 / Grok·MiMo effort 每 host 处理 —— 下游自持目录、不携 OMP roster → 数据层 N/A（机制已在 T06 / 本轨 G2-02/04/07 覆盖）。
- **`packages/omptype` 内部清理**（删 `compileToSource`、`RegExp.escape`、bench 精简）：下游未使用 → N/A（同 T06 P3-5）。
- **`secrets/**` 深水区**（named secrets/`@s:`/粘贴检测重写/provider-stream 脱敏）：已由 T04 P1-3 / P2-1 完整登记 → 不重复。
- **auth-broker / auth-gateway**：下游无宿主 → N/A（同 T04 P2-3/P2-4）。

---

## 5 与 70 号去重说明

| 本轨可能撞车项 | 70 号归属 | 处置 |
|---|---|---|
| Qwen/Ollama 工具调用自愈（`<function=…>`） | T05 P1 | 不重复；本轨仅记 thinking-off 探测（G2-01）为**不同**机制 |
| provider 错误分类补强（EPROTO/520-524/MALFORMED/read body failed overflow） | T05 P1 | 不重复 |
| Anthropic cache keepalive / dumpRefusals / response.completed item id / relocateDemotedReasoning | T05 P2/P3/N-A | 不重复 |
| Responses `reasoning.summary`+`effort:none` | T05 P2 | 不重复（本轨 G2-08 为订阅头对齐，非 summary） |
| native 音频/视频输入 + client `video_read` | T05 P2 | 不重复 |
| 借用/外部托管 OAuth（`setSource`）、Google AI Ultra、plan-cap lane、命名密钥、用量可见性 | T04 P0-1/P1-1~4 | 不重复 |
| CoralBricks / google-ai-ultra / Muse Ember / OpenRouter 下线 / snapcompact 1089 / persistent thinking / provider plan cap | T06 P1-1~3、P3 | 不重复（数据 N/A；机制见 G2-02/04/07） |
| `endpoint-detection` / `remote-image-urls` | T06 P2-4 | **部分重叠**：T06 将其归 P2「缺失」；本轨 G2-02 将其并入「serving-engine 规则扩展 + 配置接入」作为 **P1** 主张（含 9 引擎并发落地与 `closestValue`），建议以本轨为准细化 |
| `prompt-cache-refresh` 轴 / `accountAccess` / snapcompact per-model 轴 | T06 P2-1/2/3 | 不重复（G2-25~27 仅指回） |
| web reader accept-encoding 压缩 | T02 | **部分重叠**：T02 只覆盖首请求压缩；本轨 G2-09/G2-10 覆盖公式/代码/表格/整页/UA/Sec-Fetch，建议合并到同一 webFetch 改造 |

---

## 6 建议摘要

- **优先（P1）**：**G2-02** —— 扩展本地 serving-engine thinking/effort 兼容（+9 引擎）+ GET-only 端点指纹探测 + `endpointTypes`/别名/`closestValue` 配置接入。纯机制、无数据行依赖，能立即修复 vLLM/SGLang 之外本地引擎「关思考不生效/effort 丢失」的真实缺陷。
- **次要（P2，按价值序）**：G2-01（thinking-off 多编码 + forceReasoningOff）、G2-06（onProviderRetry/stallSignal 可观测+stall 重试）、G2-07（MiniMax tokenizer）、G2-09（web reader 公式/表格/整页）、G2-03（prompt-cache 保留配置面）、G2-04（`:speed` 选择器 + ultrafast 降级）、G2-05（thinkingProgressUpdates）、G2-08（Claude Code 订阅对齐）、G2-10（动态 UA + Sec-Fetch）、G2-23（ThinkingCapability 双向 + 学习型 disable）。
- **记录/延后（P3）**：G2-17（`from=<instant>`/`fallback-port`）、G2-20（预热 `/api/hello`）、G2-21/G2-22（工具参数错误细节/尾随括号容错）、G2-13（Bedrock Ergo）、G2-15（Mistral length stop）、G2-18（image extraBody）——多数需先复核下游对应能力。
- **N/A**：predict/voice crate（0 提交）、Antigravity-CLI-as-provider、Kiro/Copilot/Cursor/Devin 专有、模型行数据、omptype、secrets（归 T04）、broker/gateway。
- **待复核项**（下游判定未 100% 确认）：G2-11（GLM 跨轮 reasoning）、G2-15（Mistral `model_length`）、G2-18（image extraBody）、G2-20（预热探活路径）、G2-21/G2-22（参数错误文案/尾随括号容错）——落地前需读对应下游文件确认「部分/缺失」。
- **待决（Sir）**：①G2-02 是否本轮落地 9 引擎 + 指纹探测（工作量集中在 compat/规则）；②web reader 公式/表格/整页是否合并 T02 一并改造；③G2-07 是否纳入 MiniMax tokenizer（下游已服务 MiniMax，建议纳入）。
