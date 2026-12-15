import type { ModelMessage, ToolSet, TextPart, ImagePart, FilePart, PrepareStepFunction, StopCondition, TelemetrySettings, ToolChoice } from 'ai';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';
import type { AiRuntimeProviderCompatContext } from '../compat/providerCompatTypes';
import type { HooksRunner } from '../../aiHelper/aiRuntime/core/hooks';
import type { AccumulatedUsage } from './usageObserver';

// info 提示缓存保留策略：none 关闭写缓存；short/long 为保留档位；缺省跟随 provider 行为
export type CacheRetentionMode = 'none' | 'short' | 'long';

// info 一次由 provider 自行发起的重试（失败尝试 + 下一次等待）
export interface ProviderRetry {
  // info 等待开始的 epoch ms
  at: number;
  // info 失败的尝试序号（1 起）
  attempt: number;
  // info provider 有界重试的上限（无界时缺省）
  maxAttempts?: number;
  // info 失败尝试的 HTTP 状态码（拿到响应时）
  status?: number;
  // info 失败摘要（首行，最多 200 字符）
  reason?: string;
  // info 下一次尝试前的等待（ms）
  delayMs: number;
}

// info 用户消息内容类型（支持多模态：文本 + 图片 + 文件）
export type UserMessageContent = string | Array<TextPart | ImagePart | FilePart>;

