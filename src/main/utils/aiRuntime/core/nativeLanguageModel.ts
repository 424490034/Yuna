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
import { normalizeFinishReason } from './finishReasonCore';
import { resetRegisteredAccountScopedState } from './providerSessionStateCore';
import { aiLogger } from '../../logger';
import type { AiRuntimeProviderCompatContext } from '../compat/providerCompatTypes';
import { AiRuntimeError, type ModelCapabilities, type ProviderRetry } from './types';
import { getRetryAfterMsFromHeaders } from './retryAfterCore';
import { summarizeRequestBodyScale } from './requestBodyScaleCore';
import { decideTransportRetryDelayMs } from './transportRetryPolicyCore';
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
  resolveLocalLlmHeadersTimeoutMs,
} from './llmTransportCore';
// info 429 零额度响应头：套餐级额度墙，跳过建连重试并写入错误消息
import { getZeroRateLimitHeader } from './fetchRetryQuotaCore';
import { formatZeroAllowanceNotice } from './llmErrorClassifyCore';
import { summarizeHtmlErrorBody } from './htmlBodyCore';
import { applyRetryTemperatureJitter } from './retryTemperatureJitter';
// info opencode 系网关强制要求 x-opencode-session：按会话种子派生稳定会话 id 供缺头兜底补齐
import { buildOpencodeSessionHeaders } from './responsesEndpointCore';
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
  // info 会话亲和标识（线程/会话级稳定 id）：缺 x-opencode-session 时按此派生稳定会话头
  sessionAffinityId?: string;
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

