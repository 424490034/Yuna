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
import { buildChatCompletionsBody } from './nativeRequestBody';
import { parseSseStream } from './nativeSseParser';
import { resetRegisteredAccountScopedState } from './providerSessionStateCore';
import { aiLogger } from '../../logger';
import type { AiRuntimeProviderCompatContext } from '../compat/providerCompatTypes';
import { AiRuntimeError, type ModelCapabilities, type ProviderRetry } from './types';
// info 网关耗尽上游凭证判定：该类 502 不做传输重试与调用层重试
import {
  GATEWAY_CREDENTIALS_EXHAUSTED_CODE,
  isGatewayCredentialsExhaustedBody,
} from './gatewayExhaustionCore';
// info in-band 方言解析（supportsTools=false 时按厂商/模型解析历史编码方言）
import { resolveDialectIdForModel, type DialectId } from './dialect/types';
import {
  prepareRuntimeExtraParams,
  resolveRuntimeThinkingProfile,
  wrapRuntimeRequestBody,
  wrapRuntimeStream,
} from '../compat/providerCompatRuntime';
// info 字段兼容轴：端点不支持 reasoning 参数时省略 reasoning_effort
import {
  resolveThinkingRequestPatch,
  shouldOmitReasoningEffort,
} from '../compat/requestCompatPolicyCore';
// info 关思考探测接线：dialect 未验证且关思考时门控探测，否则仅消费双向能力缓存
import {
  prepareThinkingOffCapability,
  withLearnedThinkingDisableMode,
} from './thinkingOffWiringCore';
import {
  buildOffProbeBody,
  parseOffProbeResult,
} from './ompThinkingOffProbeRequest';
import type { OmpThinkingOffRunner } from '../../aiHelper/ai/provider/omp/thinkingOffProbe';
import type { ThinkingPresenceCapabilities } from './modelCapabilities';
import {
  createHttpTraceFetch,
  customFetch,
  isTracePreferenceEnabled,
} from '../observability';
import { systemProxyFetch } from '../observability/customFetch';
import { resolveProxyFetch } from './proxyFetch';
// info provider 并发闸门（缺省上限生效，环境变量可覆盖；排队期支持取消）
import {
  DEFAULT_PROVIDER_CONCURRENCY_LIMIT,
  readProviderConcurrencyLimit,
  withProviderConcurrencyFetch,
} from '../ide/chat/providerConcurrencyCore';
// info 鉴权池轮转（凭据失败时切换同端点兄弟账户）
import {
  withAuthKeyRotation,
  type AuthRotationOptions,
} from './authRotationFetch';
import {
  fetchWithHeadersTimeout,
  isAbortLikeError,
  isReplayableRequestBody,
  parseTransportMaxAttempts,
} from './llmTransportCore';
// info 429 零额度响应头：套餐级额度墙，跳过建连重试并写入错误消息
import { getZeroRateLimitHeader } from './fetchRetryQuotaCore';
import { formatZeroAllowanceNotice } from './llmErrorClassifyCore';
import { summarizeHtmlErrorBody } from './htmlBodyCore';
import { applyRetryTemperatureJitter } from './retryTemperatureJitter';
import { dumpWireRequest } from '../ide/chat/prefixDumpCore';
// info 请求体压缩（能力位声明 + provider 自身端点驱动，代理拒绝自动未压缩重发）
import { wrapFetchForRequestCompression } from './requestCompressionFetch';
// info provider 原生文件占位 URL → 请求体原生 file_id 改写（无占位时零改动直通）
import { createProviderFileReferenceFetch } from './providerFileReferenceCore';
// info LLM 连接预热（模型就绪后后台探活，复用连接池跳过建连握手）
import { prewarmConnectionInBackground } from './connectionPrewarmCore';

// info HTTP 请求 trace 上下文（用于在 native model 中包装 fetch 生成 http.request span）
// info topicId: 会话 ID — span 归属的会话
// info modelName: 模型名 — 标识本次请求的模型
// info 此类型为 nativeLanguageModel 与 nativeResponsesLanguageModel 共享
export interface NativeModelTraceContext {
  topicId?: string;
  modelName?: string;
}

export interface NativeLanguageModelConfig {
  modelId: string;
  apiKey: string;
  // info 鉴权池候选 Key（同端点兄弟账户；缺省单 Key）
  apiKeys?: readonly string[];
  // info 主 Key 回收开关（opt-in，默认关）：开启后轮转出去的流量在主 Key 排名胜出时回切
  rotationReclaimPrimaryKey?: boolean;
  baseUrl: string;
  headers?: Record<string, string>;
  provider: string;
  reasoningEffort?: string;
  compatContext?: AiRuntimeProviderCompatContext;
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
  // info 流式请求是否携带 stream_options.include_usage（缺省 true，行为不变）
  streamIncludeUsage?: boolean;
  // info 出站凭证脱敏开关（缺省关闭）
  credentialRedaction?: boolean;
  // info 观察传输层自行发起的重试（在退避等待前回调；诊断用）
  onProviderRetry?: (retry: ProviderRetry) => void;
}

