import { AiRuntimeError } from './types';
import { aiLogger } from '../../logger';
import {
  getHeadersFromError,
  getRetryAfterMsFromHeaders,
  getShouldRetryFromError,
} from './retryAfterCore';
import { buildRpcEnvelopeText } from './inBandStreamErrorCore';
import { classifyUsageLimitKind } from './usageLimitKindCore';
import { extractQuotaResetMs, getZeroRateLimitHeader } from './fetchRetryQuotaCore';
import {
  formatZeroAllowanceNotice,
  isSignedContentRejection,
} from './llmErrorClassifyCore';
import { buildStreamErrorFlags, type StreamErrorFlags } from './streamErrorFlags';
import {
  isAccountPolicyText,
  isContentBlockedText,
  isGatewayFlaky400Text,
  isTlsFailureText,
} from './streamErrorFlags';
import {
  isReasoningExtractionStop,
  readProviderStopDetails,
  type ProviderStopDetails,
} from './providerStopDetailsCore';
import {
  buildNetworkFailureMessage,
  CHROMIUM_NET_ERROR_CODE_PATTERN,
  CHROMIUM_NET_ERROR_NON_TRANSIENT_PATTERN,
  isChromiumTransientNetError,
} from './networkErrorCopy';
import { isAbortLikeError } from './llmTransportCore';

/** 兜底错误消息中原始原因的最大字符数 */
export const ERROR_FALLBACK_REASON_MAX_CHARS = 1000;

/** AI SDK 错误可能携带的 HTTP 结构化字段（类型安全替代 as any） */
interface HttpErrorFields {
  statusCode?: number;
  status?: number;
  retryAfter?: number | string;
  retry_after?: number | string;
  // info B-P2-11: 毫秒单位 Retry-After（AiRuntimeError 等内部错误使用）
  retryAfterMs?: number;
}

// info 从 Error 对象中提取 HTTP 结构化字段
function extractHttpFields(error: unknown): HttpErrorFields {
  // info 兼容非 Error 的结构化对象（如从 error chunk 重建的 {message, statusCode} 伪错误）
  const record =
    error instanceof Error
      ? (error as unknown as Record<string, unknown>)
      : error && typeof error === 'object'
        ? (error as Record<string, unknown>)
        : undefined;
  if (!record) {
    return {};
  }
  return {
    statusCode: typeof record.statusCode === 'number' ? record.statusCode : undefined,
    status: typeof record.status === 'number' ? record.status : undefined,
    retryAfter: typeof record.retryAfter === 'number' || typeof record.retryAfter === 'string' ? record.retryAfter : undefined,
    retry_after: typeof record.retry_after === 'number' || typeof record.retry_after === 'string' ? record.retry_after : undefined,
    retryAfterMs: typeof record.retryAfterMs === 'number' ? record.retryAfterMs : undefined,
  };
}

// info 消息文本中的 HTTP 状态码模式（SDK 包装丢失结构化状态字段时的回退提取）
const STATUS_MESSAGE_PATTERNS: readonly RegExp[] = [
  /\berror\s*[:=]\s*(\d{3})\b/i,
  /error\s*\((\d{3})\)/i,
  /\bstatus\s*[:=]?\s*(\d{3})/i,
  /\bhttp\s*(\d{3})\b/i,
  /\b(\d{3})\s*(?:status|error)\b/i,
];

// info 从消息文本中提取 HTTP 状态码（非状态数字不误提取：词边界 + 100-599 值域校验）
function extractStatusFromMessage(message: string): number | undefined {
  for (const pattern of STATUS_MESSAGE_PATTERNS) {
    const match = pattern.exec(message);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 100 && value <= 599) return value;
  }
  return undefined;
}

/** 单链节的结构化状态字段（status / statusCode / errorStatus / response.status） */
function extractStructuredStatus(record: Record<string, unknown> | undefined): number | undefined {
  if (!record) return undefined;
  for (const key of ['status', 'statusCode', 'errorStatus'] as const) {
    const value = record[key];
    if (typeof value === 'number' && value >= 100 && value <= 599) return value;
  }
  const response = record.response;
  if (response && typeof response === 'object' && !Array.isArray(response)) {
    const respStatus = (response as Record<string, unknown>).status;
    if (typeof respStatus === 'number' && respStatus >= 100 && respStatus <= 599) return respStatus;
  }
  return undefined;
}