// info 模型能力描述（用于运行时参数验证和工具 defer 决策）
export interface ModelCapabilities {
  // info 上下文窗口大小（token 数）
  contextWindow: number;
  // info 是否支持原生 function calling
  supportsTools: boolean;
  // info 是否支持 reasoning/thinking
  supportsReasoning: boolean;
  // info 是否支持视觉输入
  supportsVision: boolean;
  // info 允许的温度范围 [min, max]
  temperatureRange?: [number, number];
  // info 是否支持 topP 参数
  supportsTopP?: boolean;
  // info 是否支持 topK 参数
  supportsTopK?: boolean;
  // info 最大输出 token 数（默认取 contextWindow 的合理比例）
  maxOutputTokens?: number;
  // info 历史 assistant 消息含 tool_calls 时必须回传 reasoning_content（DeepSeek 思考模式强校验）
  requiresReasoningContentForToolCalls?: boolean;
  // info 请求带 tools 时，所有历史 assistant 消息都必须回传 reasoning_content（DeepSeek V4 思考默认开启）
  requiresReasoningContentForAllAssistantTurns?: boolean;
  /**
   * info reasoning_content 缺失时的补齐文本；「字段存在」即代表允许补齐（不声明则绝不伪造）。
   * info 空串即可满足 DeepSeek 的「键必须存在」校验，故默认用空串而非占位正文。
   */
  syntheticReasoningContentFallback?: string;
  /**
   * info 软性回放：provider 接受但不强求 reasoning_content（有真实思考则回传，作为续写提示；缺失时不合成占位）。
   * info Kimi / OpenRouter 托管推理模型适用——这类端点不校验历史思考，但带上原文有助于多轮延续。
   */
  replayReasoningContentWhenAvailable?: boolean;
  /**
   * info 声明端点支持返回思考密文（Responses API include: reasoning.encrypted_content）：
   * info 未知端点不认该枚举会整体 400，故仅官方/已验证端点声明；声明后回放链路才有密文可用；
   * info 同时门控 Responses 请求侧思考项回放（端点不认识 reasoning 输入项时绝不回放）。
   */
  requestsReasoningEncryptedContent?: boolean;
  /**
   * info 出口思考字段方言（如 'reasoning_content' / 'reasoning'）；
   * info 个别端点以别的字段名收历史思考，缺省按 reasoning_content 处理。
   */
  reasoningContentField?: string;
  /**
   * info 历史思考按文本形态回传（并入正文定界包裹，不写思考字段）：
   * info 该系端点不收思考字段，但历史思考作为上下文仍有价值。
   */
  requiresThinkingAsText?: boolean;
  /**
   * info 上游 Gemini 兼容网关不接受回放的 base64 思考签名：
   * info 开启后请求侧剥离历史 thoughtSignature、响应侧不再外发签名；缺省 false 保持原样回放。
   */
  base64SkipThoughtSignature?: boolean;
  /** info Gemini 请求体不携带采样参数（opt-in，缺省保持既有采样参数） */
  googleOmitSampling?: boolean;
  /** info Gemini 输出上限固定为模型最大值（opt-in，缺省沿用调用方上限） */
  googlePinMaxOutputTokens?: boolean;
  /** info Gemini 原生回放：保留 provider 元数据与思考签名（opt-in，缺省不额外保留） */
  googleNativeReplay?: boolean;
  /**
   * info 声明端点接受 gzip 压缩请求体（Content-Encoding: gzip）：
   * info 仅官方/已验证端点声明；声明后大请求体自动压缩上传，
   * info 且需同时命中 provider 自身端点（网关/中转 host 永不压缩）；缺省不声明即零变化。
   */
  supportsRequestBodyCompression?: boolean;
  /**
   * info 声明允许连接预热（无凭据 HEAD 探活，复用连接池跳过建连握手）：
   * info 仅官方直连端点声明，且需命中 provider 自身端点；缺省不声明即零网络行为。
   */
  supportsConnectionPrewarm?: boolean;
  // info 字段兼容轴：输出上限 wire 字段名（声明后优先于推理模型启发式；缺省回退启发式）
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
  // info 字段兼容轴：system 提示可否改写为 developer 角色（仅推理模型生效；缺省保持 system）
  supportsDeveloperRole?: boolean;
  // info 字段兼容轴：流式响应是否回传 usage（false 时省略 stream_options；缺省保留）
  supportsUsageInStreaming?: boolean;
  // info 字段兼容轴：端点是否接受工具 schema 的 strict 字段（缺省不干预）
  supportsStrictMode?: boolean;
  // info 字段兼容轴：工具 strict 注入策略（all_strict 恒注入｜none 剥离｜mixed 保留原声明）
  toolStrictMode?: 'all_strict' | 'none' | 'mixed';
  // info 字段兼容轴：端点是否接受 tool_choice 字段（false 时整体省略，tools 保留）
  supportsToolChoice?: boolean;
  // info 字段兼容轴：端点是否接受强制工具选择（false 时强制形态降级 auto）
  supportsForcedToolChoice?: boolean;
  // info 字段兼容轴：端点是否接受多条 system 消息（false 时合并到首条 system）
  supportsMultipleSystemMessages?: boolean;
  // info 字段兼容轴：端点是否接受 reasoning 参数（false 时省略 reasoning_effort）
  supportsReasoningParams?: boolean;
  // info 字段兼容轴：声明后整体省略 reasoning_effort
  omitReasoningEffort?: boolean;
  // info 目录能力标志：支持计算机使用原生工具
  supportsComputerUse?: boolean;
  // info 目录能力标志：自身可承载 Responses 图片生成工具
  hostedImage?: boolean;
  // info 目录能力标志：代生成图片的同供应商模型 id
  imageModel?: string;
  // info 目录能力标志：代执行网页搜索的同供应商模型 id
  webSearchModel?: string;
  // info 目录能力标志：省略 max_output_tokens 字段
  omitMaxOutputTokens?: boolean;
  // info 目录能力标志：请求文本需要可逆字形分词
  requiresGlyphTokenization?: boolean;
  // info 目录能力标志：工具 schema 需并入上下文
  toolSchemasInContext?: boolean;
  // info 目录能力标志：工具结果图片需提升为同级用户内容块
  requiresToolResultImageHoisting?: boolean;
  // info 目录能力标志：支持 assistant 预填充
  supportsAssistantPrefill?: boolean;
  // info 目录元数据：上下文窗口为权威值，不再扩展/参考价封顶
  contextWindowAuthoritative?: boolean;
  // info 目录元数据：长上下文价档不封顶运行时窗口
  longContextWindowUncapped?: boolean;
  // info 目录元数据：启用扩展上下文时的更大提示窗口
  maxContextWindow?: number;
  // info 目录元数据：模型可用思考档位（开放字符串）
  supportedEfforts?: readonly string[];
  // info 目录元数据：思考档位是否强制（不可关闭）
  reasoningRequired?: boolean;
}