// info 传输重试观察者（诊断用，回调异常被忽略）
export interface TransportRetryObserver {
  // info 重试前回调
  onProviderRetry?: (retry: ProviderRetry) => void;
}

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

// info P0-A: 判断 HTTP 状态码是否可重试 — 429/408/5xx 可重试
// info 401/403 判定为 Key 无效或配额耗尽，同样可重试以触发外层 ApiKeyRotator 轮转
function isRetryableHttpStatus(status: number): boolean {
  return (
    status === 429 ||
    status === 408 ||
    status >= 500 ||
    status === 401 ||
    status === 403
  );
}

// info Retry-After 独立上限（毫秒）：异常网关可能下发超大退避值（如 3600s），
// info 不设上限会让传输重试挂等 1 小时；与 TRANSPORT_BACKOFF_CAP_MS（正常退避上限）独立口径
const RETRY_AFTER_MAX_MS = 60_000;

// info 解析 Retry-After 响应头为毫秒（仅支持秒数形式；结果钳到 60s 上限；解析失败返回 undefined）
function parseRetryAfterMs(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, RETRY_AFTER_MAX_MS);
  }
  return undefined;
}

/** 可中止的退避 sleep（abort 已触发或期间触发时立即抛 AbortError，避免中止后仍排队重试） */
function sleepBackoff(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

// info 429/409/408/5xx 为可退避重试状态（409 ）；401/403 不退避（直接返回响应交上层抛错触发 Key 轮转）
function isRetryableBackoffStatus(status: number): boolean {
  return (
    status === 429 ||
    status === 409 ||
    status === 408 ||
    (status >= 500 && status <= 599)
  );
}

// info 截取失败首行作为原因摘要（最多 200 字符）
function retryReason(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const line = text.trim().split(/\r?\n/, 1)[0]?.trim();
  return line ? line.slice(0, 200) : undefined;
}

// info 通知传输重试观察者（诊断用，回调异常不影响重试）
function notifyProviderRetry(
  observer: TransportRetryObserver | undefined,
  retry: ProviderRetry,
): void {
  const callback = observer?.onProviderRetry;
  if (!callback) return;
  try {
    callback(retry);
  } catch {
    /* 观察者异常静默 */
  }
}

/** 传输重试耗尽标记：最后一次可重试响应（响应对象未冻结，按对象身份跨函数传递） */
const transportExhaustedResponses = new WeakSet<Response>();

/** 判定响应是否为「传输重试已耗尽」的最后一个可重试响应 */
export function isTransportRetryExhaustedResponse(response: Response): boolean {
  return transportExhaustedResponses.has(response);
}

/**
 * 建连阶段传输重试（SDK/原生请求不自带可重试语义时由本层兜底）
 * 网络异常反转默认：fetch reject = 响应未受理，字节级重放不重复任何产出 → 一律有界重试
 * （不再枚举错误形态——报错形态五花八门，枚举永远漏网；确定性失败仅多付出有界退避，换全部未知瞬态自愈），
 * 仅豁免中止（用户取消/看门狗终止）；429/408/5xx 响应仍按状态退避重试（Retry-After 优先），尝试次数走
 * YUNA_LLM_TRANSPORT_MAX_ATTEMPTS（缺省 3）；拿到 ok 响应（流已开始）后不再重试；
 * 流式 body（ReadableStream）仅能消费一次 → 降级单次尝试
 * nativeLanguageModel 与 nativeResponsesLanguageModel 共享
 */
export async function fetchWithTransportRetry(
  label: string,
  url: string,
  init: RequestInit,
  fetchFn: FetchFunction,
  observer?: TransportRetryObserver,
): Promise<Response> {
  const maxAttempts = parseTransportMaxAttempts();
  // info 请求体可重放预判：流式 body 重放必然二次失败并掩盖原始错误 → 单次尝试
  const effectiveMaxAttempts = isReplayableRequestBody(init.body) ? maxAttempts : 1;
  const signal = init.signal ?? undefined;
  // info wire 层字节证明（Phase 2 缓存诊断）：真实 HTTP body hash + 全文落盘，
  // 关闭 AI SDK 序列化层的最后不确定性（与前缀快照同开关，未启用零开销）
  void dumpWireRequest({
    label,
    url,
    attempt: 1,
    body: typeof init.body === 'string' ? init.body : init.body instanceof Uint8Array ? init.body : undefined,
  }).catch(() => undefined);
  for (let attempt = 1; attempt <= effectiveMaxAttempts; attempt++) {
    const isLast = attempt >= effectiveMaxAttempts;
    if (attempt > 1) {
      // info 重试轮次温度抖动（借鉴 IDE Harmony 重试 temperature+0.05 思路）：打破同请求确定性复现；
      // init 每次调用新建且重试发生在建连阶段，就地改写 body 安全
      applyRetryTemperatureJitter(url, init, attempt);
    }
    try {
      // info 响应头超时注入：防建连黑洞/响应头等待永久挂起，
      // info fetch resolve 后超时即解除，body 流不受影响；超时错误含 timeout 关键词走可重试判定
      const response = await fetchWithHeadersTimeout(fetchFn, url, init);
      // info 429 零额度：套餐对该模型无任何配额，等待窗口不会恢复 → 建连阶段直接返回
      const zeroAllowanceHeader =
        response.status === 429 ? getZeroRateLimitHeader(response.headers) : undefined;
      if (zeroAllowanceHeader) {
        aiLogger.warn(
          `[${label}] 429 零额度（${zeroAllowanceHeader}: 0），跳过传输重试并快速失败`,
        );
        return response;
      }
      // info 网关耗尽上游凭证（502）：网关密钥变更前重试必然失败，直接返回交调用层快速失败
      if (response.status === 502) {
        const exhaustedBody = await response.clone().text().catch(() => '');
        if (isGatewayCredentialsExhaustedBody(exhaustedBody)) {
          aiLogger.warn(`[${label}] 网关上游凭证耗尽（502），跳过传输重试并快速失败`);
          return response;
        }
      }
      if (response.ok || !isRetryableBackoffStatus(response.status)) {
        return response;
      }
      // info 最后一次仍为可重试状态：打耗尽标记（供 buildModelHttpError 写稳定 token）
      if (isLast) {
        transportExhaustedResponses.add(response);
        return response;
      }
      const retryAfter = parseRetryAfterMs(response.headers);
      const backoff =
        retryAfter ?? Math.min(8000, 400 * 2 ** (attempt - 1)) + Math.random() * 250;
      aiLogger.warn(
        `[${label}] 传输重试 ${attempt}/${effectiveMaxAttempts}: status=${response.status}, backoff=${Math.round(backoff)}ms`,
      );
      const errorText = await response.text().catch(() => '');
      const reason = retryReason(errorText);
      notifyProviderRetry(observer, {
        at: Date.now(),
        attempt,
        maxAttempts: effectiveMaxAttempts,
        status: response.status,
        ...(reason ? { reason } : {}),
        delayMs: Math.round(backoff),
      });
      await sleepBackoff(backoff, signal);
    } catch (err) {
      // info 反转默认：建连阶段 reject 一律有界重试（响应未受理，重放安全），
      // 仅豁免中止（用户取消/看门狗终止，重试违背中止语义）
      if (isLast || signal?.aborted || isAbortLikeError(err)) {
        throw err;
      }
      const backoff = Math.min(8000, 400 * 2 ** (attempt - 1)) + Math.random() * 250;
      const reason = retryReason(err instanceof Error ? err.message : String(err));
      aiLogger.warn(
        `[${label}] 传输重试 ${attempt}/${effectiveMaxAttempts}: ${err instanceof Error ? err.message : String(err)}, backoff=${Math.round(backoff)}ms`,
      );
      notifyProviderRetry(observer, {
        at: Date.now(),
        attempt,
        maxAttempts: effectiveMaxAttempts,
        ...(reason ? { reason } : {}),
        delayMs: Math.round(backoff),
      });
      await sleepBackoff(backoff, signal);
    }
  }
  // 不可达（循环内 isLast 分支必返回/抛出）；类型兜底
  throw new AiRuntimeError(
    'transport_retry_exhausted',
    `${label}: transport retry exhausted`,
    undefined,
    false,
    599,
  );
}

// info P0-A: 构建模型调用失败的 AiRuntimeError — 不再吞错返回空结果
// info 401/403/429 时在消息中携带配额关键词，外层 isApiKeyQuotaError 据此触发 Key 轮转
// info nativeResponsesLanguageModel 复用本函数（label 传入 'ResponsesModel' 区分日志前缀）
export function buildModelHttpError(
  label: string,
  config: NativeLanguageModelConfig,
  method: 'doGenerate' | 'doStream',
  response: Response,
  errorBody: string,
): AiRuntimeError {
  const status = response.status;
  // info 429 零额度：套餐级额度墙不可等待，标记不可重试并把响应头写入消息
  const zeroAllowanceHeader =
    status === 429 ? getZeroRateLimitHeader(response.headers) : undefined;
  // info HTML 错误页（云厂商 520-524 等）压成单行摘要，避免原样暴露大段标签
  const displayBody =
    summarizeHtmlErrorBody(errorBody, status, response.headers.get('content-type')) ?? errorBody;
  // info 网关耗尽上游凭证属持久性失败：不进入调用层重试
  const gatewayExhausted =
    status === 502 && isGatewayCredentialsExhaustedBody(errorBody);
  const retryable =
    !gatewayExhausted && zeroAllowanceHeader === undefined && isRetryableHttpStatus(status);
  const quotaHint =
    status === 401 || status === 403 || status === 429
      ? ' (api key invalid or quota exceeded)'
      : '';
  const zeroAllowanceNotice = zeroAllowanceHeader
    ? ` ${formatZeroAllowanceNotice(zeroAllowanceHeader)}`
    : '';
  // info 耗尽凭证标识可能落在响应体截断位之后：显式附加，供上层分类稳定识别
  const gatewayExhaustedNotice = gatewayExhausted
    ? ` gateway=${GATEWAY_CREDENTIALS_EXHAUSTED_CODE}`
    : '';
  // info 传输重试耗尽：在 detail 写稳定 token，跨错误边界仍可识别（retryable 保持 true 交回退链）
  const transportExhaustedNotice = isTransportRetryExhaustedResponse(response)
    ? ' transport_retry_exhausted'
    : '';
  return new AiRuntimeError(
    `native_http_${status}`,
    `[${label}/${config.provider}] ${method} failed: HTTP ${status}${quotaHint}: ${displayBody.substring(0, 200)}${zeroAllowanceNotice}${gatewayExhaustedNotice}`,
    `${displayBody.substring(0, 500)}${zeroAllowanceNotice}${gatewayExhaustedNotice}${transportExhaustedNotice}`,
    retryable,
    status,
    parseRetryAfterMs(response.headers),
  );
}

function mapFinishReason(
  raw: string | null | undefined,
): LanguageModelV3FinishReason {
  switch (raw) {
    case 'stop':
      return { unified: 'stop', raw };
    case 'length':
      return { unified: 'length', raw };
    case 'content_filter':
      return { unified: 'content-filter', raw };
    case 'tool_calls':
      return { unified: 'tool-calls', raw };
    case 'error':
      return { unified: 'error', raw };
    default:
      return { unified: 'other', raw: raw ?? undefined };
  }
}

function buildUsage(data: Record<string, unknown>): LanguageModelV3Usage {
  const usage = (data.usage ?? {}) as {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    // info OpenAI 兼容 prompt_tokens_details.cached_tokens、completion_tokens_details.reasoning_tokens、
    // info DeepSeek prompt_cache_hit_tokens
    prompt_tokens_details?: { cached_tokens?: number };
    completion_tokens_details?: { reasoning_tokens?: number };
    prompt_cache_hit_tokens?: number;
    // info 缓存写入（Anthropic cache_creation / 兼容 cache_write）
    cache_creation_input_tokens?: number;
    cache_write_input_tokens?: number;
    // info xAI 语音（stt/tts）按音频时长计费：顶层 seconds 原样保留在 usage.raw
    seconds?: number;
  };

  const cacheRead =
    usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens;
  const cacheWrite =
    usage.cache_creation_input_tokens ?? usage.cache_write_input_tokens;
  const reasoning = usage.completion_tokens_details?.reasoning_tokens;

  return {
    inputTokens: {
      total: usage.prompt_tokens,
      noCache:
        usage.prompt_tokens !== undefined
          ? Math.max(
              0,
              usage.prompt_tokens - (cacheRead ?? 0) - (cacheWrite ?? 0),
            )
          : usage.prompt_tokens,
      cacheRead,
      cacheWrite,
    },
    outputTokens: {
      total: usage.completion_tokens,
      text:
        reasoning !== undefined && usage.completion_tokens !== undefined
          ? Math.max(0, usage.completion_tokens - reasoning)
          : usage.completion_tokens,
      reasoning,
    },
    raw: usage as unknown as JSONObject,
  };
}

function parseNonStreamingResponse(data: Record<string, unknown>): {
  content: Array<LanguageModelV3Content>;
  finishReason: LanguageModelV3FinishReason;
  usage: LanguageModelV3Usage;
} {
  const content: Array<LanguageModelV3Content> = [];
  const choices = (data.choices ?? []) as Array<Record<string, unknown>>;

  for (const choice of choices) {
    const message = (choice.message ?? {}) as Record<string, unknown>;

    if (typeof message.content === 'string' && message.content.length > 0) {
      content.push({
        type: 'text',
        text: message.content,
      });
    }

    if (
      typeof message.reasoning_content === 'string' &&
      message.reasoning_content.length > 0
    ) {
      content.push({
        type: 'reasoning',
        text: message.reasoning_content,
      });
    }

    const toolCalls = (message.tool_calls ?? []) as Array<
      Record<string, unknown>
    >;
    for (const toolCall of toolCalls) {
      const fn = (toolCall.function ?? {}) as Record<string, unknown>;
      content.push({
        type: 'tool-call',
        toolCallId: String(toolCall.id ?? ''),
        toolName: String(fn.name ?? ''),
        input:
          typeof fn.arguments === 'string'
            ? fn.arguments
            : JSON.stringify(fn.arguments ?? {}),
      });
    }
  }

  const rawFinishReason = choices[0]?.finish_reason as
    | string
    | null
    | undefined;

  return {
    content,
    finishReason: mapFinishReason(rawFinishReason),
    usage: buildUsage(data),
  };
}

// info 模型特定 body 清洗（采用 page-agent modelPatch）
// info DeepSeek: thinking mode 不支持任何 tool_choice，必须从 body 中完全移除
// info Grok: 不支持 tool_choice，必须移除
function sanitizeBodyForModel(
  body: Record<string, unknown>,
  modelId: string,
): void {
  const normalizedModelId = modelId
    .toLowerCase()
    .split('/')
    .pop()!
    .replace(/[_.]/g, '');
  if (
    normalizedModelId.startsWith('deepseek') ||
    normalizedModelId.startsWith('grok')
  ) {
    delete body.tool_choice;
  }
}

function buildRequestHeaders(
  config: NativeLanguageModelConfig,
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
    ...config.headers,
  };
}