// info 从 Error 对象中提取 HTTP 状态码
// info 口径：结构化字段 → cause 链走查（深度 ≤2）→ 消息模式回退（兜底反转依赖确定性 4xx 证据，不可只看结构化字段）
function extractStatusCode(error: unknown, depth = 0): number | undefined {
  if (depth > 2 || error === undefined || error === null) {
    return undefined;
  }
  const record =
    error instanceof Error || (error && typeof error === 'object')
      ? (error as unknown as Record<string, unknown>)
      : undefined;
  const structured = extractStructuredStatus(record);
  if (structured !== undefined) return structured;
  if (record && record.cause !== undefined && record.cause !== null) {
    const fromCause = extractStatusCode(record.cause, depth + 1);
    if (fromCause !== undefined) return fromCause;
  }
  const message =
    typeof record?.message === 'string'
      ? record.message
      : typeof error === 'string'
        ? error
        : undefined;
  return message ? extractStatusFromMessage(message) : undefined;
}

// info 提取可参与配额解析的响应体文本（body / responseBody / message）
function extractErrorBodyText(error: unknown): string | undefined {
  if (error instanceof Error) {
    const record = error as unknown as Record<string, unknown>;
    const body = record.body ?? record.responseBody ?? record.responseText;
    if (typeof body === 'string' && body) return body;
    return error.message;
  }
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const body = record.body ?? record.responseBody ?? record.responseText ?? record.message;
    if (typeof body === 'string' && body) return body;
  }
  return typeof error === 'string' ? error : undefined;
}

/** 上游错误壳解析产物（type/message 提取自常见 JSON 错误信封） */
interface UpstreamErrorShell {
  /** 上游错误类型（如 ModelProtocolUnsupported / RegionError / server_error） */
  type?: string;
  /** 上游错误消息原文 */
  message?: string;
}

/**
 * 从错误文本中解析上游 JSON 错误壳：
 * - Anthropic 形态 {"type":"error","error":{"type":X,"message":Y}}；
 * - OpenAI 形态 {"error":{"type":X,"message":Y}}；
 * - 兼容 "HTTP xxx: " 前缀（SDK 包装后 message 携带状态行 + JSON 体）。
 * 非命中形态返回空对象（调用方保持原行为）。
 */
export function parseUpstreamErrorShell(text: string | undefined): UpstreamErrorShell {
  if (typeof text !== 'string' || !text) {
    return {};
  }
  // info 取文本中首个 { 到末个 } 之间的 JSON 片段（容忍前缀/尾随日志）
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  const root = parsed as { error?: unknown; type?: unknown; message?: unknown };
  // info Anthropic 顶层壳：{"type":"error","error":{...}} → 取 error 子对象
  const payload =
    root.error && typeof root.error === 'object' && !Array.isArray(root.error)
      ? (root.error as { type?: unknown; message?: unknown })
      : root;
  const type = typeof payload.type === 'string' ? payload.type.trim() : '';
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  // info 过滤噪声：顶层 "type":"error" 是信封标识而非错误类型，不得回填
  const effectiveType = type && type !== 'error' ? type : '';
  if (!effectiveType && !message) {
    return {};
  }
  return {
    ...(effectiveType ? { type: effectiveType } : {}),
    ...(message ? { message } : {}),
  };
}

/**
 * 上游错误壳合成用户可读消息：
 * - type + message 齐全 → `上游错误类型: 消息原文`；
 * - 仅其一 → 原样透出；
 * - 无壳 → 返回 null（调用方保持分类默认文案）。
 */
export function formatUpstreamShellMessage(shell: UpstreamErrorShell): string | null {
  const parts = [shell.type, shell.message].filter(
    (part): part is string => typeof part === 'string' && part.length > 0
  );
  if (parts.length === 0) {
    return null;
  }
  return parts.join(': ');
}

// info 将重置时延格式化为简短中文提示（无法判定时不追加）
function formatUsageResetHint(retryAfterMs: number | undefined): string {
  if (retryAfterMs === undefined || retryAfterMs <= 0) {
    return '';
  }
  const minutes = Math.ceil(retryAfterMs / 60_000);
  if (minutes >= 60) {
    return `（约 ${Math.ceil(minutes / 60)} 小时后重置）`;
  }
  return minutes > 0 ? `（约 ${minutes} 分钟后重置）` : '';
}