// info AI 运行时配置（从 OpenClaw Provider 配置层解析）
export interface AIAssistantRuntimeConfig {
  // info Provider 运行时 key（如 'openai'、'anthropic'、'custom-xxxxxxxx'）
  providerKey: string;
  // info 账户 ID
  accountId: string;
  // info 模型 ID
  modelId: string;
  // info 模型引用（格式：`${providerKey}/${modelId}`）
  modelRef: string;
  // info API Base URL
  baseUrl: string;
  // info API Key
  apiKey: string;
  // info L6: 多 API Key 池（可选）— 启用后 429/配额超限时自动轮转
  // info 优先于 apiKey 使用；若为空则降级到单 Key 模式
  apiKeys?: string[];
  // info 主 Key 回收开关（opt-in，默认关）：开启后轮转出去的流量在主 Key 排名胜出（恢复健康）时回切
  rotationReclaimPrimaryKey?: boolean;
  // info API 协议
  apiProtocol:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini';
  // info Provider 厂商 ID（如 'zai'、'openai'、'deepseek'），用于兼容性检测
  vendorId: string;
  // info cordis 插件模型路由（会话选中 plm-* 条目时非空）：生成请求转插件 adapter
  //      （ctx.llm.stream），baseUrl/apiKey/apiProtocol 为占位不参与请求
  cordisRoute?: { provider: string; providerDisplayName: string };
  // info 官方 llm 路由键（插件/CUA 等经官方 ctx.llm 解析模型时使用的 provider id）
  dshProviderRoute?: string;
  // info 自定义请求头
  headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（如 http://127.0.0.1:7890 / socks5://host:port）
  // info 存在时该 provider 的全部 AI 请求走专用代理 session；空则走 session 默认代理策略
  proxyUrl?: string;
  // info 代理绕过规则（本地/元数据主机与 NO_PROXY 列表合并后的 token 数组）
  // info 仅在 proxyUrl 存在时生效：命中规则的目标直连不走代理
  proxyNoProxy?: string[];
  // info 未配置 proxyUrl 时是否跟随系统代理（用户显式开启；缺省 false → 强制直连）
  useSystemProxy?: boolean;
  // info OAuth 凭证（claude/codex/antigravity 登录 provider；存在时请求走 OAuth 形态适配）
  oauthAuth?: {
    provider: 'claude' | 'codex' | 'antigravity';
    accessToken: string;
    accountId?: string;
    projectId?: string;
  };
  // info Provider 兼容上下文
  compatContext?: AiRuntimeProviderCompatContext;
  // info 端点类型（本地 serving-engine；显式声明或指纹探测，缺省不参与请求整形）
  endpointType?: string;
  // info Anthropic 接口版本覆盖（opt-in，如 2026-10-21；缺省 2023-06-01 零行为变化）
  // info 生效面：SDK 路径请求头 + 原生压缩（探针/客户端）anthropic-version 头
  anthropicApiVersion?: string;
  // info 模型能力（用于参数验证和工具 defer）
  capabilities?: ModelCapabilities;
  // info 流式请求是否携带 stream_options.include_usage（IDE 身份预设 opencode 可关闭，缺省 true）
  streamIncludeUsage?: boolean;
  // info 出站凭证脱敏开关（历史文本中的 API token 形态串替换为占位符；缺省关闭，host 权衡后开启）
  credentialRedaction?: boolean;
  // info 会话亲和标识（线程 id）：仅支持的端点按此注入 x-session-id；缺省不注入
  sessionAffinityId?: string;
  // info 提示缓存保留策略：一次性调用传 none 关闭写缓存；缺省跟随 provider 行为
  cacheRetention?: CacheRetentionMode;
  // info 会话亲和角色命名空间（main/subagent:<id>/judge 等）：线程链按角色隔离，缺省视为主轮
  sessionAffinityRole?: string;
  // info 传输开关覆盖（仅纯数据；worker 线程不读设置存储，消费主线程解析结果）
  transportOverrides?: {
    // info Responses WebSocket 传输开关
    responsesWebSocket?: {
      // info 是否启用
      enabled: boolean;
      // info 帧间空闲超时
      idleTimeoutMs: number;
      // info 失败时是否回退 HTTP+SSE
      fallbackEnabled: boolean;
      // info 连续失败上限
      maxReconnect: number;
    };
    // info Anthropic message-threads 开关
    anthropicMessageThreads?: {
      // info 是否启用
      enabled: boolean;
      // info 线程失效时是否重建
      rebuildOnInvalid: boolean;
    };
  };
  // info 压缩专用端点/模型覆盖（opt-in，缺省关闭：压缩沿用主模型与主协议）
  remoteCompaction?: {
    // info 是否启用压缩专用配置
    enabled?: boolean;
    // info 压缩端点协议覆盖
    api?: string;
    // info 压缩模型覆盖（允许与主模型不同）
    model?: string;
  };
}

// info D4: 延迟工具清单条目 — 用于系统提示词注入
// info 当 applyDeferExposition 将部分工具延迟曝光时，收集这些工具的摘要信息
// info assembleSystemPrompt 检测到非空清单时，将其注入系统提示词，告知模型可用 tool_search 发现这些工具
export interface DeferredToolEntry {
  // info 工具唯一名称
  name: string;
  // info 工具命名空间（builtin / web / kb / custom / mcp:*）
  namespace: string;
  // info 工具描述，显示给 AI 模型
  description: string;
  // info 延迟曝光策略（always / auto）
  defer: string;
}

