import type {
  JSONObject,
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
  SharedV3Headers,
} from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';
import { buildResponsesBody } from './nativeResponsesRequestBody';
import { parseResponsesSseStream } from './nativeResponsesSseParser';
// info 加密推理重放：服务端拒绝既有密文时整轮剔除密文重试，并登记陈旧密文
import {
  createStaleEncryptedReasoningRegistry,
  inputReplaysEncryptedReasoning,
  resolveEncryptedReasoningRetryDecision,
  stripEncryptedReasoningFromInput,
  type StaleEncryptedReasoningRegistry,
} from './encryptedReasoningReplayCore';
import { projectLeakedThinking } from './leakedThinkingCore';
// info 流断后台轮询恢复（判定 + 响应解析）
import { parsePolledResponse, shouldPollForRecovery, type PolledResponsesResult } from './streamPollRecoveryCore';
import {
  buildReasoningEffortRetryBody,
  createReasoningEffortFallbackState,
  getReasoningEffortFallback,
  rememberReasoningEffortFallback,
  resolveReasoningEffortFallbackDecision,
} from './reasoningEffortFallbackCore';
// info Responses 链式续接（previous_response_id 增量上传 + stale 断链自愈）
import {
  buildChainedResponsesInput,
  createResponsesChainState,
  registerChainStaleFailure,
  updateChainAfterSuccess,
  isStalePreviousResponseError,
  resolveChainEnabled,
  type ResponsesChainState,
} from './responsesChainCore';
// info 账号级会话状态清理（切换兄弟账号时丢弃上一账号的链基线）
import {
  resetAccountScopedProviderSessionRecord,
  type ProviderSessionRecord,
} from './providerSessionStateCore';
import { aiLogger } from '../../logger';
// info 出站前账户预选：先完成真实 current→selected 切换，再构建链式载荷
import { createAuthRotationSelector } from './authRotationFetch';
import type { NativeModelTraceContext } from './nativeLanguageModel';
import { buildModelHttpError, fetchWithTransportRetry, resolveFetchFn } from './nativeLanguageModel';
// info provider 原生文件占位 URL → Responses input_image.file_id 改写（无占位时零改动直通）
import { createProviderFileReferenceFetch } from './providerFileReferenceCore';
import type { AIAssistantRuntimeConfig, ModelCapabilities } from './types';
// info WebSocket 传输（opt-in）：请求准备与执行编排（鉴权/文件引用/并发/降级）
import { isStaleResponsesFrame } from './responsesWebSocketChannelCore';
import { getResponsesWebSocketPool } from './responsesWebSocketPoolCore';
import {
  buildResponsesWebSocketPoolOptions,
  resolveResponsesWebSocketConfig,
} from './responsesWebSocketSettingsCore';
import {
  prepareResponsesWebSocketRequest,
  resolveResponsesWebSocketEligibility,
} from './responsesWebSocketRequestCore';
import { detectElectronSessionProxyActive } from './electronSessionProxyCore';
import { streamResponsesWebSocketTurn } from './responsesWebSocketTurnCore';
// info 流断恢复去重（已发文本/工具调用不重复，usage 只记一次）
import {
  createRecoveredStreamProgress,
  dedupeRecoveredStreamParts,
  recordEmittedStreamPart,
} from './recoveredStreamDedupCore';
// info trace 偏好判定（WS 无法生成 http.request span 时不启用，避免观测缺口）
import { isTracePreferenceEnabled } from '../observability';
// info OpenRouter host 判定（自定义 provider 经 openrouter.ai 域名同样启用诊断探针）
import { isOpenRouterBaseUrl } from './gatewayRoutingCore';

export interface OpenAIResponsesLanguageModelConfig {
  // info 模型 ID
  modelId: string;
  // info OpenAI API Key
  apiKey: string;
  // info 鉴权池候选 Key（同端点兄弟账户；缺省单 Key）
  apiKeys?: readonly string[];
  // info 主 Key 回收开关（opt-in，默认关）：开启后轮转出去的流量在主 Key 排名胜出时回切
  rotationReclaimPrimaryKey?: boolean;
  // info OpenAI API baseUrl
  baseUrl: string;
  // info 自定义请求头
  headers?: Record<string, string>;
  // info provider 标识
  provider: string;
  // info 目录侧声明的模型能力位（supportsTools=false 时驱动请求体工具剥离）
  capabilities?: ModelCapabilities;
  // info 可选 trace 上下文 — 启用时为每个 HTTP 请求生成 http.request span
  // info 仅在 trace 偏好启用（isTracePreferenceEnabled() === true）时生效
  // info 偏好关闭时回退到原生 fetch，零 trace 开销
  traceContext?: NativeModelTraceContext;
  // info Provider 级 HTTP(S) 代理（专项 F）：存在时请求走专用代理 session，空走默认 fetch 链
  proxyUrl?: string;
  // info 代理绕过规则（proxyUrl 存在时生效：命中规则的目标直连不走代理）
  proxyNoProxy?: string[];
  // info 未配置 proxyUrl 时是否跟随系统代理（缺省 false → 强制直连）
  useSystemProxy?: boolean;
  // info 出站凭证脱敏开关（缺省关闭）
  credentialRedaction?: boolean;
  // info 会话标识（WebSocket 连接池与链式续接的会话维度；缺省不启用连接复用）
  sessionAffinityId?: string;
  // info 传输开关覆盖（worker 线程消费主线程解析结果；缺省读设置存储）
  transportOverrides?: AIAssistantRuntimeConfig['transportOverrides'];
}

// info 按 provider 维度登记服务端拒绝过的加密推理密文，跨请求复用（模型实例按轮创建）
const staleEncryptedReasoningByProvider = new Map<string, StaleEncryptedReasoningRegistry>();