// info 请求头诊断串（失败日志用）：仅输出头名与 opencode 指纹值，规避 Authorization 等敏感值外泄
function describeRequestHeadersForLog(
  modelId: string,
  headers: Record<string, string>,
): string {
  const names = Object.keys(headers).join(',');
  const opencode = [
    'x-opencode-session',
    'x-opencode-request',
    'x-opencode-client',
    'x-opencode-project',
  ]
    .filter((name) => headers[name] !== undefined)
    .map((name) => `${name}=${headers[name]}`)
    .join(',');
  return `model=${modelId}, headerNames=[${names}], opencode=[${opencode || 'none'}]`;
}

// info 请求体诊断串（失败日志用）：消息角色/内容形态摘要 + 受限正文预览，定位上游 400 的具体消息
function describeRequestBodyForLog(body: Record<string, unknown>): string {
  const serialized = JSON.stringify(body);
  const messages = Array.isArray(body.messages)
    ? (body.messages as Array<Record<string, unknown>>)
    : [];
  const shape = messages
    .slice(0, 30)
    .map((message) => {
      const content = message.content;
      const kind =
        content === null
          ? 'null'
          : Array.isArray(content)
            ? `arr(${content.length})`
            : typeof content === 'string'
              ? `str(${content.length})`
              : String(typeof content);
      const toolCalls = Array.isArray(message.tool_calls)
        ? `,tc=${message.tool_calls.length}`
        : '';
      return `${String(message.role)}:${kind}${toolCalls}`;
    })
    .join('|');
  return `bodyBytes=${serialized.length}, msgs=[${shape}], bodyHead=${serialized.slice(0, 4000)}`;
}