// info 解析 Retry-After 响应头为毫秒（秒数/日期/多种限流重置头；结果由步级策略决定是否采纳）
function parseRetryAfterMs(headers: Headers): number | undefined {
  return getRetryAfterMsFromHeaders(headers);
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

// info opencode 系网关缺会话头判定：400 且错误体声明缺失 x-opencode-session（MissingSessionID）
const OPENCODE_SESSION_HEADER = 'x-opencode-session';
// info 已确认要求该头的端点（origin+pathname → true）：后续请求直接预注入，避免每次先吃一个 400
const opencodeSessionRequiredEndpoints = new Set<string>();

/** 判定响应是否为「缺 x-opencode-session」的 400（纯函数，供传输层兜底与单测复用） */
export function isOpencodeSessionMissingResponse(status: number, bodyText: string): boolean {
	if (status !== 400 || !bodyText) {
		return false;
	}
	return /MissingSessionID/i.test(bodyText) || /missing\s+x-opencode-session/i.test(bodyText);
}

/** 端点键归一（去掉 query/hash，仅按 origin+pathname 记忆；非法 URL 原样返回） */
function normalizeEndpointKey(url: string): string {
	try {
		const parsed = new URL(url);
		return `${parsed.origin}${parsed.pathname}`;
	} catch {
		return url;
	}
}

/** 请求头归一为普通记录（兼容 Headers / 二元组数组 / 记录三种 HeadersInit 形态） */
function headersInitToRecord(headers: HeadersInit | undefined): Record<string, string> {
	if (!headers) {
		return {};
	}
	if (typeof Headers !== 'undefined' && headers instanceof Headers) {
		const out: Record<string, string> = {};
		headers.forEach((value, key) => {
			out[key] = value;
		});
		return out;
	}
	if (Array.isArray(headers)) {
		const out: Record<string, string> = {};
		for (const pair of headers) {
			out[pair[0]] = pair[1];
		}
		return out;
	}
	return { ...(headers as Record<string, string>) };
}

/** 判定请求头中是否已有目标头名（大小写不敏感） */
function hasHeaderIgnoreCase(headers: HeadersInit | undefined, name: string): boolean {
	const lower = name.toLowerCase();
	return Object.keys(headersInitToRecord(headers)).some((key) => key.toLowerCase() === lower);
}

/** 解析兜底会话头值：优先按会话种子复用同一 ses_ id，缺省按端点稳定复用 */
function resolveOpencodeSessionId(url: string, seed?: string): string {
	const normalizedSeed = seed?.trim();
	if (normalizedSeed) {
		return buildOpencodeSessionHeaders(normalizedSeed, true)[OPENCODE_SESSION_HEADER]!;
	}
	const endpoint = normalizeEndpointKey(url);
	const cached = opencodeSessionIdByEndpoint.get(endpoint);
	if (cached) {
		return cached;
	}
	const generated = buildOpencodeSessionHeaders(endpoint, true)[OPENCODE_SESSION_HEADER]!;
	opencodeSessionIdByEndpoint.set(endpoint, generated);
	return generated;
}

/** 端点兜底会话头缓存（无会话种子时同端点复用同一会话 id；上限淘汰防泄漏） */
const opencodeSessionIdByEndpoint = new Map<string, string>();

/** 就地补齐 x-opencode-session 头（保留原有请求头） */
function injectOpencodeSessionHeader(init: RequestInit, sessionId: string): void {
	const headers = headersInitToRecord(init.headers);
	headers[OPENCODE_SESSION_HEADER] = sessionId;
	init.headers = headers;
}

/** 传输层可选的网关兼容参数 */
export interface TransportRetryOptions {
  // info 会话种子（线程/会话亲和 id）：缺 x-opencode-session 时派生稳定会话头
  opencodeSessionSeed?: string;
  // info 本地 LLM 经网关时的响应头超时覆盖（不被普通上游 60s 连接上限截断）
  headersTimeoutMs?: number;
}

/**
 * 建连阶段传输重试（SDK/原生请求不自带可重试语义时由本层兜底）
 * 网络异常反转默认：fetch reject = 响应未受理，字节级重放不重复任何产出 → 一律有界重试
 * （不再枚举错误形态——报错形态五花八门，枚举永远漏网；确定性失败仅多付出有界退避，换全部未知瞬态自愈），
 * 仅豁免中止（用户取消/看门狗终止）；429/408/5xx 响应仍按状态退避重试（Retry-After 优先），尝试次数走
 * YUNA_LLM_TRANSPORT_MAX_ATTEMPTS（缺省 6 = 首次请求 + 5 次重试，退避 500ms 起倍增封顶 10s、±10% 抖动、
 * 尊重上限内 Retry-After）；拿到 ok 响应（流已开始）后不再重试；
 * 流式 body（ReadableStream）仅能消费一次 → 降级单次尝试
 * nativeLanguageModel 与 nativeResponsesLanguageModel 共享
 */
export async function fetchWithTransportRetry(
  label: string,
  url: string,
  init: RequestInit,
  fetchFn: FetchFunction,
  observer?: TransportRetryObserver,
  retryOptions?: TransportRetryOptions,
): Promise<Response> {
  const maxAttempts = parseTransportMaxAttempts();
  // info 请求体可重放预判：流式 body 重放必然二次失败并掩盖原始错误 → 单次尝试
  const replayableBody = isReplayableRequestBody(init.body);
  const effectiveMaxAttempts = replayableBody ? maxAttempts : 1;
  const signal = init.signal ?? undefined;
  // info 端点已确认要求 x-opencode-session：后续请求发送前预注入，省去首个 400 往返
  const endpointKey = normalizeEndpointKey(url);
  if (
    replayableBody &&
    opencodeSessionRequiredEndpoints.has(endpointKey) &&
    !hasHeaderIgnoreCase(init.headers, OPENCODE_SESSION_HEADER)
  ) {
    injectOpencodeSessionHeader(init, resolveOpencodeSessionId(url, retryOptions?.opencodeSessionSeed));
  }
  // info 缺会话头自动补齐标记：同一请求最多补齐重放一次（不消耗传输重试次数）
  let sessionHeaderRetried = false;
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
      const response = await fetchWithHeadersTimeout(
        fetchFn,
        url,
        init,
        (elapsedMs) => {
          aiLogger.warn(
            `[${label}] 响应头等待超过 ${Math.round(elapsedMs / 1000)}s（慢响应告警，不中止请求）`,
          );
        },
        retryOptions?.headersTimeoutMs,
      );
      // info 上游 400 明确声明缺 x-opencode-session（opencode 系 / 兼容网关）：
      // info 自动补齐会话头并原样重放一次；成功经验按端点记忆，后续请求直接预注入
      if (
        !sessionHeaderRetried &&
        replayableBody &&
        !hasHeaderIgnoreCase(init.headers, OPENCODE_SESSION_HEADER) &&
        response.status === 400
      ) {
        const missingSessionText = await response.clone().text().catch(() => '');
        if (isOpencodeSessionMissingResponse(response.status, missingSessionText)) {
          sessionHeaderRetried = true;
          opencodeSessionRequiredEndpoints.add(endpointKey);
          injectOpencodeSessionHeader(
            init,
            resolveOpencodeSessionId(url, retryOptions?.opencodeSessionSeed),
          );
          aiLogger.warn(
            `[${label}] 上游要求 x-opencode-session（400 MissingSessionID），已自动补齐会话头并重放请求`,
          );
          // info 直接以同一 attempt 重放（跳过 for 自增，不占用传输重试次数与退避）
          attempt -= 1;
          continue;
        }
      }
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
      // info Retry-After 超本地封顶：normal 模式拒绝本次重试并标记耗尽，交调用层直接失败
      const retryDecision = decideTransportRetryDelayMs(attempt, retryAfter);
      if (!retryDecision.retryable) {
        transportExhaustedResponses.add(response);
        aiLogger.warn(
          `[${label}] 传输重试拒绝: status=${response.status}, retryAfter=${Math.round(retryAfter ?? 0)}ms 超过本地封顶，不再重放`,
        );
        return response;
      }
      const backoff = retryDecision.delayMs;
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
      const backoff = decideTransportRetryDelayMs(attempt).delayMs;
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

// info finish_reason 归一化收口到共享纯核心（大小写折叠 + 长度停语义）
function mapFinishReason(
  raw: string | null | undefined,
): LanguageModelV3FinishReason {
  return normalizeFinishReason(raw);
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

/** 请求体日志预览 base64 脱敏（内联 data URL / 长 base64 串只留长度占位） */
function redactBase64ForLog(text: string): string {
  return text
    .replace(
      /(data:[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+;base64,)([A-Za-z0-9+/=]{128,})/g,
      (_match, prefix: string, payload: string) => `${prefix}<base64:${payload.length}>`,
    )
    .replace(
      /(^|[^A-Za-z0-9+/=])([A-Za-z0-9+/]{256,}={0,2})(?![A-Za-z0-9+/=])/g,
      (_match, lead: string, payload: string) => `${lead}<base64:${payload.length}>`,
    );
}

/** 请求体日志诊断统计（分段体积 + 消息/工具/推理/图片分项） */
export interface RequestBodyLogStats {
  /** 顶层各分段字节 */
  segments: { system: number; messages: number; tools: number; other: number };
  /** 消息条数 */
  messageCount: number;
  /** 各角色消息 JSON 字节 */
  roleBytes: Record<string, number>;
  /** 工具结果条数与字符数 */
  toolResultCount: number;
  toolResultChars: number;
  /** 工具调用条数与参数字符数 */
  toolCallCount: number;
  toolCallArgChars: number;
  /** 思考/推理正文字符数 */
  reasoningChars: number;
  /** 图片块数量与内联 base64 字节数 */
  imageCount: number;
  imageBase64Bytes: number;
}

/** 统计字符串或对象数组中的推理正文字符数 */
function reasoningTextChars(value: unknown): number {
  if (typeof value === 'string') {
    return value.length;
  }
  if (Array.isArray(value)) {
    return value.reduce((acc, entry) => acc + reasoningTextChars(entry), 0);
  }
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const text = rec.text ?? rec.thinking ?? rec.content ?? rec.summary;
    return typeof text === 'string' ? text.length : reasoningTextChars(text);
  }
  return 0;
}

/** 递归统计请求体内的图片块与内联 base64 字节（data URL / image / media / file-data / image-data） */
function collectImageStats(value: unknown, stats: { count: number; bytes: number }): void {
  if (typeof value === 'string') {
    const matches = value.match(/data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi);
    if (!matches) {
      return;
    }
    for (const match of matches) {
      const idx = match.indexOf(';base64,');
      stats.count += 1;
      stats.bytes += Math.max(0, match.length - idx - 8);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectImageStats(entry, stats);
    }
    return;
  }
  if (!value || typeof value !== 'object') {
    return;
  }
  const rec = value as Record<string, unknown>;
  const type = typeof rec.type === 'string' ? rec.type : '';
  if (type === 'image_url' || type === 'input_image') {
    const urlValue = rec.image_url ?? rec.url;
    const url =
      typeof urlValue === 'string'
        ? urlValue
        : urlValue && typeof urlValue === 'object'
          ? (urlValue as Record<string, unknown>).url
          : undefined;
    if (typeof url === 'string') {
      if (url.startsWith('data:image/')) {
        const idx = url.indexOf(';base64,');
        stats.count += 1;
        stats.bytes += Math.max(0, url.length - idx - 8);
      } else if (url.startsWith('http')) {
        stats.count += 1;
      }
      return;
    }
  }
  if (
    type === 'media' ||
    type === 'image-data' ||
    type === 'file-data' ||
    (type === 'file' &&
      typeof rec.mediaType === 'string' &&
      rec.mediaType.startsWith('image/'))
  ) {
    const data = rec.data;
    const mediaType = typeof rec.mediaType === 'string' ? rec.mediaType : '';
    if (
      typeof data === 'string' &&
      data.length > 0 &&
      !data.startsWith('[图片已外置:') &&
      (type !== 'file-data' || mediaType.startsWith('image/') || mediaType === '')
    ) {
      stats.count += 1;
      stats.bytes += data.length;
    }
    return;
  }
  if (type === 'image') {
    const source = rec.source;
    if (source && typeof source === 'object') {
      const src = source as Record<string, unknown>;
      const data = src.data;
      if (
        typeof data === 'string' &&
        data.length > 0 &&
        !data.startsWith('[图片已外置:')
      ) {
        stats.count += 1;
        stats.bytes += data.length;
        return;
      }
      if (typeof src.url === 'string') {
        collectImageStats({ type: 'image_url', image_url: src.url }, stats);
        return;
      }
    }
    const data = rec.data;
    if (
      typeof data === 'string' &&
      data.length > 0 &&
      !data.startsWith('[图片已外置:')
    ) {
      stats.count += 1;
      stats.bytes += data.length;
      return;
    }
  }
  for (const entry of Object.values(rec)) {
    collectImageStats(entry, stats);
  }
}

/** 统计消息 content 数组内文本/工具结果/推理/工具调用分项（原生与 Responses 形态共用） */
function collectMessageContentStats(
  content: unknown,
  stats: RequestBodyLogStats,
): void {
  if (typeof content === 'string') {
    return;
  }
  if (!Array.isArray(content)) {
    return;
  }
  for (const entry of content) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const part = entry as Record<string, unknown>;
    const type = typeof part.type === 'string' ? part.type : '';
    if (type === 'tool-result') {
      const output = part.output;
      const outputLength =
        typeof output === 'string'
          ? output.length
          : (JSON.stringify(output)?.length ?? 0);
      stats.toolResultCount += 1;
      stats.toolResultChars += outputLength;
    } else if (type === 'reasoning' || type === 'thinking') {
      stats.reasoningChars += reasoningTextChars(
        part.text ?? part.thinking ?? part.content ?? part.summary,
      );
    }
  }
}

/** 扫描消息/输入项数组收集分项统计 */
function collectArrayEntryStats(entries: unknown, stats: RequestBodyLogStats): void {
  if (!Array.isArray(entries)) {
    return;
  }
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const message = entry as Record<string, unknown>;
    const role = typeof message.role === 'string' ? message.role : '';
    if (role) {
      stats.roleBytes[role] = (stats.roleBytes[role] ?? 0) + (JSON.stringify(entry)?.length ?? 0);
    }
    // info Responses 输入项（function_call / function_call_output / reasoning / message）
    const itemType = typeof message.type === 'string' ? message.type : '';
    if (itemType === 'function_call') {
      stats.toolCallCount += 1;
      stats.toolCallArgChars +=
        typeof message.arguments === 'string' ? message.arguments.length : 0;
      continue;
    }
    if (itemType === 'function_call_output') {
      const output = message.output;
      stats.toolResultCount += 1;
      stats.toolResultChars +=
        typeof output === 'string' ? output.length : (JSON.stringify(output)?.length ?? 0);
      continue;
    }
    if (itemType === 'reasoning') {
      stats.reasoningChars += reasoningTextChars(
        message.summary ?? message.content ?? message.text,
      );
      continue;
    }
    if (role === 'tool') {
      const content = message.content;
      if (typeof content === 'string') {
        stats.toolResultCount += 1;
        stats.toolResultChars += content.length;
      } else if (Array.isArray(content)) {
        stats.toolResultCount += 1;
        stats.toolResultChars += JSON.stringify(content)?.length ?? 0;
      }
    }
    collectMessageContentStats(message.content, stats);
    // info assistant 推理正文（chat/completions 的 reasoning_content / reasoning 字段）
    for (const key of ['reasoning_content', 'reasoning', 'reasoning_text']) {
      const value = message[key];
      if (typeof value === 'string') {
        stats.reasoningChars += value.length;
      }
    }
    // info assistant 工具调用参数
    if (Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        if (!call || typeof call !== 'object') {
          continue;
        }
        const callRec = call as Record<string, unknown>;
        const fn = callRec.function;
        const args =
          fn && typeof fn === 'object'
            ? (fn as Record<string, unknown>).arguments
            : callRec.arguments;
        stats.toolCallCount += 1;
        stats.toolCallArgChars += typeof args === 'string' ? args.length : 0;
      }
    }
  }
}