/** 取 provider 维度的陈旧密文登记表 */
function staleRegistryFor(provider: string): StaleEncryptedReasoningRegistry {
  const key = provider.trim().toLowerCase();
  const existing = staleEncryptedReasoningByProvider.get(key);
  if (existing) {
    return existing;
  }
  const created = createStaleEncryptedReasoningRegistry();
  staleEncryptedReasoningByProvider.set(key, created);
  return created;
}

/** 清理陈旧密文登记（测试与 provider 配置重置用） */
export function resetStaleEncryptedReasoningRegistry(provider?: string): void {
  if (provider === undefined) {
    staleEncryptedReasoningByProvider.clear();
    return;
  }
  const key = provider.trim().toLowerCase();
  staleEncryptedReasoningByProvider.delete(key);
}

/** 判断流式片段是否已产生可见输出（用于确定能否安全重放） */
function streamPartIsOutput(part: LanguageModelV3StreamPart): boolean {
  return part.type !== 'error';
}

// info 加密推理拒绝后的流式重放：首个错误帧（未产生输出）剔除密文重开一次
interface EncryptedReasoningStreamRetryInput {
  /** 首个流 */
  stream: AsyncIterable<LanguageModelV3StreamPart>;
  /** 原始请求输入（含被拒密文） */
  replayInput: unknown;
  /** 调用方是否已取消 */
  aborted: () => boolean;
  /** 重开请求并返回新流 */
  repost: () => Promise<AsyncIterable<LanguageModelV3StreamPart>>;
  /** 被拒时登记陈旧密文 */
  onRefused: () => void;
}

/** 包裹流：拒绝既有密文且尚无输出时，剔除密文重开一次 */
async function* withEncryptedReasoningStreamRetry(
  input: EncryptedReasoningStreamRetryInput,
): AsyncIterable<LanguageModelV3StreamPart> {
  let stream = input.stream;
  let attempted = false;
  while (true) {
    let sawOutput = false;
    let retried = false;
    for await (const part of stream) {
      if (part.type === 'error') {
        const decision = resolveEncryptedReasoningRetryDecision({
          error: part.error,
          input: input.replayInput,
          aborted: input.aborted(),
          alreadyRetried: attempted || sawOutput,
        });
        if (decision.retry) {
          attempted = true;
          retried = true;
          input.onRefused();
          stream = await input.repost();
          break;
        }
      } else if (streamPartIsOutput(part)) {
        sawOutput = true;
      }
      yield part;
    }
    if (!retried) {
      return;
    }
  }
}

interface ResponsesUsage {
  // info 输入 token 数
  input_tokens?: number;
  // info 输出 token 数
  output_tokens?: number;
  // info 总 token 数
  total_tokens?: number;
  // info 输出 token 细节
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
  // info xAI 语音计费字段（顶层 seconds）随 usage.raw 原样透传
  seconds?: number;
}

interface ResponsesOutputContentItem {
  // info content item 类型
  type?: string;
  // info 文本内容
  text?: string;
}

interface ResponsesOutputItem {
  // info output item 类型
  type?: string;
  // info output item ID
  id?: string;
  // info function call ID
  call_id?: string;
  // info function name
  name?: string;
  // info function arguments
  arguments?: string;
  // info message content
  content?: ResponsesOutputContentItem[];
}

interface ResponsesGenerateData {
  // info response ID
  id?: string;
  // info response model
  model?: string;
  // info response status
  status?: string;
  // info 顶层输出文本
  output_text?: string;
  // info response usage
  usage?: ResponsesUsage;
  // info response output 列表
  output?: ResponsesOutputItem[];
  // info response error
  error?: {
    message?: string;
    code?: string;
  };
}

/** 汇总非流响应内容是否含可见输出与 reasoning（探针门控用） */
export function summarizeOpenRouterContent(
  content: readonly LanguageModelV3Content[],
): { hasVisibleOutput: boolean; sawReasoning: boolean } {
  let hasVisibleOutput = false;
  let sawReasoning = false;
  for (const block of content) {
    if (block.type === 'text') {
      if (/\S/.test(block.text)) {
        hasVisibleOutput = true;
      }
    } else if (block.type === 'reasoning') {
      sawReasoning = true;
    } else if (block.type === 'tool-call') {
      hasVisibleOutput = true;
    }
  }
  return { hasVisibleOutput, sawReasoning };
}

/** OpenRouter 诊断探针门控（无可见输出且无计费推理时才回查 generation 元数据） */
export interface OpenRouterGenerationProbeGate {
  // info 是否为 OpenRouter host（provider 名或域名命中）
  isOpenRouterHost: boolean;
  // info 终止原因（unified）
  finishReason?: string;
  // info 是否出现可见输出（正文 / 工具调用 / 文件）
  hasVisibleOutput: boolean;
  // info 是否出现 reasoning 内容
  sawReasoning: boolean;
  // info 响应 id（缺失时无法探针）
  responseId?: string;
  // info 计费推理 token 数（有推理项且已计费时不探针）
  reasoningTokens?: number;
}

/** 判定是否需要回查 OpenRouter generation 元数据 */
export function shouldProbeOpenRouterGeneration(
  gate: OpenRouterGenerationProbeGate,
): boolean {
  if (!gate.isOpenRouterHost || gate.finishReason !== 'stop') {
    return false;
  }
  if (gate.hasVisibleOutput || !gate.responseId) {
    return false;
  }
  return !gate.sawReasoning || (gate.reasoningTokens ?? 0) === 0;
}

/** 识别上游显式失败原因（未知新原因不判错，保留既有空停恢复语义） */
export function resolveOpenRouterNativeFailure(nativeReason: unknown): string | undefined {
  if (typeof nativeReason !== 'string') {
    return undefined;
  }
  switch (nativeReason.toUpperCase()) {
    case 'MALFORMED_RESPONSE':
    case 'MALFORMED_FUNCTION_CALL':
    case 'UNEXPECTED_TOOL_CALL':
    case 'NETWORK_ERROR':
      return `Provider returned error (native_finish_reason: ${nativeReason})`;
    default:
      return undefined;
  }
}