// info 从 Error 对象中提取 Retry-After 头（ms）
// info 来源优先级：结构化字段 → 响应头（retry-after-ms / Retry-After / x-ratelimit-reset*）→ 错误体配额文案
function extractRetryAfterMs(error: unknown): number | undefined {
  const fields = extractHttpFields(error);
  // info B-P2-11: 毫秒字段直接透传（与 retry-enhanced 口径一致，无需二次换算）
  if (typeof fields.retryAfterMs === 'number' && fields.retryAfterMs > 0) {
    return fields.retryAfterMs;
  }
  const retryAfter = fields.retryAfter ?? fields.retry_after;
  if (typeof retryAfter === 'number') return retryAfter * 1000;
  if (typeof retryAfter === 'string') {
    const parsed = parseInt(retryAfter, 10);
    if (!isNaN(parsed)) return parsed * 1000;
  }
  // info 响应头来源：五类头部取最大值（含时区无关的绝对重置戳换算）
  const headerMs = getRetryAfterMsFromHeaders(getHeadersFromError(error));
  if (headerMs !== undefined) return headerMs;
  // info 错误体配额文案：reset after / Please retry in / retryDelay / 绝对重置戳等
  return extractQuotaResetMs(extractErrorBodyText(error));
}

/**
 * 解包 AI SDK 外层包装错误，取回底层宿主/流内错误
 *
 * streamText 把流内错误或重试耗尽包装为 AI_NoOutputGeneratedError / AI_RetryError，
 * 真正原因位于 cause 或 lastError；不解包会导致插件模型等确定性错误被误判成网络中断。
 *
 * @param error 原始错误
 * @returns 解包后的底层错误；无可解包层时原样返回
 */
function unwrapAiSdkError(error: unknown): unknown {
  let current: unknown = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (current instanceof AiRuntimeError) {
      return current;
    }
    if (!current || typeof current !== 'object') {
      return current;
    }
    const record = current as { name?: unknown; cause?: unknown; lastError?: unknown };
    if (record.name !== 'AI_NoOutputGeneratedError' && record.name !== 'AI_RetryError') {
      return current;
    }
    const next = record.cause !== undefined ? record.cause : record.lastError;
    if (next === undefined || next === current) {
      return current;
    }
    current = next;
  }
  return current;
}