// info 解析 fetch 实现 — 根据 traceContext 决定是否包装为 traced fetch
// info 返回值始终满足 FetchFunction 接口
// info 底层使用 customFetch（Electron net.fetch）走 Chromium 网络栈，复用 session 代理
// info traceContext 不存在 → base fetch（无 trace 开销，但仍走 Electron net）
// info traceContext 存在 + 偏好启用 → traced fetch（每个请求生成 http.request span）
// info traceContext 存在 + 偏好关闭 → base fetch（动态判断，避免初始化时锁定偏好状态）
// info proxyUrl 存在（专项 F）→ base fetch 切换为 per-provider 代理 fetch（内部惰性解析并缓存）
// info 此函数为 nativeLanguageModel 与 nativeResponsesLanguageModel 共享
export function resolveFetchFn(
  traceContext: NativeModelTraceContext | undefined,
  proxyUrl?: string,
  proxyNoProxy?: string[],
  providerId?: string,
  apiKeys?: readonly string[],
  rotation?: AuthRotationOptions,
  useSystemProxy?: boolean,
): FetchFunction {
  // info 无显式模型代理：默认直连（customFetch），用户开启跟随系统代理时改用默认会话 fetch
  const hasProxy = Boolean(proxyUrl?.trim());
  const directFetch = useSystemProxy ? systemProxyFetch : customFetch;
  // info per-provider 代理 fetch 惰性解析（Promise 缓存，重复请求零重建开销）；失败回退默认链路
  const proxyFetchPromise = hasProxy
    ? resolveProxyFetch(proxyUrl, proxyNoProxy)
    : null;
  const rawFetch = (hasProxy
    ? (async (input: RequestInfo | URL, init?: RequestInit) => {
        const proxyFetch = (await proxyFetchPromise) ?? directFetch;
        return proxyFetch(input, init);
      })
    : directFetch) as FetchFunction;
  // info 多凭据轮转：凭据失败时在同端点账户间切换（单 Key 时原样透传）
  const authFetch =
    providerId && apiKeys && apiKeys.length > 1
      ? (withAuthKeyRotation(providerId, apiKeys, rawFetch, rotation) as FetchFunction)
      : rawFetch;
  // info provider 并发闸门：缺省上限生效，环境变量可覆盖；排队期透传中止信号
  const baseFetch = providerId
    ? (withProviderConcurrencyFetch(
        providerId,
        authFetch,
        readProviderConcurrencyLimit(providerId) ?? DEFAULT_PROVIDER_CONCURRENCY_LIMIT,
      ) as FetchFunction)
    : authFetch;
  if (!traceContext) return baseFetch;

  // info 预构建 traced fetch — 内部已做错误兜底，不影响真实请求
  const tracedFetch = createHttpTraceFetch(baseFetch, {
    topicId: traceContext.topicId,
    modelName: traceContext.modelName,
  });

  // info 运行时根据 trace 偏好决定是否走 trace 路径
  // info 偏好由全局配置持久化，这里每次请求都检查，确保偏好关闭时零开销
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    return isTracePreferenceEnabled()
      ? tracedFetch(input, init)
      : baseFetch(input, init);
  }) as FetchFunction;
}

