# 第十二期 OMP 同步（round 12）轨道 05：packages/ai 传输层 / provider 实现

> 只读分析。上游 `D:\code\oh-my-pi`，区间 `2c974c4c29..HEAD`（HEAD `ec6b512c2264c21be4fa91f95eac7f8f9b2253c5`，`packages/ai` 版本 **19.5.1**，含 `[Unreleased]`）。基线 `2c974c4c29` 即上一轮（round 11）HEAD，版本 19.4.1-636。
> 下游 `D:\code\me\yuan-platform`（分支 `vite`）。证据落点：`src/main/utils/aiRuntime/core`、`src/main/utils/aiRuntime/gateway`、`src/main/utils/aiAudio`、`src/main/utils/aiRuntime/mcp/builtins`。
> 本文档不运行 pnpm/build/test。`auth*`、`usage*` 归 T04，不在本轨重复分析。

## 1. 变更概览

**采集方式**：`git log/diff 2c974c4c29..HEAD -- packages/ai`（271 提交，`--stat` 277 文件、+16181/−2748），逐主题核对 `packages/ai/CHANGELOG.md` 的 `[Unreleased]`、`[19.5.1]`、`[19.5.0]`、`[19.4.10]`…`[19.4.2]` 全段，再按主题定向 `git show`。

**本轨范围主题归并**（仅取 feature 语义，跳过 refactor/死代码清理）：

