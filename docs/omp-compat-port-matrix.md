# 模型字段兼容层移植矩阵（Phase 1）

- 范围协议：`openai-completions` / `openai-responses` / `anthropic-messages` / `google-gemini`；其余协议（bedrock/devin/ollama/cursor 等）的专属轴统一标记 ➖ 不适用，不接线。
- 图例：✅ 已覆盖｜⚙️ 本轮落地｜🕳️ 缺口（后续批次）｜➖ 不适用
- 规则来源：兼容规则库编译产物 `rules.json`（cascade 1142 条）与 19 份家族规则；字段编码语义锚点：`openai-shared.ts:662-727`（输出 token 参数解析）、`openai-shared.ts:1113`（system 角色选择）、`openai-completions.ts:2096-2260`（流式 usage / 工具 / 输出字段）、`openai-completions.ts:2937-3010`（工具 strict 模式）、`anthropic-images.ts:23-24`（图片上限 8000px / 10MB）。

## 一、本轮落地（⚙️）

| 轴 | 协议 | 参考值域 | 状态 | 当前项目落点 |
|---|---|---|---|---|
| `max-tokens-field` | openai-completions | `max_tokens` / `max_completion_tokens` | ⚙️ 能力位显式覆盖接线（启发式兜底不变） | `src/main/utils/aiRuntime/core/nativeRequestBody.ts`（buildChatCompletionsBody 输出上限分支）+ `compat/requestCompatPolicyCore.ts` |
| `supports-developer-role` | openai-completions / openai-responses | boolean（缺省 true，仅推理模型生效） | ⚙️ 推理模型 system→developer；deepseek/glm/kimi/minimax/qwen/cerebras 声明 false 保持 system | 同上（toOpenAiMessages system 分支） |
| `supports-usage-in-streaming` | openai-completions | boolean（缺省 true） | ⚙️ cerebras 声明 false 时省略 `stream_options` | 同上（stream_options 门控） |

## 二、已覆盖（✅，保持现状）

| 轴 | 协议 | 当前项目落点 | 备注 |
|---|---|---|---|
| `requires-reasoning-content-for-tool-calls` | openai-completions | `core/types.ts:26`、`core/nativeRequestBody.ts`（needsReasoningContent） | DeepSeek 强校验回传 |
| `requires-reasoning-content-for-all-assistant-turns` | openai-completions | `core/types.ts:29` | DeepSeek V4 全轮回传 |
| `replay-reasoning-content` | openai-completions | `core/types.ts:40-44`（replayReasoningContentWhenAvailable） | zai/kimi/openrouter 软性回放 |
| `reasoning-content-field` | openai-completions | `core/types.ts:55-58`（reasoningContentField 出口方言） | 历史思考字段名可配 |
| `synthetic-reasoning-content-fallback` | openai-completions | `core/types.ts:31-35` | 空串占位补齐 |
| `requires-thinking-as-text` | openai-completions | `core/types.ts:60-64` | mistral 文本定界回传 |
| `strip-image-input` | 四协议 | `core/visionGuardCore.ts:82,99`（stripImageInput）+ `core/protocolCapabilityMatrix.ts` vision 位 | deepseek/qwen 文本模型剥离 |
| `stream-first-event-timeout-ms` / `stream-idle-timeout-ms` | 四协议 | `core/chatStreamAdapter.ts:24,194-215`、`core/llmTransportCore.ts:247-320` | 全局默认 + 设置域/env 覆盖；per-provider 覆盖入口为缺口 |
| `thinking-format`（zai 子集） | openai-completions | `compat/providerStreamCompat.ts`（wrapZaiRequestBody thinking payload） | qwen/kimi/openrouter 方言为缺口 |
| `reasoning-disable-mode`（zai-thinking-disabled 子集） | openai-completions | `compat/providerStreamCompat.ts`（thinking {type:'disabled'}） | none-effort/omit 等其余模式为缺口 |
| `supports-reasoning-effort`（GLM-5.2/5.3 子集） | openai-completions | `compat/providerStreamCompat.ts`（supportsZaiReasoningEffort） | 全谱能力位为缺口 |
| anthropic thinking budget/adaptive | anthropic-messages | `ide/chat/thinkingProviderOptionsCore.ts`（buildIdeThinkingProviderOptions / resolveAnthropicThinkingConstraints） | budget 比例 + 温度联动 |
| google thinking level | google-gemini | `ide/chat/thinkingProviderOptionsCore.ts`（google-gemini 分支） | level 档位注入 |
| `requires-thinking-presence`（thinkingPresence 位） | openai-completions | `core/modelCapabilities.ts`（requiresThinkingPresence 规则） | 思考在场校验 |
| opencode 会话头 / responses 压缩声明 | openai-responses | `core/modelFactory.ts`（isOpencodeGatewayVendor / wrapFetchForRequestCompression） | requestsReasoningEncryptedContent 门控 |