// info 无头工具门决策（渠道等无 UI 场景：proceed=false 时 rejectionMessage 作为工具结果返回给模型）
export type HeadlessToolGateDecision =
  | { proceed: true }
  | { proceed: false; rejectionMessage: string };

// info 无头工具门回调 — 工具执行前判定（beforeExecuteTool 语义），由调用方按需注入
export type HeadlessToolGate = (
  toolName: string,
  input: unknown,
) => HeadlessToolGateDecision | Promise<HeadlessToolGateDecision>;

// info 流式对话参数
export interface AiRuntimeStreamParams {
  // info 系统提示词
  systemPrompt: string;
  // info 用户消息（支持多模态内容：文本 + 图片 + 文件）
  userMessage: UserMessageContent;
  // info 历史消息（可选）
  contextMessages?: ModelMessage[];
  // info 工具集（调用方最终 ToolSet；由 core 接管构建时会被重建结果覆盖）
  tools: ToolSet;
  // info 原始工具定义，供 provider compat 层做 schema 归一化
  rawTools?: AnyAgentTool[];
  // info 显式客户端工具（无 execute，由客户端执行）
  // info 与内置/Registry 工具合并时同名服务端优先，保留名（元工具）禁止覆盖
  clientTools?: ToolSet;
  // info 最大 Agent 步数（默认 10，Edge 场景 stepCountIs(5)）
  maxSteps?: number;
  // info 中止信号
  abortSignal?: AbortSignal;
  // info 显式接受空响应（true 时跳过空完成重试，正常空 stop 可能是合法结果）
  acceptEmptyResponse?: boolean;
  // info 温度参数（0-2，默认取 Provider 默认值）
  temperature?: number;
  // info Top-P 采样参数（0-1，默认取 Provider 默认值）
  topP?: number;
  // info 最大输出 Token 数（默认取 Provider 默认值）
  maxTokens?: number;
  // info C-P1-2: 工具选择策略（网关 tool_choice 参数映射而来，透传给 AI SDK streamText）
  // info 'auto' | 'none' | 'required' 或 { type: 'tool', toolName }（指定强制调用某工具）
  toolChoice?: ToolChoice<Record<string, unknown>>;
  // info 推理力度（仅 o-series/reasoning 模型有效：'none' | 'low' | 'medium' | 'high' | 'xhigh'）
  reasoningEffort?: string;
  // info P0-3: 透传 provider-specific options（gateway 由 converter.extractProviderOptions 产出）
  // info 覆盖 reasoningEffort 分支（已含各 provider 的 thinking/reasoning 映射）
  providerOptions?: ProviderOptions;
  // info 运行时配置覆盖（按请求指定账户，跳过全局配置解析）
  runtimeConfigOverride?: AIAssistantRuntimeConfig;

  // info Agent 生命周期钩子（F14 新增，由 HooksCollector 收集后传入）
  hooks?: HooksRunner;

  // info 无头工具门（渠道权限门控）：提供时最终 ToolSet 逐工具包装，拒绝路径返回文案
  headlessToolGate?: HeadlessToolGate;

  // info N16: 最大工具调用次数（启用后追加基于工具调用次数的 stopWhen 条件）
  maxToolCalls?: number;
  // info N16: 停止序列（模型生成到这些字符串时停止）
  stopSequences?: string[];
  // info N18: 当前请求激活的工具子集（按名称过滤 ToolSet，不影响 ToolRegistry 注册）
  activeTools?: string[];
  // info D4: 延迟曝光工具清单 — applyDeferExposition 产生的延迟工具摘要
  // info 非空时 assembleSystemPrompt 注入清单到系统提示词，告知模型用 tool_search 发现这些工具
  // info 为空表示无延迟工具或未启用延迟曝光，不注入清单（避免浪费 token）
  deferredToolEntries?: DeferredToolEntry[];
  // info F37 Edge 重构：外部注入的 prepareStep（Edge 用于每步自动感知 + 强制 toolChoice=宏工具）
  // info 终端不传 → undefined → buildAgentSettings 不设置 prepareStep（行为不变）
  // info 与 hooks.getPrepareStep() 串联：外部 prepareStep 优先，原 hooks 作为兜底
  prepareStep?: PrepareStepFunction<ToolSet>;
  // info F37 Edge 重构：自定义 stopWhen 条件（Edge 用于检测 done 动作终止 loop）
  // info 终端不传 → 无额外条件（行为不变，仅 stepCountIs + hasNoToolCalls）
  // info TD3: 类型收窄 any[] → StopCondition<ToolSet>[]（与 AI SDK stopWhen 签名一致）
  customStopWhen?: StopCondition<ToolSet>[];
  // info N17: 请求级上下文（requestId/topicId 等，注入工具调用 options）
  requestContext?: Record<string, unknown>;