| 主题 | 关键提交 | CHANGELOG 段 |
|---|---|---|
| Responses 网关 `reasoning.summary` 等级 + `effort:none` | `2abf672410` | Unreleased / Fixed |
| `response.completed` 与 `output_item.done` item id 一致性 | `7ca4065e21` | Unreleased / Fixed |
| 流式文本在 source block 结束即释放（secrets 场景） | `2c539891f8` | Unreleased / Fixed (#22608) |
| OpenRouter side 请求带父会话 `session_id` 命中缓存 | `0845bba5e9` | Unreleased / Fixed (#22582) |
| native 音频输入 + client `video_read` | `70a428cdf5` | Unreleased / Added |
| `StreamOptions.relocateDemotedReasoning` 移除 | `0567ec30dd`（加）→`0425748b00`（删，含 `dialect/demotion.ts` 301 行） | 19.5.0 Breaking |
| Anthropic 拒答 dump（`dumpRefusals`）| `c64876cb25` | 19.5.0 Added |
| Anthropic 缓存保活 `claudeCacheKeepaliveHeldUntil` | `6bfa6424d0` | 19.5.0 Added |
| Anthropic 自动恢复移除（`pause_turn` 不再续写） | `0685716f82` | 19.5.0 Removed |
| provider 错误分类（EPROTO/520-524/HTML body/read-body-failed overflow/空消息） | `8eeb445d0f`、`eeab1c4017`、`002ea62d73`、`a6d45dc68a`、`1cb6e26806`、`210b5c67e7`、`41a78dae11` | 19.4.2~19.4.10 |
| Qwen/Ollama 工具调用解析（function-block 自愈 + 字符串参数保真 + 幻影调用） | `bf5aee1289`、`a728c545cf`、`79b564fc69` | 19.5.1 Fixed (#22285/#22359) |
| MCP `properties` 参数名 schema 兼容 | `7a4fdc4204` | 19.5.0 Fixed (#22536) |
| （旁支）Codex persistent thinking / ultrafast→fast 降级 | `b4245732f1`、`6ef085418f` | Unreleased Added/Changed |

**下游消费事实**：`build/ide(-tool-poc)/node_modules/@oh-my-pi/pi-ai` 版本为 **19.4.0**（上一轮为 19.2.1，本轮已升到 19.4.0，仍**未**吃到 19.4.2~19.5.1 行为）。全仓对 `@oh-my-pi/pi-ai` 的**唯一值导入**仍是 `src/main/utils/ai/tools/ide/worker/ideToolWorkerFrames.ts:4` → `toolWireSchema`；该导出在上游 HEAD 经 `utils/schema` 仍存在（`dialect/catalog.ts` 等引用），**无编译期断裂**。其余为下游自研等价实现（`aiRuntime/core` 的 native 传输 / 错误分类 / dialect / gateway adapter）。

## 2. P0（数据丢失 / 安全 / 静默错误吞没）

无。本区间未发现会造成数据丢失或安全回归的 P0 项。

## 3. P1

| 级别 | 上游改动（可追溯） | 下游现状 | 判定 | 说明 |
|---|---|---|---|---|
| **P1** | Qwen/Ollama chat-template 工具调用自愈：解析 `<function=name><parameter=key>value</parameter></function>` 单数 `<tool_call>` 段、跳过自闭合元素防止 HTML 值（`<br/>`、`<img/>`）误造幻影调用、回落 hermes-JSON、`123`/JSON 内容等字符串参数逐字保真（`bf5aee1289`/`a728c545cf`/`79b564fc69`，#22285/#22359） | 下游 `aiRuntime/core/dialect` 有 `qwen`/`hermes` profile，但 `shape:'json-tag'` 只 `JSON.parse` 标签体（`decoder.ts:106-137`）；**无** `<function=` / `<parameter=` 块解析（全仓 grep `parseFunctionBlock`/`<function=` 无命中）；无字符串参数逐字保真通道 | **缺失** | Qwen3-Coder 经 Ollama 泄漏模板标记时，下游只会把标记当普通聊天文本或整体判无效，工具调用丢失/失败。这是会命中的实际功能缺陷 |
| **P1** | provider 错误分类补强：EPROTO/TLS 握手判 transient（`8eeb445d0f`）、520-524 Cloudflare/MALFORMED_RESPONSE/ECONNRESET 判 transient + HTML 错误页摘要（`eeab1c4017`）、网关 400 `read body failed` 判 ContextOverflow（`002ea62d73`/`a6d45dc68a`）、空消息命名 provider/status/code（`1cb6e26806`/`210b5c67e7`/`41a78dae11`） | `llmErrorClassifyCore.ts:444-452` 的 transport 正则含 `ECONNRESET/ETIMEDOUT/ECONNREFUSED/socket/timeout` 与 5xx/408/409；**缺** `EPROTO`、`tls handshake`、`520~524`、`read body failed → overflow`、HTML 页面摘要、`MALFORMED_RESPONSE` finish 归类 | **部分/缺失** | EPROTO/TLS 与 520-524 会被当终态直接失败而非重试；`read body failed` 过大会话会陷入“重试同一超大请求→永远 400”，无法触发压缩/overflow 恢复；HTML 错误页会原样暴露大段标签 |

## 4. P2 / P3 / N-A

| 级别 | 上游改动（可追溯） | 下游落点 | 判定 | 说明 |
|---|---|---|---|---|
| **P2** | Responses 网关尊重 `reasoning.summary` auto/concise/detailed 与 `reasoning.effort:none/off`；仅设/隐藏 summary 时不强推 `medium` effort（`2abf672410`） | `nativeResponsesRequestBody.ts:717-724` 仅透传 `providerOptions.openai.reasoningEffort`；`gateway/adapters` 入站仅处理 `reasoning_effort`（`OpenAiResponsesMessageConverter.ts:280`） | **部分** | 下游全仓无 `reasoningSummary`/`forceReasoningOff`（grep 无命中）；summary 等级被丢弃、`effort:none` 无法映射为关思考。属网关/请求整形语义缺口 |
| **P2** | native 音频输入（Responses `input_audio` inline / `file_id`）与 client `video_read`（`input_video_reference`、`video_read`/`video_metadata_call` 工具、媒体上提、降级）（`70a428cdf5`） | `aiAudio/gptAudio.ts` 仅 Chat-Completions 式 `input_audio`（转写/语音）；视频有 `mcp/builtins/videoVision`（客户端抽帧+OCR 的 `video_read` 工具） | **部分** | 下游有“音频转写 + 客户端视频分析”近似能力，但**无** Responses 原生 `input_audio` 内联模态、`input_video_reference`、原生 `video_read` 传输与车型级降级 |
| **P2** | Anthropic 缓存保活 `claudeCacheKeepaliveHeldUntil(sessionId,requestId)`，实时 `cache_touch` 续期 1h prompt cache（`6bfa6424d0`） | 全仓无 `cacheKeepalive`/`KeepaliveHeldUntil`（grep 无命中）；`streamKeepaliveCore` 是 SSE 心跳，非同义 | **缺失** | 长会话 Claude 1h prompt cache 无法保活，成本/命中回退到 5min 生命期。属成本/性能缺口 |
| **P2** | 流式文本在 source block（`text_end`）结束即释放，修复配 secret 时块被 provider 停顿截断（`2c539891f8`，#22608） | `core/leakedThinkingCore.ts`（leaked-thinking 投影）无 `text_end`/`flush`/release 逻辑（grep 无命中）；`core/secrets/streamingPrefixRedactCore.ts` 有 `flush()` 但只服务 `ideChatService` 主链路 | **部分** | leaked-thinking 投影路径未在源块关闭时释放最终文本，配 secret + provider 停顿场景可能截断 |
| **P2** | OpenRouter side 请求用父会话 `session_id` 命中 sticky 路由缓存（`getOpenRouterResponsesSessionId` 优先 `parentSessionId`）（`0845bba5e9`，#22582） | `gatewayRoutingCore.ts:69` + `nativeResponsesRequestBody.ts:749` 对 OpenRouter host 写 `body.session_id`，但取自 `providerOptions.openrouter.sessionId`（本会话 id），无 `parentSessionId` 回退（grep 无命中） | **部分** | 机制存在但侧请求（composer 预测/闲时归纳）仍用自身 id，会路由到非缓存热节点，缓存亲和缺失 |
| **P3** | `StreamOptions.dumpRefusals`：把被拒 Anthropic 请求连同已流式回复 dump 到 `~/.omp/logs/http-400-requests/`（`c64876cb25`） | 全仓无 `dumpRefusals`/拒答 dump（grep 无命中） | **缺失** | 诊断可选能力缺失；不影响主流程 |
| **P3** | `response.completed.output[]` 复用已流出的 `output_item.done` item id（`7ca4065e21`） | `gateway/adapters/stream/AiSdkToOpenAiResponsesSse.ts`：`outputItemId=msg_…`、`rs_…`、`fc_${toolCallId}` 全流程稳定，`finalize()` 与 `output_item.done` 用同一 id | **已有（等价）** | 下游网关 adapter 已按稳定 id 输出，无需补 |
| **P3** | `ultrafast` 家族在不支持 Ultrafast 但支持 Fast 的模型降级到 `priority`（`6ef085418f`） | `core/serviceTierCore.ts`（service tier 基础已有） | **部分/已有基础** | 下游有 service tier 处理，但“ultrafast→priority 家族降级”属 coding-agent 选择层，需核对 settings 侧 |
| **P3** | Codex `persistent` thinking（GPT-6.3 Astra）（`b4245732f1`）；`provider-session-state`/`thinking-probe` 缓存 partial probe（`e2730cc6d9`/`60ecb2bfba`/`fb84d6c689`） | `aiHelper/ai/provider/omp/thinkingProbe.ts` 有 probe 逻辑但无 partial 缓存窗口；persistent 属 coding-agent 层 | **N/A / 部分** | `persistent` 主要为 coding-agent 选择器；probe 缓存在下游未接线（低优先） |
| **N-A** | 移除 `StreamOptions.relocateDemotedReasoning`（先加 `0567ec30dd` 后删 `0425748b00`，19.5.0 Breaking） | 下游从未有 `relocateDemotedReasoning`/`omitDemotedReasoning`（grep 无命中）；`transformMessagesCore.ts` 无 foreign reasoning 重定位 | **N/A** | 净结果与 19.5.0 默认（丢弃他模型降级 reasoning）一致；下游本就无该选项，升级无断裂 |
| **N-A** | MCP 参数名 `properties` 的 wire schema 归一化修复（`normalizeEmptySchemas` 只走 schema 位置、不重写属性名 map，`7a4fdc4204`，#22536） | 下游全仓**无** `normalizeEmptySchemas`/`isEmptyObject`（grep 无命中） | **N/A** | 该 bug 源于上游自有归一化函数，下游无此逻辑，天然不受影响；MCP schema 直通即可 |

## 5. 破坏性 / 协议 / 依赖

- **Breaking（19.5.0）**：移除 `StreamOptions.relocateDemotedReasoning` 及 `dialect/demotion.ts`（连同他模型 reasoning 重定位整条链）。对下游：**无影响**——下游运行时锁 19.4.0 且从无该字段。
- **Breaking（19.5.0 Removed）**：Anthropic 订阅回复在 `pause_turn`/输出·时间限时不再自动续写，直接返回部分回复（`0685716f82`，删 `anthropic-resumption.ts` 249 行）。属上游 auth 订阅行为，下游自研链路不涉及。
- **Breaking（19.4.2）**：`CursorExecHandlers` MCP 并发分类器改为 `mcpEffect(call)`；`withThinkingLoopGuard` 签名变更（取 `context`），删 `guardThinkingLoopStream`；`completeSimple` 去掉 `onAttempt` 参数（改用 `retryTransientCompletion` 的 `onAttempt`）。下游无这些 OMP 内部 API 的直接消费。
- **新增向后兼容类型（可安全吸收）**：`ReasoningSummary`（`types.ts`，替代裸 union + `BedrockReasoningSummary`）、`AudioContent`/`VideoReferenceContent`/`UserContentBlock`、`OutputItem` 增加 `video_metadata_call`/`video_read_call` 等；`tool-effects` 由 `index.ts` 新增 `export *`（此前 19.4.2 已导出 `ToolEffect`/`effectWaitsFor`）。
- **依赖**：下游 `@oh-my-pi/pi-ai` 运行时 19.4.0；本区间行为（19.4.2~19.5.1）尚未落地 worker。直接值导入 `toolWireSchema` 未变，**无编译期断裂**。升级到 19.5.1 的主要风险仍在 `pi-ai`/`pi-coding-agent`/`pi-natives`/Bun 版本矩阵（独立验收，非本轨范围）。

## 6. 测试与验收（上游新增用例，供下游对齐参考）

- `packages/ai/test/auth-gateway-openai-responses.test.ts`：`reasoning.summary` 等级/`effort:none` 转发、`response.completed` item id 复用（+28/+41 行）。
- `packages/ai/test/leaked-thinking-stream.test.ts`、`test/secrets-provider-stream.test.ts`：source block 结束释放文本（#22608）。
- `packages/ai/test/openai-responses-cache-affinity.test.ts`：OpenRouter 父会话 `session_id` 粘性（#22582）。
- `packages/ai/test/openai-audio-video-contract.test.ts`（545 行）：`input_audio`/`input_video_reference`/`video_read` 契约。
- `packages/ai/test/stream-markup-healing.test.ts`：Qwen `<function=`/phantom-call/hermes-JSON/字符串参数逐字（#22285/#22359）。
- `packages/ai/test/schema-wire.test.ts`：`properties` 参数名不被重写（#22536）。
- `packages/ai/test/provider-transient-retry-html.test.ts`、`test/error-id.test.ts`：EPROTO/520-524/HTML/MALFORMED_RESPONSE/read-body-failed overflow。

**下游验收建议**（项目强制 jest）：P1 两项应各补一条 jest 用例——(a) dialect 输入 `<tool_call><function=read>...<parameter=path>/x/123</parameter></function></tool_call>` 断言得到工具调用且 `path` 为字符串；(b) classify 输入 EPROTO / `520` / `400 read body failed` 断言分别为 transient / transient / ContextOverflow。

## 7. 风险与待决

1. **Qwen 自愈缺失的影响面**：需确认下游是否对“Ollama/Qwen3-Coder”实际开启 dialect 流式解析路径；若开启则 P1 必补，若由上游 19.4.0 旧析器兜底则可能降级为 P2。
2. **错误分类缺口的真实命中**：EPROTO/TLS 与 520-524 在 DoH/IPv6 环境下更易出现；`read body failed` overflow 需确认下游 compression/overflow 恢复链是否已有独立字节上限兜底，避免重复建设。
3. **网关语义（reasoning.summary / effort:none）**：需产品确认下游本地网关是否需要对外暴露 `reasoning.summary`；若下游不面向外部 Responses 客户端，则可降级为 P3。
4. **native 音频/视频**：下游走“转写 + 抽帧 OCR”近似方案是否足以覆盖需求，需与产品/车型目录对齐（Astra `supportsVideoRead`）。
5. **Anthropic 缓存保活**：仅成本/命中优化，是否纳入本轮取决于成本目标。

## 8. 建议摘要

- **必做（P1）**：① 下游 dialect 补 Qwen 单数 `<tool_call><function=…><parameter=…>` 自愈 + 幻影调用抑制 + 字符串参数逐字保真（对齐 `bf5aee1289`/`a728c545cf`/`79b564fc69`）；② `llmErrorClassifyCore` 补 `EPROTO`/`tls handshake`/`520-524`/`read body failed→overflow`/HTML 摘要/`MALFORMED_RESPONSE`（对齐 `8eeb445d0f`/`eeab1c4017`/`002ea62d73`）。
- **按需（P2）**：Responses `reasoning.summary`/`effort:none` 请求整形；native `input_audio`/`input_video_reference`/`video_read`；Anthropic `claudeCacheKeepaliveHeldUntil`；leaked-thinking `text_end` 释放；OpenRouter side 请求 `parentSessionId` 粘性。
- **低优先/无需（P3/N-A）**：`dumpRefusals`（诊断可选）；`relocateDemotedReasoning` 移除与 MCP `properties` 已被下游现状天然覆盖；`response.completed` item id 下游网关 adapter 已一致。
- **依赖侧**：worker 运行时仍 19.4.0，本区间行为未进入；若升级到 19.5.1，需独立验收版本矩阵，`toolWireSchema` 无断裂。