function resolveReasoningEffort(
  options: LanguageModelV3CallOptions,
  config: NativeLanguageModelConfig,
): string | undefined {
  const providerOptions = options.providerOptions as
    | Record<string, Record<string, unknown>>
    | undefined;
  const openaiOptions = providerOptions?.openai;
  const requestReasoning = openaiOptions?.reasoningEffort;

  const resolvedReasoning =
    typeof requestReasoning === 'string' && requestReasoning
      ? requestReasoning
      : config.reasoningEffort;

  if (!config.compatContext) {
    return resolvedReasoning;
  }

  return resolveRuntimeThinkingProfile({
    compatContext: config.compatContext,
    options,
    reasoningEffort: resolvedReasoning,
  });
}

/** 方言 thinking 请求体补丁：按能力位声明的方言写入开关载荷（未声明方言时原样返回） */
function applyThinkingRequestPatch(
  body: Record<string, unknown>,
  capabilities: ModelCapabilities | undefined,
  reasoningEffort: string | undefined,
): Record<string, unknown> {
  const patch = resolveThinkingRequestPatch({ capabilities, reasoningEffort });
  if (!patch) {
    return body;
  }
  const next = { ...body };
  if (patch.removeReasoningEffort) {
    delete next.reasoning_effort;
  }
  Object.assign(next, patch.fields);
  return next;
}