## 三、缺口（🕳️，后续批次建议优先级）

| 轴 | 协议 | 参考语义 | 备注 |
|---|---|---|---|
| `clamp-output-to-model-max` | openai-completions | glm/kimi-k3/zai 等按模型真实上限放开 64k 全局钳制 | 现 `core/requestCompatCore.ts:20` 全局 64k，无 per-model 放开 |
| `always-send-max-tokens` | openai-completions | kimi 系端点必须携带输出上限 | 未实现 |
| `supports-strict-mode` / `tool-strict-mode` / `tool-schema-flavor` | openai-completions | strict 注入与 all_strict/none/mixed 策略 | 现 `nativeRequestBody.ts` sanitizeJsonSchema 恒剥 strict（等效 none），无 strict 注入链 |
| `supports-tool-choice` / `supports-forced-tool-choice` | 四协议 | 不支持时降级 auto/移除 | 现仅 `nativeLanguageModel.ts:387` 对 deepseek/grok 硬删 tool_choice；anthropic opus/sonnet 强制选择不支持未处理 |
| `supports-multiple-system-messages` | openai-completions | 不支持时合并 system | 现 toOpenAiMessages 逐条透传 system，未合并 |
| `thinking-format` 其余方言（qwen/kimi/openrouter/chat-template） | openai-completions | thinking 载荷形态分派 | 挂 compat hooks 骨架后逐方言接线 |
| `reasoning-disable-mode` 其余模式（none-effort/omit/openrouter-enabled-false 等） | openai-completions | 关闭思考的线上编码 | 同上 |
| `supports-reasoning-params` / `omit-reasoning-effort` | openai-completions | 端点不收 reasoning_effort 时整体省略 | 现仅 supportsReasoning 能力位粗粒度门控 |
| `max-image-dimension` / `max-image-payload-bytes` | anthropic-messages / google-gemini | 8000px / 10MB 出站钳制重编码 | 当前无图片出站钳制，仅文本剥离守卫 |
| `stream-*-timeout-ms` per-provider 覆盖 | 四协议 | 家族级看门狗覆盖（glm 600s、kimi 300s、anthropic 900s） | 全局/设置域已通，缺 compat 规则入口 |
| `supports-sampling-params` | 四协议 | 不支持时移除 temperature/top_p | 现按推理模型名正则门控，无端点级声明 |
| `empty-length-finish-is-context-error` / `reasoning-deltas-may-be-cumulative` / `stream-markup-healing-pattern` | openai-completions | 流出口修复语义 | 未实现 |
| `include-encrypted-reasoning`（requestsReasoningEncryptedContent 之外） | openai-responses | 请求侧 include 枚举 | 部分由能力位门控 |
| `responses-verbosity` / `responses-service-tier` / `store-responses` / `stateful-responses` | openai-responses | Responses 专属请求项 | 未实现 |
| `google-thinking`（level/level-medium 之外的 thinkingConfig 形态） | google-gemini | SDK 已注入 level | 特殊形态缺口 |
| `disabled-thinking` / `disable-adaptive-thinking` | anthropic-messages | Anthropic 关闭思考的编码 | Claude 4.6/4.7 暂不注入 thinking 的现状见 thinkingProviderOptionsCore |

## 四、不适用（➖，仅矩阵标注不接线）

- bedrock 系：`prompt-cache-mode/-minimum-tokens/-maximum-checkpoints`、`bedrock-messages-api`、`supports-thinking-binding-controls`。
- devin/cursor 系：`model-router`、`supports-parallel-tool-calls`、`trust-explicit-thinking-only`、cursor 专属参数与努力档词表。
- ollama 系：`omit-max-output-tokens`（ollama 云路由）、venice 专属 disable 模式按缺口处理。
- catalog 元数据轴（`delegation-bias`、`image-tokenization`、`limits-patch`、`cost-patch`、`web-search`、`thinking-efforts` 梯度目录等）：属于目录生成面，本运行时无对应消费链，全部 ➖。
- thinking 控制面其余轴（`thinking-default-level`/`thinking-effort-budgets`/`thinking-prefix-binding` 等）：由 thinkingProviderOptionsCore 的档位/预算体系承担，不按轴移植。

## 五、Phase 1 验证口径

- 未命中兼容矩阵（未知 vendor/模型）：三轴全部不声明，`buildChatCompletionsBody` 输出与历史逐位一致（system 角色、max_tokens 字段名、stream_options 均不变）。
- 命中矩阵：`resolveModelCapabilities` 注入能力位，请求组装层按能力位分派；TDD 用例见 `src/main/utils/aiRuntime/compat/__tests__/requestCompatPolicyCore.test.ts`。