/**
 * 请求体结构化诊断（分段体积 + 消息/工具/推理/图片分项）：
 * 失败日志据此一次定位超限来自 system、历史工具结果、工具参数、推理还是 base64 图片。
 */
export function describeRequestBodyForLog(body: Record<string, unknown>): string {
  const serialized = JSON.stringify(body) ?? '';
  const messagesValue = body.messages ?? body.input;
  const messages = Array.isArray(messagesValue)
    ? (messagesValue as Array<Record<string, unknown>>)
    : [];
  const stats: RequestBodyLogStats = {
    segments: { system: 0, messages: 0, tools: 0, other: 0 },
    messageCount: messages.length,
    roleBytes: {},
    toolResultCount: 0,
    toolResultChars: 0,
    toolCallCount: 0,
    toolCallArgChars: 0,
    reasoningChars: 0,
    imageCount: 0,
    imageBase64Bytes: 0,
  };
  const systemValue = body.system ?? body.instructions;
  stats.segments.system = systemValue === undefined ? 0 : (JSON.stringify(systemValue)?.length ?? 0);
  stats.segments.messages = messagesValue === undefined ? 0 : (JSON.stringify(messagesValue)?.length ?? 0);
  stats.segments.tools = body.tools === undefined ? 0 : (JSON.stringify(body.tools)?.length ?? 0);
  for (const [key, value] of Object.entries(body)) {
    if (key === 'system' || key === 'instructions' || key === 'messages' || key === 'input' || key === 'tools') {
      continue;
    }
    stats.segments.other += JSON.stringify(value)?.length ?? 0;
  }
  collectArrayEntryStats(messages, stats);
  const imageStats = { count: 0, bytes: 0 };
  collectImageStats(messagesValue, imageStats);
  collectImageStats(body.tools, imageStats);
  stats.imageCount = imageStats.count;
  stats.imageBase64Bytes = imageStats.bytes;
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
  const roleChars = Object.entries(stats.roleBytes)
    .map(([role, bytes]) => `${role}:${bytes}`)
    .join(',');
  return [
    `bodyBytes=${serialized.length}`,
    `segments={system:${stats.segments.system},messages:${stats.segments.messages},tools:${stats.segments.tools},other:${stats.segments.other}}`,
    `msgs=${stats.messageCount}`,
    `roleBytes={${roleChars}}`,
    `toolResults={count:${stats.toolResultCount},chars:${stats.toolResultChars}}`,
    `toolCalls={count:${stats.toolCallCount},argsChars:${stats.toolCallArgChars}}`,
    `reasoningChars=${stats.reasoningChars}`,
    `images={count:${stats.imageCount},base64Bytes:${stats.imageBase64Bytes}}`,
    `msgsShape=[${shape}]`,
    `bodyHead=${redactBase64ForLog(serialized.slice(0, 4000))}`,
  ].join(', ');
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
        undefined,
        { headersTimeoutMs: resolveLocalLlmHeadersTimeoutMs(input.config.modelId) },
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
        {
          opencodeSessionSeed: config.sessionAffinityId,
          headersTimeoutMs: resolveLocalLlmHeadersTimeoutMs(config.modelId),
        },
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

      const requestBodyJson = JSON.stringify(finalBody);
      const requestScale = summarizeRequestBodyScale(finalBody, requestBodyJson);
      aiLogger.info(
        `[NativeModel/${config.provider}] doStream url=${chatUrl}, bodyKeys=[${Object.keys(finalBody).join(', ')}], tool_stream=${String(finalBody.tool_stream)}, bodyBytes=${requestScale.totalBytes}, messages=${requestScale.messageCount}, images=${requestScale.imageCount}, imageBase64Bytes=${requestScale.imageBase64Bytes}, tools=${requestScale.toolCount}`,
      );

      // info 建连阶段带传输重试（429/5xx/网络异常指数退避；流开始后不重试）
      // info compressionFetch：大请求体按声明压缩上传（流式与非流式同链路一致）
      const requestHeaders = buildRequestHeaders(config);
      const headersStartedAt = Date.now();
      const response = await fetchWithTransportRetry(
        `NativeModel/${config.provider}`,
        chatUrl,
        {
          method: 'POST',
          headers: requestHeaders,
          body: requestBodyJson,
          signal: options.abortSignal,
        },
        compressionFetch,
        { onProviderRetry: config.onProviderRetry },
        {
          opencodeSessionSeed: config.sessionAffinityId,
          headersTimeoutMs: resolveLocalLlmHeadersTimeoutMs(config.modelId),
        },
      );
      // info 响应头等待耗时观测：定位首 token 前网关/预填充慢响应
      aiLogger.info(
        `[NativeModel/${config.provider}] doStream 响应头返回: elapsedMs=${Date.now() - headersStartedAt}`,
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