// info 读取请求选项里的强制关推理标记（外部 scratchpad / 内部摘要；缺省 false）
function readForceReasoningOff(options: LanguageModelV3CallOptions): boolean {
  const providerOptions = options.providerOptions as Record<string, unknown> | undefined;
  const openai = providerOptions?.openai;
  if (typeof openai !== 'object' || openai === null || Array.isArray(openai)) {
    return false;
  }
  return (openai as Record<string, unknown>).forceReasoningOff === true;
}

// info 关思考探测执行器：复用模型自身端点/鉴权头发一次极简关闭请求并读取推理是否仍起始
function createThinkingOffRunner(input: {
  config: NativeLanguageModelConfig;
  chatUrl: string;
  fetchFn: FetchFunction;
}): OmpThinkingOffRunner {
  const requestHeaders = buildRequestHeaders(input.config);
  return async ({ encoding }) => {
    try {
      const response = await fetchWithTransportRetry(
        `NativeModel/${input.config.provider}/off-probe`,
        input.chatUrl,
        {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(buildOffProbeBody(input.config.modelId, encoding)),
        },
        input.fetchFn,
      );
      const data: unknown = await response.json().catch(() => undefined);
      return parseOffProbeResult(response.status, data);
    } catch {
      // info 传输异常归为不确定，探测核心按未完成处理
      return { statusCode: undefined };
    }
  };
}

// info 请求期能力位：仅关思考方言未验证的模型参与探测/学习，其余原样返回（零行为变化）
async function resolveRequestCapabilities(input: {
  config: NativeLanguageModelConfig;
  reasoningEffort: string | undefined;
  forceReasoningOff: boolean;
  chatUrl: string;
  fetchFn: FetchFunction;
}): Promise<ModelCapabilities | undefined> {
  const caps = input.config.capabilities;
  if (!caps) {
    return caps;
  }
  const ladder = (caps as ThinkingPresenceCapabilities).thinkingLadder;
  // info 未声明关思考方言未验证：不介入，线上行为与历史逐位一致
  if (ladder?.dialectUnverified !== true) {
    return caps;
  }
  const api = input.config.compatContext?.apiProtocol ?? 'openai-completions';
  const cacheKey = [input.config.provider, api, input.config.baseUrl, input.config.modelId].join('|');
  const result = await prepareThinkingOffCapability({
    cacheKey,
    gate: {
      api,
      reasoning: caps.supportsReasoning !== false,
      dialectUnverified: true,
      disableReasoning: input.reasoningEffort === undefined,
      forceReasoningOff: input.forceReasoningOff,
    },
    runAttempt: createThinkingOffRunner({
      config: input.config,
      chatUrl: input.chatUrl,
      fetchFn: input.fetchFn,
    }),
  });
  return withLearnedThinkingDisableMode(caps, result.disableMode);
}

// info in-band 历史编码方言解析：仅无原生工具能力的模型启用（能力位声明驱动，其余路径零变化）
function resolveInlineHistoryDialect(config: NativeLanguageModelConfig): DialectId | undefined {
  if (config.capabilities?.supportsTools !== false) {
    return undefined;
  }
  return resolveDialectIdForModel(config.provider, config.modelId);
}