/** 元数据滞后 404 且存在非推理输出用量时，推断上游丢弃了可见输出 */
export function inferOpenRouterDroppedOutputError(input: {
  responseId: string;
  outputTokens?: number;
  reasoningTokens?: number;
}): string | undefined {
  const nonReasoningOutputTokens = Math.max(
    0,
    (input.outputTokens ?? 0) - (input.reasoningTokens ?? 0),
  );
  if (nonReasoningOutputTokens <= 0) {
    return undefined;
  }
  return `Provider returned error (inferred MALFORMED_RESPONSE: empty output with non-reasoning usage; generation metadata not ready); response ID: ${input.responseId}`;
}

/** OpenRouter generation 探针上下文 */
export interface OpenRouterGenerationProbeContext {
  // info 是否为 OpenRouter host
  isOpenRouterHost: boolean;
  // info responses 基址（不含 /responses）
  baseUrl: string;
  // info 诊断请求头（沿用 provider 鉴权头）
  headers: Record<string, string>;
  // info fetch 实现
  fetchFn: FetchFunction;
  // info 调用方中止信号
  signal?: AbortSignal;
}

/** 回查 OpenRouter `/generation?id=`：识别被翻译成 completed 的上游原生失败 */
export async function probeOpenRouterGeneration(input: {
  context: OpenRouterGenerationProbeContext;
  responseId: string;
  outputTokens?: number;
  reasoningTokens?: number;
}): Promise<string | undefined> {
  const timeout = AbortSignal.timeout(2_000);
  const signal = input.context.signal
    ? AbortSignal.any([input.context.signal, timeout])
    : timeout;
  try {
    const url = new URL(`${input.context.baseUrl.replace(/\/$/, '')}/generation`);
    url.searchParams.set('id', input.responseId);
    const response = await input.context.fetchFn(url.toString(), {
      method: 'GET',
      headers: input.context.headers,
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return response.status === 404
        ? inferOpenRouterDroppedOutputError({
            responseId: input.responseId,
            outputTokens: input.outputTokens,
            reasoningTokens: input.reasoningTokens,
          })
        : undefined;
    }
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || !('data' in body)) {
      return undefined;
    }
    const data = (body as { data?: unknown }).data;
    if (!data || typeof data !== 'object') {
      return undefined;
    }
    const record = data as Record<string, unknown>;
    if (record.id !== input.responseId || !('native_finish_reason' in record)) {
      return undefined;
    }
    const failure = resolveOpenRouterNativeFailure(record.native_finish_reason);
    return failure ? `${failure}; response ID: ${input.responseId}` : undefined;
  } catch {
    // info 诊断不可用不改变既有空停语义；调用方中止由外层信号判定
    return undefined;
  }
}

/**
 * 流式空停探针：仅在无可见输出且无计费推理时回查 generation；
 * 命中上游原生失败时以 error part 终止，交上层回退/重试裁决。
 */
export async function* withOpenRouterGenerationProbe(
  stream: AsyncIterable<LanguageModelV3StreamPart>,
  context: OpenRouterGenerationProbeContext,
): AsyncGenerator<LanguageModelV3StreamPart> {
  let responseId = '';
  let hasVisibleOutput = false;
  let sawReasoning = false;
  for await (const part of stream) {
    if (part.type === 'response-metadata' && typeof part.id === 'string') {
      responseId = part.id;
    } else if (part.type === 'text-delta' && /\S/.test(part.delta)) {
      hasVisibleOutput = true;
    } else if (part.type === 'tool-call' || part.type === 'tool-input-start' || part.type === 'file') {
      hasVisibleOutput = true;
    } else if (part.type === 'reasoning-delta' || part.type === 'reasoning-start') {
      sawReasoning = true;
    }
    if (part.type !== 'finish') {
      yield part;
      continue;
    }
    const reasoningTokens = part.usage.outputTokens.reasoning ?? 0;
    if (
      shouldProbeOpenRouterGeneration({
        isOpenRouterHost: context.isOpenRouterHost,
        finishReason: part.finishReason.unified,
        hasVisibleOutput,
        sawReasoning,
        responseId,
        reasoningTokens,
      })
    ) {
      const failure = await probeOpenRouterGeneration({
        context,
        responseId,
        outputTokens: part.usage.outputTokens.total,
        reasoningTokens,
      });
      if (failure) {
        yield { type: 'error', error: new Error(failure) };
        yield {
          type: 'finish',
          usage: part.usage,
          finishReason: { unified: 'error', raw: 'openrouter_generation' },
        };
        return;
      }
    }
    yield part;
  }
}

// info 流式响应 id 捕获 + 流断恢复：
// info response-metadata part 携带 id，首个 id 回调链头更新（幂等）；
// info 流中途异常且首事件已到（服务端已受理）时按 id 轮询最终结果——挽回本轮产出
// info （Responses background 语义：受理后服务端继续执行，轮询 completed 即拿全文）。
// info 不可恢复（无 id/轮询失败/非 completed）时原样抛出保持既有失败路径。
async function* captureResponseIdForChain(
  stream: AsyncIterable<LanguageModelV3StreamPart>,
  onResponseId: (id: string) => void,
  recover?: (responseId: string) => Promise<LanguageModelV3StreamPart[]>,
): AsyncGenerator<LanguageModelV3StreamPart> {
  let captured = false;
  let firstEventSeen = false;
  let responseId = '';
  // info 恢复注入：正常路径done后直接结束；异常路径yield恢复事件序列
  let recoveredParts: LanguageModelV3StreamPart[] | null = null;
  let recoveredIndex = 0;
  // info 已产出进度：恢复事件按此去重，已发出的增量不重复
  const progress = createRecoveredStreamProgress();
  try {
    for await (const part of stream) {
      firstEventSeen = true;
      if (!captured && part.type === 'response-metadata' && typeof part.id === 'string' && part.id) {
        captured = true;
        responseId = part.id;
        onResponseId(part.id);
      }
      recordEmittedStreamPart(progress, part);
      yield part;
    }
  } catch (error) {
    if (
      recover &&
      shouldPollForRecovery(responseId || undefined, firstEventSeen)
    ) {
      try {
        recoveredParts = await recover(responseId);
        aiLogger.warn(
          `[ResponsesModel] 流断恢复：按响应 id 轮询挽回产出 id=${responseId}, parts=${recoveredParts.length}`,
        );
      } catch (recoverError) {
        aiLogger.warn(
          `[ResponsesModel] 流断恢复失败（保留原错误）: ${recoverError instanceof Error ? recoverError.message : String(recoverError)}`,
        );
      }
    }
    if (!recoveredParts) {
      throw error;
    }
  }
  // info 恢复事件补发（thinking/text 正文 + finish）：按已产出进度去重
  if (recoveredParts) {
    const dedupedParts = dedupeRecoveredStreamParts(progress, recoveredParts);
    for (; recoveredIndex < dedupedParts.length; recoveredIndex++) {
      yield dedupedParts[recoveredIndex];
    }
  }
}