// info 纯分类（无副作用、不抛出）：错误 → 分类后的 AiRuntimeError
// info 分支优先级：HTTP 状态码优先，回退文本匹配（formatLlmSdkError 分类语义）
// info 上游 JSON 错误壳（{type:error,error:{type,message}} 等）提取后：
//   - 用户可读消息追加 `上游类型: 消息原文`，避免笼统文案掩盖真实原因；
//   - 分类码/重试判定仍按状态码与原文关键词（壳不改变语义）。
function buildClassifiedErrorCore(error: unknown): AiRuntimeError {
  if (error instanceof AiRuntimeError) {
    return error;
  }
  // info AI SDK 外层包装（无产出/重试耗尽）：优先还原底层错误（含宿主 AiRuntimeError）
  const unwrapped = unwrapAiSdkError(error);
  if (unwrapped !== error) {
    return buildClassifiedErrorCore(unwrapped);
  }

  // info 兼容非 Error 的结构化对象：有 message 字段则取用（如从 error chunk 重建的伪错误）
  const messageOf =
    error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : undefined;
  const errorMsg = error instanceof Error ? error.message : (messageOf ?? String(error));
  const statusCode = extractStatusCode(error);
  const retryAfterMs = extractRetryAfterMs(error);
  // info 429 零额度响应头：header 不随持久化轮次保留，补入分类文本与 detail 供重试裁决与排障
  const zeroAllowanceHeader =
    statusCode === 429 ? getZeroRateLimitHeader(getHeadersFromError(error)) : undefined;
  const zeroAllowanceNotice = zeroAllowanceHeader
    ? formatZeroAllowanceNotice(zeroAllowanceHeader)
    : '';
  // info 流内错误帧挂载的 RPC details 重建为 JSON 信封参与分类，不影响展示文案
  const rpcEnvelope = buildRpcEnvelopeText(error);
  const classifyBase = rpcEnvelope ? `${errorMsg}\n${rpcEnvelope}` : errorMsg;
  const classifyText =
    zeroAllowanceNotice && !classifyBase.includes(zeroAllowanceNotice)
      ? `${classifyBase}\n${zeroAllowanceNotice}`
      : classifyBase;

  // info 上游错误壳增强（仅增强消息与 detail，不影响分类分支判定）
  const shell = parseUpstreamErrorShell(errorMsg);
  const shellText = formatUpstreamShellMessage(shell);
  // info detail = 壳提炼行 + 原始文本（有壳时），供界面展开与日志回溯
  const detailBase = shellText ? `${shellText}\n${errorMsg}` : errorMsg;
  const detailWithShell =
    zeroAllowanceNotice && !detailBase.includes(zeroAllowanceNotice)
      ? `${detailBase}\n${zeroAllowanceNotice}`
      : detailBase;

  // info A2.5 网络类文案区分：按 DNS/拒绝/离线/超时给出专属文案，不可判定回落通用文案
  const networkFallbackMessage = 'AI 调用超时，请检查网络后重试';
  const networkMessage = buildNetworkFailureMessage(error) ?? networkFallbackMessage;

  // info 额度上限按账单/窗口二分给出可执行文案：充值 vs 等待重置，二者均不自动重试
  const usageLimitKind = classifyUsageLimitKind(statusCode, classifyText);
  if (usageLimitKind) {
    const resetHint = formatUsageResetHint(retryAfterMs);
    return new AiRuntimeError(
      'AIRUNTIME_RATE_LIMITED',
      usageLimitKind === 'billing'
        ? 'AI 账户额度或余额已用尽，请充值或更换账号后重试'
        : `AI 用量已达上限，配额窗口重置后可恢复，请稍后重试${resetHint}`,
      detailWithShell,
      false,
      statusCode,
      retryAfterMs,
      error,
    );
  }

  // info 按 HTTP 状态码分类（结构化，优先级高于文本匹配）
  if (statusCode === 429) {
    return new AiRuntimeError(
      'AIRUNTIME_RATE_LIMITED',
      'AI 请求过于频繁，请稍后重试',
      detailWithShell,
      true,
      429,
      retryAfterMs,
      error,
    );
  }

  // info TLS 证书验证失败：确定性传输失败，重试无益（重放同结果），
  // info 专属文案指引排查 TLS-inspecting 代理 / 系统 CA，不落通用兜底
  if (isTlsFailureText(errorMsg)) {
    return new AiRuntimeError(
      'AIRUNTIME_TLS_ERROR',
      'TLS 证书验证失败，请检查代理或系统证书设置',
      detailWithShell,
      false,
      statusCode,
      undefined,
      error,
    );
  }

  // info 内容安全拦截：provider 安全策略拒绝生成（content_filter/content policy），
  // info 同请求重放必然同结果，终态收尾并透出拦截原因。
  // info 状态码门控：仅 400/403/无状态码形态 — 5xx + moderation 类文案是服务端故障
  // info（如 "internal error in moderation service"），保持 SERVER_ERROR 可重试不被误吞
  if (
    (statusCode === undefined || statusCode === 400 || statusCode === 403) &&
    isContentBlockedText(errorMsg)
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_CONTENT_BLOCKED',
      '内容被安全策略拦截，请调整提问内容后重试',
      detailWithShell,
      false,
      statusCode,
      undefined,
      error,
    );
  }

  // info 网关 flaky 400 登记表：有效载荷被网关间歇性拒绝（阿里多模态网关/Fireworks NaN），
  // info 字节级重放可成功 — 先于 4xx 终态判定豁免为可重试服务端错误
  if (statusCode === 400 && isGatewayFlaky400Text(errorMsg)) {
    return new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      detailWithShell,
      true,
      400,
      undefined,
      error,
    );
  }

  // info 账户/组织政策拒绝（凭据有效但 org/plan/model 策略不允许）：
  // info 与认证失败语义分离 — 轮转兄弟凭据必然同败、不抹凭据，提示用户检查账户权限；
  // info 政策文案本身高信号，无状态码形态（SDK 包装丢失状态）同样命中
  if ((statusCode === undefined || statusCode === 403) && isAccountPolicyText(errorMsg)) {
    return new AiRuntimeError(
      'AIRUNTIME_ACCOUNT_POLICY',
      'AI 服务拒绝访问（账户或组织策略限制），请检查账户权限或联系服务商',
      detailWithShell,
      false,
      statusCode === 403 ? 403 : undefined,
      undefined,
      error,
    );
  }

  if (statusCode === 401 || statusCode === 403) {
    return new AiRuntimeError(
      'AIRUNTIME_UNAUTHORIZED',
      shellText
        ? `AI 请求被上游拒绝（HTTP ${statusCode} · ${shellText}）`
        : 'AI 服务认证失败，请检查 API Key',
      detailWithShell,
      false,
      statusCode,
      undefined,
      error,
    );
  }

  // info 5xx 服务端错误可重试
  if (statusCode && statusCode >= 500 && statusCode < 600) {
    return new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      detailWithShell,
      true,
      statusCode,
      retryAfterMs,
      error,
    );
  }

  // info B-P2-10: 明确的 4xx 状态码（非 429/401/403）直接分类为永久性参数错误，
  // info 避免消息含 timeout/rate 等关键词时被下方文本匹配误分类为网络错误
  if (statusCode && statusCode >= 400 && statusCode < 500) {
    return new AiRuntimeError(
      'AIRUNTIME_BAD_REQUEST',
      shellText
        ? `AI 请求被上游拒绝（HTTP ${statusCode} · ${shellText}）`
        : `AI 请求被拒绝（HTTP ${statusCode}）`,
      detailWithShell,
      false,
      statusCode,
      undefined,
      error,
    );
  }

  // info 空流产出（上游流无正文即结束 / SDK 兜底空产出告警）：无可见产出重放安全，
  // info 与瞬态断流同口径判可重试，交由上层重放安全门决定是否自动重跑整轮
  if (
    /no output generated|check the stream for errors|no response (?:data|received)|empty response/i.test(
      errorMsg,
    ) ||
    /\bthought-only response without final output\b/i.test(errorMsg)
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_NETWORK_ERROR',
      'AI 未返回有效内容，请重试',
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  // info 模型输出畸形工具调用：重放可自愈（同口径可重试，交由重放安全门决定重跑）
  if (/malformed[_. ]?(?:function[_. ]?call|tool[_. ]?call|response)|unexpected[_. ]?tool[_. ]?call/i.test(errorMsg)) {
    return new AiRuntimeError(
      'AIRUNTIME_MALFORMED_RESPONSE',
      'AI 返回格式异常，正在自动恢复',
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  // info provider 返回 error finish_reason / Responses 过期 item 引用：瞬态可重试
  if (
    /Provider (?:returned error finish_reason|finish_reason:\s*error)/i.test(errorMsg) ||
    /Item with id ['"][^'"]+['"] not found|previous[ _]response/i.test(errorMsg)
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  // info Chromium/Electron 网络栈错误（net::ERR_* 文案冒泡，不携带 errno 形态）：
  // info 白名单瞬态码 + 未收录码家族兜底（排除确定性码后默认瞬态），
  // info 瞬态连接类与 DNS/离线/超时同口径判可重试，文案由 networkErrorCopy 按类别细分
  if (isChromiumTransientNetError(errorMsg)) {
    return new AiRuntimeError(
      'AIRUNTIME_NETWORK_ERROR',
      buildNetworkFailureMessage(error) ?? 'AI 连接中断，请重试',
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  // info 回退到文本匹配（兼容无状态码的错误，如 DNS/网络错误）
  // info A2.5: 关键词覆盖四类网络失败（DNS/拒绝/离线/超时），文案由 classifier 区分
  if (
    errorMsg.includes('timeout') ||
    errorMsg.includes('timed out') ||
    errorMsg.includes('ETIMEDOUT') ||
    errorMsg.includes('ECONNRESET') ||
    errorMsg.includes('ECONNREFUSED') ||
    errorMsg.includes('ENOTFOUND') ||
    errorMsg.includes('EAI_AGAIN') ||
    errorMsg.includes('ENETUNREACH') ||
    errorMsg.includes('EHOSTUNREACH') ||
    errorMsg.includes('network is unreachable') ||
    errorMsg.includes('Unable to connect') ||
    errorMsg.includes('FailedToOpenSocket') ||
    errorMsg.includes('fetch failed')
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_NETWORK_ERROR',
      networkMessage,
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  // info 中途断流/传输类错误（与传输层重试判定同口径）：
  // info 网关提前关流（premature close / terminated）、HTTP2 重置（nghttp2）、socket 关闭/hang up、
  // info 上游连接失败、裸中止哨兵（内部看门狗中止无原因码）等——归网络错误且可重试，
  // info 避免落「AI 调用失败，请重试」通用兜底且 retryable=false 导致长输出被误判为终态失败
  if (
    /premature close|terminated|socket|hang up|nghttp2|HTTP2|EPIPE|EAI_AGAIN|ENOTREACH|EHOSTUNREACH|reset by peer|reset before headers|stream stall|other side closed|stream closed|closed network connection|interrupted|NetworkError|operation was aborted|request was aborted|upstream.?connect|FailedToOpenSocket|no internet connection|couldn.?t reach|couldn.?t connect|tls certificate verification failed|no error details in response|operation was aborted/i.test(
      errorMsg,
    )
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_NETWORK_ERROR',
      'AI 连接中断，请重试',
      detailWithShell,
      true,
    );
  }

  // info 服务端过载/容量类文本形态（容量/过载类瞬态文案）：归服务端错误可重试
  if (
    /overloaded|no.?capacity|capacity.?exceeded|too many requests|service.?unavailable|server.?error|internal.?error|temporar(?:y|ily)|upstream.?request.?failed|retry your request|network.?error|connection.?error|unable.?to.?connect/i.test(
      errorMsg,
    )
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  if (
    errorMsg.includes('rate') ||
    errorMsg.includes('Rate')
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_RATE_LIMITED',
      'AI 请求过于频繁，请稍后重试',
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  if (
    errorMsg.includes('unauthorized') ||
    errorMsg.includes('Unauthorized')
  ) {
    return new AiRuntimeError(
      'AIRUNTIME_UNAUTHORIZED',
      'AI 服务认证失败，请检查 API Key',
      detailWithShell,
      false,
      undefined,
      undefined,
      error,
    );
  }

  // info 兜底反转（负面清单式）：建连/断流失败形态五花八门，正向枚举永远漏网（历史误拦截根因）；
  // info 无状态码残差错误默认按瞬态网络错误可重试（重放安全由上层按产出把关），仅保留确定性排除：
  // info 上游结构化错误壳（provider 明确拒绝语义）与 Chromium 确定性错误码（证书/无效 URL/中止）
  const residualCodes = errorMsg.match(new RegExp(CHROMIUM_NET_ERROR_CODE_PATTERN.source, 'g')) ?? [];
  const chromiumDeterministic =
    residualCodes.length > 0 &&
    residualCodes.every((code) => CHROMIUM_NET_ERROR_NON_TRANSIENT_PATTERN.test(code));
  if (!shellText && !chromiumDeterministic && !isAbortLikeError(error)) {
    return new AiRuntimeError(
      'AIRUNTIME_NETWORK_ERROR',
      'AI 连接中断，请重试',
      detailWithShell,
      true,
      undefined,
      undefined,
      error,
    );
  }

  // info 确定性残差：有壳透出壳原文（如 ModelProtocolUnsupported）；
  // info 无壳时附带截断的原始错误摘要——通用文案不掩盖真实原因，避免「只看到请重试却无从排查」
  const rawReason = errorMsg
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, ERROR_FALLBACK_REASON_MAX_CHARS);
  return new AiRuntimeError(
    'AIRUNTIME_TOOL_CALL_FAILED',
    shellText
      ? `AI 调用失败（${shellText}）`
      : rawReason
        ? `AI 调用失败，请重试（${rawReason}）`
        : 'AI 调用失败，请重试',
    detailWithShell,
    false,
    undefined,
    undefined,
    error,
  );
}

/** 拼接分类文本（消息 + RPC details 信封 + 零额度头通知），与 buildClassifiedErrorCore 同口径 */
function buildClassifyText(error: unknown, message: string | undefined): string | undefined {
  const rpcEnvelope = buildRpcEnvelopeText(error);
  const zeroAllowanceHeader = getZeroRateLimitHeader(getHeadersFromError(error));
  const zeroAllowanceNotice = zeroAllowanceHeader
    ? formatZeroAllowanceNotice(zeroAllowanceHeader)
    : '';
  const base = rpcEnvelope ? `${message ?? ''}\n${rpcEnvelope}` : message;
  if (zeroAllowanceNotice && !(base ?? '').includes(zeroAllowanceNotice)) {
    return `${base ?? ''}\n${zeroAllowanceNotice}`;
  }
  return base;
}

/**
 * 分类入口：先按状态码/文案分类，再用服务端 x-should-retry 显式裁决覆盖重试标记。
 * 额度上限与认证失败保持不可重试（头不得让计费墙重放，也不得把认证失败置为可重试）。
 */
function buildClassifiedError(error: unknown): AiRuntimeError {
  const classified = buildClassifiedErrorCore(error);
  const verdict = getShouldRetryFromError(error);
  if (verdict === undefined) {
    return classified;
  }
  if (!verdict) {
    classified.retryable = false;
    return classified;
  }
  const statusCode = extractStatusCode(error);
  // info 复核与分类同口径：账单专属文案也按额度墙处理，RPC details 信封一并参与
  const usageLimitKind = classifyUsageLimitKind(
    statusCode,
    buildClassifyText(error, extractErrorBodyText(error)),
  );
  const authFailure =
    statusCode === 401 || statusCode === 403 || classified.code === 'AIRUNTIME_UNAUTHORIZED';
  if (!usageLimitKind && !authFailure) {
    classified.retryable = true;
  }
  return classified;
}

// info 对 streamChat 中的异常进行分类和包装
// info 优先使用 HTTP 状态码分类，回退到文本匹配
// info context 用于日志描述（流式/非流式调用），默认保持原语义
export function classifyStreamError(
  error: unknown,
  elapsed: number,
  context = '流式对话失败',
): never {
  aiLogger.error(
    `[AiRuntimeCore] ${context}: elapsed=${elapsed}ms, error=${String(error)}`,
  );

  throw buildClassifiedError(error);
}

/**
 * 非抛出版错误描述（主进程侧 formatLlmSdkError 友好化语义）：
 * 分类错误 → 用户可读中文消息 + 结构化字段，供事件推送路径（不抛出场景）复用。
 * flags 为结构化处置标志（usageLimit/authError/rateLimited/validation），
 * 与中文分类互补：分类回答"用户看到什么"，flags 回答"系统如何处置"。
 */
export function describeStreamError(
  error: unknown,
  api?: string,
): {
  message: string;
  code: string;
  retryable?: boolean;
  statusCode?: number;
  /** 上游原始错误详情（供事件透传与界面展开，与日志同口径） */
  detail?: string;
  /** 结构化处置标志（供回退链判定与界面分类消费） */
  flags?: StreamErrorFlags;
  /** provider 结束明细（拒答分类/解释；供回合重试层编排推理抽取恢复） */
  stopDetails?: ProviderStopDetails;
} {
  const classified = buildClassifiedError(error);
  const flags = buildStreamErrorFlags(classified.detail ?? classified.message);
  // info 结束明细从错误 cause 链读取：provider 拒答分类（如 reasoning_extraction）随明细透出
  const stopDetails = readProviderStopDetails(error) ?? readProviderStopDetails(classified);
  if (isReasoningExtractionStop(stopDetails)) {
    flags.reasoningExtraction = true;
  }
  // info 签名内容拒绝需要协议上下文：传入 api 时以协议判定覆盖文本级启发式，避免非 Anthropic 误吞
  const signedRejection = isSignedContentRejection(api, {
    status: classified.statusCode,
    message: `${classified.code} ${classified.detail ?? classified.message}`,
  });
  if (api !== undefined) {
    flags.signedContentRejection = signedRejection;
  } else if (signedRejection) {
    flags.signedContentRejection = true;
  }
  return {
    message: classified.message,
    code: signedRejection ? 'AIRUNTIME_SIGNED_CONTENT_REJECTED' : classified.code,
    retryable: classified.retryable,
    statusCode: classified.statusCode,
    detail: classified.detail,
    flags,
    ...(stopDetails ? { stopDetails } : {}),
  };
}