  // info P0-F: 每步 Token 用量回调 — 累加 step.usage 后触发，用于实时推流
  // info 调用方传入 (usage) => streamManager.broadcastChunk(...)
  // info 注：未提供回调时 AiRuntimeCore 内部仅做累加日志，不推送
  onTokenUsage?: (usage: AccumulatedUsage) => void;

  // info 安全重试中被丢弃尝试的计费/观测回调（无 token 且无费用时省略，不回调）
  // info 语义：失败尝试相对其基线的实际用量增量，供上层记账与日志
  onDiscardedAttempt?: (usage: AccumulatedUsage) => void;

  // info P0-I: 模型 API 调用失败时的最大重试次数
  // info 利用 AI SDK v6 内置的 maxRetries 机制（HTTP 429/5xx 自动指数退避重试）
  // info 未设置时默认 10 次（由 buildAgentSettings 接管默认值）
  maxRetries?: number;

  // info P0-OTel: OTel telemetry 配置（dev-only 启用，由 AiRuntimeCore.streamChat 注入）
  // info 未提供时禁用 tracing（AI SDK 行为不变）
  telemetry?: TelemetrySettings;

  // info 显示模型在工具调用间写的进度更新而非思考摘要（Anthropic thinking.display）
  // info 缺省关闭，关闭时零开销
  thinkingProgressUpdates?: boolean;

  // info 隐藏思考摘要（与 thinkingProgressUpdates 互斥，本项优先）
  hideThinkingSummary?: boolean;

  // info 观察 provider 自行发起的重试：在退避等待前回调（诊断用，回调异常被忽略）
  onProviderRetry?: (retry: ProviderRetry) => void;

  // info 中止时把在飞请求标记为流停滞（可重试），而非调用方中止；
  // info 供宿主自动重试重发，缺省关闭时零开销
  stallSignal?: AbortSignal;
}

// info 流式对话结果
export interface AiRuntimeStreamResult {
  // info 生成文本
  text: string;
  // info 工具调用记录
  toolCalls: AiRuntimeToolCallRecord[];
  // info 完成原因
  finishReason: 'stop' | 'length' | 'tool-calls' | 'error' | 'unknown';
  // info provider 原始完成原因（如 pause_turn；统一原因会被映射为 stop）
  rawFinishReason?: string;
}

// info 工具调用记录
export interface AiRuntimeToolCallRecord {
  // info 工具名称
  toolName: string;
  // info 调用参数
  args: Record<string, unknown>;
  // info 返回结果
  result?: Record<string, unknown>;
  // info 调用时间戳
  timestamp: number;
  // info a7: AI SDK toolCallId — 用于按调用粒度去重审批，避免同工具多次调用被 toolName 去重误伤
  toolCallId?: string;
}

// info OpenClaw Skill 解析结果
export interface OpenClawSkill {
  // info Skill 唯一标识
  slug: string;
  // info Skill 显示名称
  name: string;
  // info Skill 描述
  description: string;
  // info 注入 systemPrompt 的片段
  systemPromptFragment: string;
  // info 是否启用
  enabled: boolean;
  // info 来源：bundled = 内置，installed = 已安装，managed = OpenClaw 托管
  source: 'bundled' | 'installed' | 'managed';
  // info 文件内容 SHA-256 校验和，用于增量更新检测
  checksum: string;
  // info 技能基目录绝对路径（skill:// 协议寻址与目录资源读取依赖）
  skillDir?: string;
  // info 触发时全文注入正文（frontmatter inline_body: true；供质量契约型技能绕过按需读取）
  inlineBody?: boolean;
}

// info AiRuntimeCore 运行时错误
export class AiRuntimeError extends Error {
  // info 错误码
  code: string;
  // info 调试详情
  detail?: string;
  // info 是否可重试（用于流恢复决策）
  retryable: boolean;
  // info HTTP 状态码
  statusCode?: number;
  // info 服务器建议重试等待时间（ms）
  retryAfterMs?: number;

  constructor(
    code: string,
    message: string,
    detail?: string,
    retryable = false,
    statusCode?: number,
    retryAfterMs?: number,
    // 底层原始错误（cause 链保留；序列化层输出有界摘要，detail 行为不变）
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'AiRuntimeError';
    this.code = code;
    this.detail = detail;
    this.retryable = retryable;
    this.statusCode = statusCode;
    this.retryAfterMs = retryAfterMs;
  }
}
