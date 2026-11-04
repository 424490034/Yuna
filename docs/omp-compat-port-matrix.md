# 模型字段兼容层移植矩阵

- 范围协议：`openai-completions` / `openai-responses` / `anthropic-messages` / `google-gemini`；其余协议（bedrock/devin/ollama/cursor 等）的专属轴统一标记 ➖ 不适用，不接线。
- 图例：✅ 已覆盖｜⚙️ 本轮落地｜🕳️ 缺口（后续批次）｜➖ 不适用
- 规则来源：兼容规则库编译产物与家族规则；字段编码语义锚点：输出 token 参数解析、system 角色选择、流式 usage / 工具 / 输出字段、工具 strict 模式、图片上限。

## 一、本批落地（⚙️，Phase 4 思考方言）

| 轴 | 协议 | 参考值域 | 状态 | 当前项目落点 |
|---|---|---|---|---|
| `thinking-format` | openai-completions | `openai` / `openrouter` / `zai` / `kimi` / `qwen` / `qwen-chat-template` / `chat-template` | ⚙️ 五方言接线：openrouter 写 `reasoning` 对象、kimi 写 `thinking` 对象、qwen 写顶层 `enable_thinking`、两套模板写 `chat_template_kwargs` | `compat/requestCompatPolicyCore.ts`（`resolveThinkingRequestPatch`）+ `core/nativeLanguageModel.ts`（doGenerate/doStream 统一应用） |
| `reasoning-disable-mode` | openai-completions | `omit` / `lowest-effort` / `none-effort` / `openrouter-enabled-false` / `cline-enabled-false` / `venice-disable-thinking` / `zai-thinking-disabled` / `qwen-enable-thinking-false` / `qwen-template-false` / `chat-template-thinking-false` | ⚙️ 全谱关闭编码；能力位显式模式优先于方言推导 | 同上（`resolveReasoningDisableFields`） |
| `google-thinking`（Gemini 3 档位） | google-gemini | `thinkingLevel` = `low` / `medium` / `high` | ⚙️ Gemini 3 系改注入 `thinkingLevel`；2.x 保持 `thinkingBudget` | `ide/chat/thinkingProviderOptionsCore.ts` |
| `tool-schema-flavor` | openai-completions | `moonshot-mfjs` / `grammar` | ⚙️ kimi/moonshot 走 MFJS 清洗（const→enum、oneOf→anyOf、去校验关键字、类型数组收窄）；本地推理后端把裸布尔子 schema 展开为标量联合 | `compat/requestCompatPolicyCore.ts`（方言解析）+ `core/nativeRequestBody.ts`（`normalizeMoonshotNode` / `sanitizeGrammarNode`） |

## 二、已覆盖（✅，保持现状）

| 轴 | 协议 | 当前项目落点 | 备注 |
|---|---|---|---|
| `max-tokens-field` | openai-completions | `core/nativeRequestBody.ts`（输出上限分支）+ `compat/requestCompatPolicyCore.ts` | 能力位显式覆盖，启发式兜底不变 |
| `supports-developer-role` | openai-completions / openai-responses | 同上（toOpenAiMessages system 分支） | 推理模型 system→developer；不支持家族保持 system |
| `supports-usage-in-streaming` | openai-completions | 同上（stream_options 门控） | 不支持时省略 `stream_options` |
| `clamp-output-to-model-max` / `always-send-max-tokens` | openai-completions | `compat/requestCompatPolicyCore.ts`（`resolveOutputTokenBudget`） | 按模型真实上限放开 64k；kimi/moonshot 恒带输出上限 |
| `supports-sampling-params` | 四协议 | `core/nativeRequestBody.ts`（`shouldOmitSamplingParams`） | 端点声明不支持时移除 temperature/top_p |
| `supports-strict-mode` / `tool-strict-mode` | openai-completions | `core/nativeRequestBody.ts`（`applyToolStrictMode`） | all_strict / none / mixed 三策略 |
| `supports-tool-choice` / `supports-forced-tool-choice` | 四协议 | 同上（`resolveToolChoiceDecision`） | 不支持整体移除；强制形态降级 auto |
| `supports-multiple-system-messages` | openai-completions | 同上（`mergeSystemMessages`） | 只接受单条 system 时按空行合并 |
| `supports-reasoning-params` / `omit-reasoning-effort` | openai-completions | `core/nativeLanguageModel.ts`（`shouldOmitReasoningEffort`） | 端点不收 reasoning 参数时整体省略 |
| `requires-reasoning-content-for-tool-calls` / `-all-assistant-turns` | openai-completions | `core/types.ts`、`core/nativeRequestBody.ts` | DeepSeek 强校验回传 |
| `replay-reasoning-content` / `reasoning-content-field` / `synthetic-reasoning-content-fallback` | openai-completions | `core/types.ts` | zai/kimi/openrouter 软性回放与出口方言 |
| `requires-thinking-as-text` | openai-completions | `core/types.ts` | mistral 文本定界回传 |
| `strip-image-input` | 四协议 | `core/visionGuardCore.ts` + `core/protocolCapabilityMatrix.ts` | 文本模型剥离图片并追加省略占位 |
| `max-image-dimension` / `max-image-payload-bytes` | anthropic-messages / google-gemini | `compat/providerRequestLimitAxesCore.ts` + 发送链准入判定 | 边长超限等比缩放；字节超限拒绝并给出话术 |
| `stream-first-event-timeout-ms` / `stream-idle-timeout-ms` | 四协议 | `core/chatStreamAdapter.ts`、`core/llmTransportCore.ts` | 全局默认 + 设置域/env 覆盖 |
| anthropic thinking budget/adaptive | anthropic-messages | `ide/chat/thinkingProviderOptionsCore.ts` | budget 比例 + 温度/输出上限联动 |
| `requires-thinking-presence` | openai-completions | `core/modelCapabilities.ts` | 思考在场校验 |
| opencode 会话头 / responses 压缩声明 | openai-responses | `core/modelFactory.ts` | 网关会话头与压缩能力门控 |