export function createNativeLanguageModel(
  config: NativeLanguageModelConfig,
): LanguageModelV3 {
  // info 1) 已含显式 API 路径（/chat/completions、/responses、/messages）→ 原样保留
  // info 2) 已含版本段（/v1、/v1beta、/2024-02-01 等）→ 直接拼 /chat/completions
  // info 3) 裸域名或无版本段 → 补 /v1 后再拼，避免请求打到网关 SPA 首页得到 200 + HTML 空流
  const trimmedBaseUrl = config.baseUrl.replace(/\/+$/, '');
  const hasExplicitApiPath =
    /\/(chat\/completions|responses|messages)(\/|$)/.test(trimmedBaseUrl);
  const hasVersionSegment =
    /\/v\d+([a-z.]*)?(\/|$)/.test(trimmedBaseUrl) ||
    /\/v\d{4}-\d{2}-\d{2}(\/|$)/.test(trimmedBaseUrl);
  const cleanBaseUrl =
    hasExplicitApiPath || hasVersionSegment
      ? trimmedBaseUrl
      : `${trimmedBaseUrl}/v1`;
  const chatUrl = `${cleanBaseUrl}/chat/completions`;

  // info 解析 fetch 实现 — 当 traceContext 存在时包装为 traced fetch
  // info 偏好关闭时回退到原生 fetch，避免任何 trace 开销
  // info 偏好启用且 traceContext 存在时，每个 HTTP 请求生成 http.request span
  // info proxyUrl 存在时切换为 per-provider 代理 fetch（专项 F）
  const fetchFn = resolveFetchFn(
    config.traceContext,
    config.proxyUrl,
    config.proxyNoProxy,
    config.provider,
    config.apiKeys,
    {
      onAccountSwitch: () => {
        // info 账号切换：清理该 provider 已注册的账号级状态，未注册时无副作用
        resetRegisteredAccountScopedState(config.provider);
      },
      // info 主 Key 回收（opt-in）：账户声明开启时传给轮转层，默认关零变化
      ...(config.rotationReclaimPrimaryKey === true
        ? { reclaimPrimaryKey: true }
        : {}),
    },
    // info 未配置模型代理时：用户开启跟随系统代理则走默认会话，否则强制直连
    config.useSystemProxy === true,
  );

  // info 请求体压缩包装：仅对声明压缩能力且命中 provider 自身端点的大请求体生效，
  // info 未声明时透传零变化；代理/host 拒绝压缩体时自动未压缩重发并锁存记忆
  // info provider 文件占位 URL 在压缩前改写（压缩层在内层，改写层看到未压缩 JSON）
  const compressionFetch = createProviderFileReferenceFetch(
    wrapFetchForRequestCompression(fetchFn, {
      vendorId: config.provider,
      capabilities: config.capabilities,
      label: `NativeModel/${config.provider}`,
    }) as unknown as FetchFunction,
    { providerVendorId: config.provider },
  ) as FetchFunction;

  // info 模型就绪后台预热连接（fire-and-forget；未声明预热能力时内部零网络行为）
  void prewarmConnectionInBackground({
    vendorId: config.provider,
    capabilities: config.capabilities,
    url: chatUrl,
    proxyUrl: config.proxyUrl,
    proxyNoProxy: config.proxyNoProxy,
    useSystemProxy: config.useSystemProxy === true,
  });

  return {
    specificationVersion: 'v3',
    provider: config.provider,
    modelId: config.modelId,
    supportedUrls: {},

    async doGenerate(options: LanguageModelV3CallOptions) {
      const reasoningEffort = resolveReasoningEffort(options, config);
      // info 关思考方言未验证时按门控探测/消费学习结果，其余模型原样返回能力位
      const effectiveCapabilities = await resolveRequestCapabilities({
        config,
        reasoningEffort,
        forceReasoningOff: readForceReasoningOff(options),
        chatUrl,
        fetchFn: compressionFetch,
      });
      const body = buildChatCompletionsBody(
        config.modelId,
        options,
        false,
        effectiveCapabilities,
        config.streamIncludeUsage,
        config.credentialRedaction,
        (() => {
          // info in-band 方言声明：supportsTools=false 时历史 tool_calls 以文本回放
          const dialectId = resolveInlineHistoryDialect(config);
          return dialectId ? { dialectId } : undefined;
        })(),
      );
      // info 字段兼容轴：端点声明不接受 reasoning 参数时整体省略（历史行为不变）
      if (
        reasoningEffort &&
        effectiveCapabilities?.supportsReasoning !== false &&
        !shouldOmitReasoningEffort(effectiveCapabilities)
      ) {
        body.reasoning_effort = reasoningEffort;
      }

      const extraParams = config.compatContext
        ? prepareRuntimeExtraParams({
            compatContext: config.compatContext,
            body,
            stream: false,
            options,
            reasoningEffort,
          })
        : {};
      Object.assign(body, extraParams);

      const wrappedBody = config.compatContext
        ? wrapRuntimeRequestBody({
            compatContext: config.compatContext,
            body,
            stream: false,
            options,
            reasoningEffort,
          })
        : body;
      // info 方言 thinking：kimi/qwen/chat-template/openrouter 按各自开关形态写入，zai 保持包装链
      const finalBody = applyThinkingRequestPatch(
        wrappedBody,
        effectiveCapabilities,
        reasoningEffort,
      );

      // info 模型特定 body 清洗（DeepSeek/Grok: 移除 tool_choice）
      sanitizeBodyForModel(finalBody, config.modelId);

      aiLogger.info(
        `[NativeModel/${config.provider}] doGenerate url=${chatUrl}, bodyKeys=[${Object.keys(finalBody).join(', ')}]`,
      );

      // info 建连阶段带传输重试（429/5xx/网络异常指数退避；流开始后不重试）
      // info compressionFetch：大请求体按声明压缩上传（流式与非流式同链路一致）
      const requestHeaders = buildRequestHeaders(config);
      const response = await fetchWithTransportRetry(
        `NativeModel/${config.provider}`,
        chatUrl,
        {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(finalBody),
          signal: options.abortSignal,
        },
        compressionFetch,
        { onProviderRetry: config.onProviderRetry },
      );

      const responseHeaders: SharedV3Headers = Object.fromEntries(
        response.headers.entries(),
      );

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        aiLogger.error(
          `[NativeModel/${config.provider}] doGenerate failed: status=${response.status}, ${describeRequestHeadersForLog(config.modelId, requestHeaders)}, responseBody=${errorBody.substring(0, 500)}, ${describeRequestBodyForLog(finalBody)}`,
        );
        // info P0-A: 抛错让外层 retryAsync + Key 轮转接管
        // info 此前吞错返回空结果，导致 429/5xx/401 重试完全失效且失败 Key 被误标健康
        throw buildModelHttpError('NativeModel', config, 'doGenerate', response, errorBody);
      }

      const data = (await response.json()) as Record<string, unknown>;
      const parsed = parseNonStreamingResponse(data);

      return {
        ...parsed,
        warnings: [],
        request: { body: finalBody },
        response: {
          headers: responseHeaders,
          body: data,
        },
      };
    },

    async doStream(options: LanguageModelV3CallOptions) {
      const reasoningEffort = resolveReasoningEffort(options, config);
      // info 关思考方言未验证时按门控探测/消费学习结果，其余模型原样返回能力位
      const effectiveCapabilities = await resolveRequestCapabilities({
        config,
        reasoningEffort,
        forceReasoningOff: readForceReasoningOff(options),
        chatUrl,
        fetchFn: compressionFetch,
      });
      const body = buildChatCompletionsBody(
        config.modelId,
        options,
        true,
        effectiveCapabilities,
        config.streamIncludeUsage,
        config.credentialRedaction,
        (() => {
          // info in-band 方言声明：supportsTools=false 时历史 tool_calls 以文本回放
          const dialectId = resolveInlineHistoryDialect(config);
          return dialectId ? { dialectId } : undefined;
        })(),
      );
      // info 字段兼容轴：端点声明不接受 reasoning 参数时整体省略（历史行为不变）
      if (
        reasoningEffort &&
        effectiveCapabilities?.supportsReasoning !== false &&
        !shouldOmitReasoningEffort(effectiveCapabilities)
      ) {
        body.reasoning_effort = reasoningEffort;
      }

      const extraParams = config.compatContext
        ? prepareRuntimeExtraParams({
            compatContext: config.compatContext,
            body,
            stream: true,
            options,
            reasoningEffort,
          })
        : {};
      Object.assign(body, extraParams);

      const wrappedBody = config.compatContext
        ? wrapRuntimeRequestBody({
            compatContext: config.compatContext,
            body,
            stream: true,
            options,
            reasoningEffort,
          })
        : body;
      // info 方言 thinking：kimi/qwen/chat-template/openrouter 按各自开关形态写入，zai 保持包装链
      const finalBody = applyThinkingRequestPatch(
        wrappedBody,
        effectiveCapabilities,
        reasoningEffort,
      );

      // info 模型特定 body 清洗（DeepSeek: 移除 tool_choice；Grok: 移除 tool_choice）
      sanitizeBodyForModel(finalBody, config.modelId);

      aiLogger.info(
        `[NativeModel/${config.provider}] doStream url=${chatUrl}, bodyKeys=[${Object.keys(finalBody).join(', ')}], tool_stream=${String(finalBody.tool_stream)}`,
      );

      // info 建连阶段带传输重试（429/5xx/网络异常指数退避；流开始后不重试）
      // info compressionFetch：大请求体按声明压缩上传（流式与非流式同链路一致）
      const requestHeaders = buildRequestHeaders(config);
      const response = await fetchWithTransportRetry(
        `NativeModel/${config.provider}`,
        chatUrl,
        {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(finalBody),
          signal: options.abortSignal,
        },
        compressionFetch,
        { onProviderRetry: config.onProviderRetry },
      );

      const responseHeaders: SharedV3Headers = Object.fromEntries(
        response.headers.entries(),
      );

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        aiLogger.error(
          `[NativeModel/${config.provider}] doStream failed: status=${response.status}, ${describeRequestHeadersForLog(config.modelId, requestHeaders)}, responseBody=${errorBody.substring(0, 500)}, ${describeRequestBodyForLog(finalBody)}`,
        );
        // info P0-A: 抛错让外层 retryAsync + Key 轮转接管
        // info 此前直接解析错误响应（SSE 空流），错误被静默吞掉导致流式重试完全失效
        throw buildModelHttpError('NativeModel', config, 'doStream', response, errorBody);
      }

      const parsedStream = parseSseStream(response);
      const runtimeStream = config.compatContext
        ? wrapRuntimeStream({
            compatContext: config.compatContext,
            stream: parsedStream,
            response,
            requestBody: finalBody,
            options,
          })
        : parsedStream;

      return {
        stream: asyncIterableToStream(runtimeStream),
        request: { body: finalBody },
        response: {
          headers: responseHeaders,
        },
      };
    },
  };
}