// info 将异步迭代器转为 ReadableStream
function asyncIterableToStream(
  iterable: AsyncIterable<LanguageModelV3StreamPart>,
): ReadableStream<LanguageModelV3StreamPart> {
  const iterator = iterable[Symbol.asyncIterator]();

  return new ReadableStream<LanguageModelV3StreamPart>({
    async pull(controller) {
      try {
        const { done, value } = await iterator.next();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

// info 根据 Responses 状态映射 finish reason
function mapFinishReason(status: string | undefined): LanguageModelV3FinishReason {
  switch (status) {
    case 'completed':
      return { unified: 'stop', raw: status };
    case 'incomplete':
      return { unified: 'length', raw: status };
    case 'failed':
      return { unified: 'error', raw: status };
    default:
      return { unified: 'other', raw: status };
  }
}

// info 将 Responses usage 转为 AI SDK V3 usage
function buildUsage(usage?: ResponsesUsage): LanguageModelV3Usage {
  return {
    inputTokens: {
      total: usage?.input_tokens,
      noCache: usage?.input_tokens,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: usage?.output_tokens,
      text: usage?.output_tokens,
      reasoning: usage?.output_tokens_details?.reasoning_tokens,
    },
    raw: usage as unknown as JSONObject,
  };
}

function buildRequestHeaders(
  config: OpenAIResponsesLanguageModelConfig,
  isStream: boolean,
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: isStream ? 'text/event-stream' : 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
    ...config.headers,
  };
}

// info 从 Responses message content 中提取文本
function readOutputText(item: ResponsesOutputItem): string {
  if (!Array.isArray(item.content)) {
    return '';
  }

  return item.content
    .filter((content) => content.type === 'output_text' && content.text)
    .map((content) => content.text ?? '')
    .join('\n');
}

// info 将 Responses 非流响应转为 AI SDK V3 结果
function parseNonStreamingResponse(data: ResponsesGenerateData): {
  content: Array<LanguageModelV3Content>;
  finishReason: LanguageModelV3FinishReason;
  usage: LanguageModelV3Usage;
} {
  const content: Array<LanguageModelV3Content> = [];

  if (data.output_text) {
    content.push({
      type: 'text',
      text: data.output_text,
    });
  }

  for (const item of data.output ?? []) {
    if (item.type === 'message') {
      const text = readOutputText(item);
      if (text && text !== data.output_text) {
        content.push({
          type: 'text',
          text,
        });
      }
      continue;
    }

    if (item.type === 'function_call') {
      const toolCallId = String(item.call_id ?? item.id ?? '');
      content.push({
        type: 'tool-call',
        toolCallId,
        toolName: String(item.name ?? ''),
        input: item.arguments ?? '{}',
      });
    }
  }

  return {
    content,
    finishReason: mapFinishReason(data.status),
    usage: buildUsage(data.usage),
  };
}

// info 创建 OpenAI Responses API LanguageModelV3
export function createOpenAIResponsesLanguageModel(
  config: OpenAIResponsesLanguageModelConfig,
): LanguageModelV3 {  const cleanBaseUrl = config.baseUrl.replace(/\/+$/, '');
  const responsesUrl = `${cleanBaseUrl}/responses`;

  // info 各兄弟账号独立的链式会话状态（账号级隔离，避免跨账号复用 previous_response_id）
  const chainStateByAccount = new Map<string, ResponsesChainState>();
  // info 当前实际使用的账号 Key（authRotationFetch 轮转到兄弟账号时更新）
  let activeAccountKey = config.apiKey;

  // info 获取当前账号的链状态（不存在时创建）
  const activeChainState = (): ResponsesChainState => {
    const existing = chainStateByAccount.get(activeAccountKey);
    if (existing) {
      return existing;
    }
    const created = createResponsesChainState();
    chainStateByAccount.set(activeAccountKey, created);
    return created;
  };

  // info 账号切换时清理上一账号的账号级会话状态（端点级字段保留）
  const handleAccountSwitch = (fromKey: string, toKey: string): void => {
    const previous = chainStateByAccount.get(fromKey);
    if (previous) {
      const record: ProviderSessionRecord = {
        previousResponseId: previous.lastResponseId,
        responseChainBaseline: previous.lastInputCount,
      };
      const cleared = resetAccountScopedProviderSessionRecord(
        config.provider,
        record,
      );
      if (cleared > 0) {
        previous.lastResponseId = undefined;
        previous.lastInputCount = undefined;
        previous.lastResponseItemCount = undefined;
      }
    }
    activeAccountKey = toKey;
  };

  // info 解析 fetch 实现 — 当 traceContext 存在时包装为 traced fetch
  // info 偏好关闭时回退到原生 fetch，避免任何 trace 开销
  // info 偏好启用且 traceContext 存在时，每个 HTTP 请求生成 http.request span
  const fetchFn: FetchFunction = createProviderFileReferenceFetch(
    resolveFetchFn(
      config.traceContext,
      config.proxyUrl,
      config.proxyNoProxy,
      config.provider,
      config.apiKeys,
      {
        onAccountSwitch: handleAccountSwitch,
        // info 真实当前账户：与 preflight 共用同一判定源，避免 HTTP fetch 用主 Key 误判切换来源
        currentAccountKey: () => activeAccountKey,
        primaryKey: config.apiKey,
        // info 主 Key 回收（opt-in）：主账户健康恢复时允许轮转回主，默认关闭保持粘性
        ...(config.rotationReclaimPrimaryKey === true
          ? { reclaimPrimaryKey: true }
          : {}),
      },
      // info 未配置模型代理时：用户开启跟随系统代理则走默认会话，否则强制直连
      config.useSystemProxy === true,
    ),
    { providerVendorId: config.provider },
  ) as FetchFunction;

  // info OpenRouter 空完成诊断：provider 名或域名命中时启用 /generation 回查
  const isOpenRouterHost =
    config.provider.toLowerCase() === 'openrouter' || isOpenRouterBaseUrl(config.baseUrl);
  const openRouterProbeBase = isOpenRouterHost
    ? {
        isOpenRouterHost: true,
        baseUrl: cleanBaseUrl,
        headers: buildRequestHeaders(config, false),
        fetchFn,
      }
    : undefined;

  // info 出站账户预选（与 fetch 轮转共用账户池）：在构建链式请求体前完成真实
  // info current→selected 切换，保证 previous_response_id 归属选中账号；同账号不发回调
  const preflightSelector =
    config.apiKeys && config.apiKeys.length > 1
      ? createAuthRotationSelector(config.provider, config.apiKeys, {
          onAccountSwitch: handleAccountSwitch,
          currentAccountKey: () => activeAccountKey,
          primaryKey: config.apiKey,
          ...(config.rotationReclaimPrimaryKey === true
            ? { reclaimPrimaryKey: true }
            : {}),
        })
      : undefined;

  // info 会话级推理力度降级记忆：同模型踩过一次 400 后直接用降级档，不再重复踩
  const effortFallbackState = createReasoningEffortFallbackState();
  // info 模型降级记忆键（provider/modelId 归一，跨会话条目稳定）
  const effortModelKey = `${config.provider}/${config.modelId}`;
  // info 链式显式覆盖（providerOptions.openai.statefulResponses；缺省按端点基准判定）
  const chainExplicitOverrideRef = { current: undefined as boolean | undefined };
  // info 链式门控：官方端点默认开；第三方代理可能静默忽略该参数（丢上下文），默认关，显式覆盖可开
  const chainEnabled = resolveChainEnabled(
    config.baseUrl,
    chainExplicitOverrideRef.current,
  );
  // info 官方端点复用标志（思考泄漏投影门控：官方结构化 thinking 不泄漏不包投影）
  const chainLikeOfficialEndpointRef = { current: chainEnabled };

  // info 应用链式续接（HTTP 与 WebSocket 同源）：历史只增时仅发增量 input + previous_response_id
  const applyChainToPayload = (body: Record<string, unknown>): Record<string, unknown> => {
    const rawInput = body.input;
    if (!chainEnabled || !Array.isArray(rawInput)) {
      return body;
    }
    chainInputCountRef.current = rawInput.length;
    const chained = buildChainedResponsesInput(rawInput, activeChainState());
    if (chained.previousResponseId) {
      aiLogger.info(
        `[ResponsesModel/${config.provider}] 链式续接: prev=${chained.previousResponseId}, 增量=${chained.input.length}/${rawInput.length}`,
      );
      return { ...body, input: chained.input, previous_response_id: chained.previousResponseId };
    }
    return { ...body, input: chained.input };
  };

  // info WebSocket 请求体：沿用同一推理力度降级记忆与链式续接，再转为 response.create 帧
  const buildWebSocketPayload = (body: Record<string, unknown>): Record<string, unknown> => {
    const remembered = getReasoningEffortFallback(effortFallbackState, effortModelKey);
    const payload = applyChainToPayload(
      remembered ? buildReasoningEffortRetryBody(body, remembered) : body,
    );
    const wire: Record<string, unknown> = { ...payload, type: 'response.create' };
    delete wire.stream;
    delete wire.stream_options;
    delete wire.background;
    return wire;
  };

  // info 带推理力度降级 + 链式续接的请求执行：
  // info ① 上游 400 拒绝 reasoning_effort（值/参数/拼写变体）时按降级档重试一次并记忆；
  // info ② 链可续（历史只增）时仅发增量 input + previous_response_id，省重复上传；
  // info ③ 链失效（stale/端点不支持）自动断链全量重放，连续失效达上限永久禁用。
  const postResponsesWithEffortFallback = async (
    body: Record<string, unknown>,
    isStream: boolean,
    signal: AbortSignal | undefined,
    label: string,
  ): Promise<Response> => {
    const post = (payload: Record<string, unknown>): Promise<Response> =>
      fetchWithTransportRetry(
        label,
        responsesUrl,
        {
          method: 'POST',
          headers: buildRequestHeaders(config, isStream),
          body: JSON.stringify(payload),
          signal,
        },
        fetchFn,
      );

    // info 会话记忆命中：直接应用降级档（若有）后首发
    const remembered = getReasoningEffortFallback(effortFallbackState, effortModelKey);
    let payload = remembered ? buildReasoningEffortRetryBody(body, remembered) : body;
    // info 已在同进程被拒过的陈旧密文不再回放（避免每轮重复触发同一拒绝）
    const staleRegistry = staleRegistryFor(config.provider);
    const stripStale = (target: Record<string, unknown>): Record<string, unknown> => {
      const stripped = staleRegistry.strip(target.input);
      if (stripped.droppedCount > 0) {
        aiLogger.info(
          `[ResponsesModel/${config.provider}] 剔除已拒绝的陈旧加密推理 ${stripped.droppedCount} 项`,
        );
        return { ...target, input: stripped.input };
      }
      return target;
    };
    payload = stripStale(payload);
    // info 构建链式载荷前先预选账户：切换回调在此完成，链状态归选中账号所有
    preflightSelector?.select();
    // info 链式续接（门控通过才执行）：input 为数组且链可续时截去已上报前缀
    const rawInput = payload.input;
    payload = applyChainToPayload(payload);
    let response = await post(payload);

    if (response.ok) {
      // info 链续接成功占位：实际链头更新在响应解析处（doGenerate/doStream 拿到 id 后调用）
      return response;
    }
    // info 链失效自愈：previous_response_id 类错误 → 断链全量重放一次（stale 计数达上限永久禁用）
    if (response.status === 400) {
      const staleBody = await response.clone().text().catch(() => '');
      if (isStalePreviousResponseError(new Error(staleBody)) && payload.previous_response_id) {
        // info 账号可能已在请求期间切换，按当前账号记录失效（避免污染上一账号）
        const staleChainState = activeChainState();
        registerChainStaleFailure(staleChainState);
        aiLogger.warn(
          `[ResponsesModel/${config.provider}] 链式续接失效，断链全量重放: staleFailures=${staleChainState.staleFailures}, disabled=${staleChainState.disabled}`,
        );
        const replay = { ...payload };
        delete replay.previous_response_id;
        if (Array.isArray(rawInput)) {
          replay.input = rawInput;
        }
        response = await post(replay);
        return response;
      }
      // info 加密推理拒绝：整轮剔除密文重试一次；重试后仍失败则原样返回由上层分类
      const refusalBody = await response.clone().text().catch(() => '');
      const fullInput = Array.isArray(rawInput) ? rawInput : payload.input;
      const refusalDecision = resolveEncryptedReasoningRetryDecision({
        error: new Error(refusalBody),
        input: fullInput,
      });
      if (refusalDecision.retry) {
        const rememberedBlobs = staleRegistry.remember(fullInput);
        const stripped = stripEncryptedReasoningFromInput(fullInput);
        aiLogger.warn(
          `[ResponsesModel/${config.provider}] 服务端拒绝既有加密推理，剔除 ${stripped.droppedCount} 项后重试（登记 ${rememberedBlobs} 项）`,
        );
        const replay: Record<string, unknown> = { ...payload, input: stripped.input };
        // info 拒绝重试以全量输入为准，断链避免引用旧响应前缀
        delete replay.previous_response_id;
        payload = replay;
        response = await post(payload);
        return response;
      }
      if (refusalDecision.reason === 'no-encrypted-replay') {
        aiLogger.info(
          `[ResponsesModel/${config.provider}] 加密推理拒绝不可重试：请求未回放密文`,
        );
      }
    }
    // info 仅请求级 400 参与降级（429/5xx/401 走外层重试与 Key 轮转）
    if (response.status !== 400) {
      return response;
    }
    const errorBody = await response.text().catch(() => '');
    // info 首次踩坑：确定降级动作并记忆（值降级 / 模板 kwarg 拼写剥离）
    const decision = resolveReasoningEffortFallbackDecision(payload, errorBody);
    if (!decision) {
      // info 非 reasoning 拒绝或已是最低档：原样抛出（无可降级）
      throw buildModelHttpError(label, config, isStream ? 'doStream' : 'doGenerate', response, errorBody);
    }
    rememberReasoningEffortFallback(effortFallbackState, effortModelKey, decision.fallback);
    aiLogger.warn(
      `[ResponsesModel/${config.provider}] reasoning_effort 被拒，降级重试: ${decision.templateKwargRejected ? 'chat_template_kwargs 剥离' : `${decision.currentEffort || '<none>'} → ${String(decision.fallback)}`}`,
    );
    payload = buildReasoningEffortRetryBody(payload, decision.fallback);
    response = await post(payload);
    return response;
  };

  // info 链式续接的 input 计数（doGenerate/doStream 内组装后暂存，成功回写链头用）
  const chainInputCountRef = { current: 0 };

  // info 链头更新（响应成功后调用）：记录响应 id 与 input 计数供下轮增量判定
  const recordChainSuccess = (responseId: string | undefined): void => {
    // info 响应归属当前实际账号，成功后写入该账号的独立链状态
    const currentChainState = activeChainState();
    if (responseId && !currentChainState.disabled) {
      updateChainAfterSuccess(
        currentChainState,
        responseId,
        chainInputCountRef.current,
        0,
      );
    }
  };

  // info 流断恢复：按响应 id 轮询非流结果（completed 才注入恢复事件；失败原样抛出）
  const recoverPolledResponse = async (polledId: string): Promise<LanguageModelV3StreamPart[]> => {
    const pollResponse = await fetchFn(`${cleanBaseUrl}/responses/${polledId}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        ...(config.headers ?? {}),
      },
    });
    if (!pollResponse.ok) {
      throw new Error(`轮询响应失败: status=${pollResponse.status}`);
    }
    const polledBody = (await pollResponse.json()) as PolledResponsesResult;
    const parsed = parsePolledResponse(polledBody);
    if (!parsed) {
      throw new Error(`轮询结果不可恢复: status=${polledBody.status ?? '<unknown>'}`);
    }
    const parts: LanguageModelV3StreamPart[] = [];
    if (parsed.text) {
      parts.push({ type: 'text-start', id: 'recovered' } as unknown as LanguageModelV3StreamPart);
      parts.push({
        type: 'text-delta',
        id: 'recovered',
        delta: parsed.text,
      } as unknown as LanguageModelV3StreamPart);
      parts.push({ type: 'text-end', id: 'recovered' } as unknown as LanguageModelV3StreamPart);
    }
    // info 恢复事件携带 usage（去重层保证只落一次）
    const polledUsage = parsed.usage;
    parts.push({
      type: 'finish',
      finishReason: { unified: 'stop', raw: parsed.finishReason },
      usage: {
        inputTokens: {
          total: polledUsage?.input_tokens,
          noCache: polledUsage?.input_tokens,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: polledUsage?.output_tokens,
          text: polledUsage?.output_tokens,
          reasoning: undefined,
        },
        raw: polledUsage as unknown as JSONObject,
      },
    } as unknown as LanguageModelV3StreamPart);
    return parts;
  };

  return {
    specificationVersion: 'v3',
    provider: config.provider,
    modelId: config.modelId,
    supportedUrls: {},

    async doGenerate(options: LanguageModelV3CallOptions) {
      const body = buildResponsesBody(config.modelId, options, false, config.provider, config.baseUrl, config.credentialRedaction, false, config.capabilities);

      aiLogger.info(
        `[ResponsesModel/${config.provider}] doGenerate url=${responsesUrl}, bodyKeys=[${Object.keys(body).join(', ')}]`,
      );

      // info 建连阶段带传输重试（429/5xx/网络异常指数退避；流开始后不重试）+ 推理力度降级
      const response = await postResponsesWithEffortFallback(
        body,
        false,
        options.abortSignal,
        `ResponsesModel/${config.provider}`,
      );

      const responseHeaders: SharedV3Headers = Object.fromEntries(
        response.headers.entries(),
      );

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        aiLogger.error(
          `[ResponsesModel/${config.provider}] doGenerate failed: status=${response.status}, body=${errorBody.substring(0, 500)}`,
        );
        // info P0-A: 抛错让外层 retryAsync + Key 轮转接管
        // info 此前吞错返回空结果，导致 429/5xx/401 重试完全失效且失败 Key 被误标健康
        throw buildModelHttpError('ResponsesModel', config, 'doGenerate', response, errorBody);
      }

      const data = (await response.json()) as ResponsesGenerateData;
      const parsed = parseNonStreamingResponse(data);
      // info OpenRouter 空完成探针：无可见输出且无计费推理时回查 generation 元数据
      const probeSummary = summarizeOpenRouterContent(parsed.content);
      const sawReasoningItem = (data.output ?? []).some(
        (item) => item.type === 'reasoning' || item.type === 'thinking',
      );
      const responseId = data.id;
      if (
        openRouterProbeBase &&
        responseId &&
        shouldProbeOpenRouterGeneration({
          isOpenRouterHost: true,
          finishReason: parsed.finishReason.unified,
          hasVisibleOutput: probeSummary.hasVisibleOutput,
          sawReasoning: probeSummary.sawReasoning || sawReasoningItem,
          responseId,
          reasoningTokens: parsed.usage.outputTokens.reasoning,
        })
      ) {
        const failure = await probeOpenRouterGeneration({
          context: { ...openRouterProbeBase, signal: options.abortSignal },
          responseId,
          outputTokens: parsed.usage.outputTokens.total,
          reasoningTokens: parsed.usage.outputTokens.reasoning,
        });
        if (failure) {
          throw new Error(failure);
        }
      }
      // info 链头更新：非流响应直接拿到响应 id，供下轮增量续接
      recordChainSuccess(data.id);

      return {
        ...parsed,
        warnings: [],
        request: { body },
        response: {
          id: data.id,
          modelId: data.model,
          headers: responseHeaders,
          body: data,
        },
      };
    },

    async doStream(options: LanguageModelV3CallOptions) {
      const body = buildResponsesBody(config.modelId, options, true, config.provider, config.baseUrl, config.credentialRedaction, false, config.capabilities);

      aiLogger.info(
        `[ResponsesModel/${config.provider}] doStream url=${responsesUrl}, bodyKeys=[${Object.keys(body).join(', ')}]`,
      );

      // info 工具清单仅记录数量：不再逐轮 stringify 全量 schema（大工具集重复序列化耗 CPU）
      if (Array.isArray(body.tools) && body.tools.length > 0) {
        aiLogger.info(
          `[ResponsesModel/${config.provider}] tools=${body.tools.length}`,
        );
      }

      // info WebSocket 传输（opt-in）：优先 wss；建连/首帧失败时回退同请求 HTTP+SSE
      const wsConfig = resolveResponsesWebSocketConfig({
        overrides: config.transportOverrides?.responsesWebSocket,
      });
      if (wsConfig.enabled) {
        // info 默认会话的系统/PAC 代理只能由 Electron 主进程解析；worker/非 Electron 返回 false
        const systemProxyActive = await detectElectronSessionProxyActive(responsesUrl);
        // info 代理与 trace 只有 fetch 链路实现：命中时不启用 WS，避免绕过代理/观测
        const eligibility = resolveResponsesWebSocketEligibility({
          proxyUrl: config.proxyUrl,
          traceEnabled: Boolean(config.traceContext) && isTracePreferenceEnabled(),
          systemProxyActive,
        });
        if (eligibility.eligible) {
          // info 与 fetch 同源：鉴权选择、provider 文件引用改写、鉴权指纹（连接池隔离）
          const prepared = prepareResponsesWebSocketRequest({
            provider: config.provider,
            url: responsesUrl,
            apiKey: config.apiKey,
            apiKeys: config.apiKeys,
            baseHeaders: buildRequestHeaders(config, true),
            buildBody: () => buildWebSocketPayload(body),
            rotation: {
              onAccountSwitch: handleAccountSwitch,
              // info 真实当前账户：B 冷却回切主 Key 时也要触发切换（不再用主 Key 猜 from）
              currentAccountKey: () => activeAccountKey,
              ...(config.rotationReclaimPrimaryKey === true ? { reclaimPrimaryKey: true } : {}),
            },
          });
          const wsStream = streamResponsesWebSocketTurn({
            url: prepared.url,
            provider: config.provider,
            modelId: config.modelId,
            sessionId: config.sessionAffinityId,
            headers: prepared.headers,
            authFingerprint: prepared.authFingerprint,
            payload: prepared.payload,
            pool: getResponsesWebSocketPool(buildResponsesWebSocketPoolOptions(wsConfig)),
            signal: options.abortSignal,
            fallbackEnabled: wsConfig.fallbackEnabled,
            fallback: () =>
              postResponsesWithEffortFallback(
                body,
                true,
                options.abortSignal,
                `ResponsesModel/${config.provider}`,
              ),
            buildHttpError: (fallbackResponse, errorBody) =>
              buildModelHttpError('ResponsesModel', config, 'doStream', fallbackResponse, errorBody),
            // info WS 内链失效同样登记 stale 计数，达上限后下次强制全量重放
            onTerminalFrame: (frame) => {
              if (frame.type === 'response.failed' && isStaleResponsesFrame(frame)) {
                registerChainStaleFailure(activeChainState());
              }
            },
            // info 首轮 reasoning_effort 被拒：降级请求体后重试一次（与 fetch 同一决策）
            planReasoningEffortRetry: (wirePayload, errorText) => {
              const decision = resolveReasoningEffortFallbackDecision(wirePayload, errorText);
              if (!decision) {
                return null;
              }
              return {
                payload: buildReasoningEffortRetryBody(wirePayload, decision.fallback),
                commit: () => {
                  rememberReasoningEffortFallback(
                    effortFallbackState,
                    effortModelKey,
                    decision.fallback,
                  );
                  aiLogger.warn(
                    `[ResponsesModel/${config.provider}] WS reasoning_effort 被拒，降级重试: ${decision.templateKwargRejected ? 'chat_template_kwargs 剥离' : `${decision.currentEffort || '<none>'} → ${String(decision.fallback)}`}`,
                  );
                },
              };
            },
            onAuthFailure: () => prepared.markFailure(),
            onOpenSuccess: () => prepared.markSuccess(),
          });
          // info 与 SSE 路径同源：思考泄漏投影 + 响应 id 捕获 + 流断轮询恢复
          const healedWsStream = chainLikeOfficialEndpointRef.current
            ? wsStream
            : projectLeakedThinking(wsStream);
          const wsStreamWithChain = captureResponseIdForChain(
            healedWsStream,
            (id) => recordChainSuccess(id),
            recoverPolledResponse,
          );
          const wsStreamWithProbe = openRouterProbeBase
            ? withOpenRouterGenerationProbe(wsStreamWithChain, {
                ...openRouterProbeBase,
                signal: options.abortSignal,
              })
            : wsStreamWithChain;
          return {
            stream: asyncIterableToStream(wsStreamWithProbe),
            request: { body },
            response: { headers: {} },
          };
        }
        aiLogger.info(
          `[ResponsesModel/${config.provider}] WebSocket 跳过（${eligibility.reason}），使用 HTTP+SSE`,
        );
      }

      // info 建连阶段带传输重试（429/5xx/网络异常指数退避；流开始后不重试）+ 推理力度降级
      const response = await postResponsesWithEffortFallback(
        body,
        true,
        options.abortSignal,
        `ResponsesModel/${config.provider}`,
      );

      const responseHeaders: SharedV3Headers = Object.fromEntries(
        response.headers.entries(),
      );

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        aiLogger.error(
          `[ResponsesModel/${config.provider}] doStream failed: status=${response.status}, body=${errorBody.substring(0, 500)}`,
        );
        // info P0-A: 抛错让外层 retryAsync + Key 轮转接管
        // info 此前直接解析错误响应（SSE 空流），错误被静默吞掉导致流式重试完全失效
        throw buildModelHttpError('ResponsesModel', config, 'doStream', response, errorBody);
      }

      // info 链头更新：流式响应 id 从 SSE 流内捕获（response.created 事件首个 id 写入）
      // info 思考泄漏自愈：非官方端点包投影层（官方结构化 thinking 不泄漏，防误伤合法围栏文本）
      const sseStream = parseResponsesSseStream(response);
      const healedStream = chainLikeOfficialEndpointRef.current
        ? sseStream
        : projectLeakedThinking(sseStream);
      const streamWithChainUpdate = captureResponseIdForChain(
        healedStream,
        (id) => recordChainSuccess(id),
        // info 流断恢复：按响应 id 轮询非流结果（completed 才注入恢复事件）
        recoverPolledResponse,
      );

      // info 流内拒绝既有密文（尚未产生输出）：重建无密文请求并重开一次
      const replayInput = body.input;
      const streamWithEncryptedRetry = inputReplaysEncryptedReasoning(replayInput)
        ? withEncryptedReasoningStreamRetry({
            stream: streamWithChainUpdate,
            replayInput,
            aborted: () => options.abortSignal?.aborted === true,
            onRefused: () => {
              staleRegistryFor(config.provider).remember(replayInput);
            },
            repost: async () => {
              const retryBody = buildResponsesBody(
                config.modelId,
                options,
                true,
                config.provider,
                config.baseUrl,
                config.credentialRedaction,
                false,
                config.capabilities,
                true,
              );
              const retryResponse = await postResponsesWithEffortFallback(
                retryBody,
                true,
                options.abortSignal,
                `ResponsesModel/${config.provider}`,
              );
              if (!retryResponse.ok) {
                const retryErrorBody = await retryResponse.text().catch(() => '');
                throw buildModelHttpError(
                  'ResponsesModel',
                  config,
                  'doStream',
                  retryResponse,
                  retryErrorBody,
                );
              }
              const retrySse = parseResponsesSseStream(retryResponse);
              return chainLikeOfficialEndpointRef.current
                ? retrySse
                : projectLeakedThinking(retrySse);
            },
          })
        : streamWithChainUpdate;

      const streamWithProbe = openRouterProbeBase
        ? withOpenRouterGenerationProbe(streamWithEncryptedRetry, {
            ...openRouterProbeBase,
            signal: options.abortSignal,
          })
        : streamWithEncryptedRetry;

      return {
        stream: asyncIterableToStream(streamWithProbe),
        request: { body },
        response: {
          headers: responseHeaders,
        },
      };
    },
  };
}