## 三、缺口（🕳️，后续批次建议优先级）

| 轴 | 协议 | 参考语义 | 备注 |
|---|---|---|---|
| `empty-length-finish-is-context-error` / `reasoning-deltas-may-be-cumulative` / `stream-markup-healing-pattern` | openai-completions | 流出口修复语义 | 未实现 |
| `responses-verbosity` / `responses-service-tier` / `store-responses` / `stateful-responses` | openai-responses | Responses 专属请求项 | 未实现 |
| `include-encrypted-reasoning`（请求侧 include 枚举） | openai-responses | 请求侧 include 枚举 | 部分由能力位门控 |
| `disabled-thinking` / `disable-adaptive-thinking` | anthropic-messages | Anthropic 关闭思考的编码 | Claude 4.6/4.7 暂不注入 thinking，见 thinkingProviderOptionsCore |
| `stream-*-timeout-ms` per-provider 覆盖 | 四协议 | 家族级看门狗覆盖（glm 600s、kimi 300s、anthropic 900s） | 全局/设置域已通，缺家族规则入口 |

## 四、不适用（➖，仅矩阵标注不接线）

- bedrock 系：`prompt-cache-mode/-minimum-tokens/-maximum-checkpoints`、`bedrock-messages-api`、`supports-thinking-binding-controls`。
- devin/cursor 系：`model-router`、`supports-parallel-tool-calls`、`trust-explicit-thinking-only`、cursor 专属参数与努力档词表。
- ollama 系：`omit-max-output-tokens`（ollama 云路由）；venice 专属关闭模式按缺口处理。
- catalog 元数据轴（`delegation-bias`、`image-tokenization`、`limits-patch`、`cost-patch`、`web-search`、`thinking-efforts` 梯度目录等）：属于目录生成面，本运行时无对应消费链，全部 ➖。
- thinking 控制面其余轴（`thinking-default-level`/`thinking-effort-budgets`/`thinking-prefix-binding` 等）：由 thinkingProviderOptionsCore 的档位/预算体系承担，不按轴移植。

## 五、验证口径

- 未命中兼容矩阵（未知 vendor/模型）：不声明任何轴，`buildChatCompletionsBody` 输出与历史逐位一致（system 角色、输出上限字段名、stream_options、thinking 载荷均不变）。
- 命中矩阵：`resolveModelCapabilities` 注入能力位，请求组装层按能力位分派；`resolveThinkingRequestPatch` 未声明方言或方言为 `openai`/`zai` 时返回 undefined，避免覆盖专属包装链。
- TDD 用例：`compat/__tests__/requestCompatPolicyCore.test.ts`、`requestCompatOutputAxes.test.ts`、`requestCompatToolAxes.test.ts`、`requestCompatThinkingAxes.test.ts`、`requestCompatToolSchemaFlavor.test.ts`、`providerRequestLimitAxes.test.ts`、`ide/__tests__/thinkingProviderOptionsCore.test.ts`。
