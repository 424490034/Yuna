/**
 * mcpTransportFailureCore — MCP 传输失败分类纯核心
 *
 * 语义：
 * - connect：请求尚未送达服务端（DNS/socket-open/拒绝/不可达），可安全重试；
 * - reset/eof：连接在请求发出后中断，是否已执行由防重放层判定；
 * - timeout/aborted：不可自动重试；
 * - http-status：仅 404/502/503 视为可重试的陈旧会话。
 */

/** 传输失败发生阶段 */
export type McpFailureStage = 'connect' | 'send' | 'receive';

/** 传输失败类别 */
export type McpTransportFailureKind =
  | 'connect'
  | 'reset'
  | 'eof'
  | 'timeout'
  | 'aborted'
  | 'http-status'
  | 'unknown';

/** 失败分类结果 */
export interface McpTransportFailureInfo {
  // info 失败类别
  kind: McpTransportFailureKind;
  // info 是否允许自动重试
  retryable: boolean;
  // info 失败发生阶段
  stage: McpFailureStage;
  // info 原始错误码（存在时）
  code?: string | number;
}

/** DNS 解析失败特征 */
const DNS_PATTERN = /\b(?:ENOTFOUND|EAI_AGAIN|EAI_FAIL)\b/i;
/** socket 打开失败特征 */
const SOCKET_OPEN_PATTERN = /FAILED[\s_-]*TO[\s_-]*OPEN[\s_-]*SOCKET/i;
/** 连接被拒绝特征 */
const REFUSED_PATTERN = /\b(?:ECONNREFUSED|CONNECTIONREFUSED)\b/i;
/** 网络不可达特征 */
const UNREACHABLE_PATTERN = /\b(?:ENETUNREACH|EHOSTUNREACH)\b/i;
/** 连接重置特征 */
const RESET_PATTERN = /\b(?:ECONNRESET|ECONNABORTED)\b/i;
/** 连接关闭/EOF 特征 */
const EOF_PATTERN = /\b(?:EPIPE|EOF|CONNECTION CLOSED|TRANSPORT CLOSED|SOCKET CLOSED|SOCKET HANG UP)\b/i;
/** 超时特征 */
const TIMEOUT_PATTERN = /\b(?:TIMEOUT|TIMED OUT)\b/i;
/** HTTP 状态特征（允许出现在文案任意位置，仅匹配 3 位状态码） */
const HTTP_STATUS_PATTERN = /\bHTTP\s+(\d{3})\b/i;
/** SSE 包装错误特征 */
const SSE_ERROR_PATTERN = /^SSE error\b/i;
/** SSE 文案中的状态码（形如 Non-200 status code (401)） */
const SSE_HTTP_STATUS_PATTERN = /\bstatus code\s*\(?(\d{3})\)?/i;
/** 明确拒绝特征（鉴权/资源类文案不得归入可重试建连类） */
const PERMANENT_HTTP_TEXT_PATTERN = /\b(?:UNAUTHORIZED|FORBIDDEN|NOT[\s_-]?FOUND)\b/i;

/** 可重试的 HTTP 状态码（陈旧会话/网关瞬态） */
const RETRYABLE_HTTP_STATUS = new Set([404, 502, 503]);

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 递归提取错误码（含 cause 链） */
function extractErrorCode(error: unknown, depth = 0): string | number | undefined {
  if (depth > 5 || !isRecord(error)) return undefined;
  const code = error.code;
  if (typeof code === 'string' || typeof code === 'number') return code;
  return extractErrorCode(error.cause, depth + 1);
}

/** 递归提取错误名称（含 cause 链） */
function extractErrorName(error: unknown, depth = 0): string {
  if (depth > 5 || !isRecord(error)) return '';
  if (typeof error.name === 'string') return error.name;
  return extractErrorName(error.cause, depth + 1);
}

/** 提取错误文案（含 cause 链拼接） */
function extractMessage(error: unknown, depth = 0): string {
  if (depth > 5) return '';
  if (typeof error === 'string') return error;
  if (!isRecord(error)) return String(error ?? '');
  const own = typeof error.message === 'string' ? error.message : '';
  const nested = error.cause === undefined ? '' : extractMessage(error.cause, depth + 1);
  return `${own} ${nested}`.trim();
}

/** 递归检查错误链上是否挂载已中止的信号 */
function hasAbortedSignal(error: unknown, depth = 0): boolean {
  if (depth > 5 || !isRecord(error)) return false;
  const signal = error.signal;
  if (isRecord(signal) && signal.aborted === true) return true;
  return hasAbortedSignal(error.cause, depth + 1);
}

/** 判断是否为明确的中止错误（AbortError/ABORT_ERR/中止信号），文案不作为依据 */
function isExplicitAbort(error: unknown): boolean {
  if (extractErrorName(error) === 'AbortError') return true;
  if (extractErrorCode(error) === 'ABORT_ERR') return true;
  return hasAbortedSignal(error);
}

/** 构造分类结果 */
function buildInfo(
  kind: McpTransportFailureKind,
  retryable: boolean,
  stage: McpFailureStage,
  code?: string | number,
): McpTransportFailureInfo {
  return code === undefined
    ? { kind, retryable, stage }
    : { kind, retryable, stage, code };
}

/**
 * 分类 MCP 传输失败。
 * @param error 捕获到的错误
 * @param stage 失败发生阶段
 */
export function classifyMcpTransportFailure(
  error: unknown,
  stage: McpFailureStage,
): McpTransportFailureInfo {
  const code = extractErrorCode(error);
  const normalizedCode = typeof code === 'string' ? code.toUpperCase() : code;
  const message = extractMessage(error);

  // info 错误码优先：连接已建立后的重置/EOF 不能被文案中的 aborted 误判为主动取消
  if (typeof normalizedCode === 'string' && RESET_PATTERN.test(normalizedCode)) {
    return buildInfo('reset', true, stage, code);
  }
  if (typeof normalizedCode === 'string' && EOF_PATTERN.test(normalizedCode)) {
    return buildInfo('eof', true, stage, code);
  }

  // info 主动取消：仅明确的 AbortError/ABORT_ERR/中止信号成立，不自动重试
  if (isExplicitAbort(error)) {
    return buildInfo('aborted', false, stage, code);
  }

  // info 建连类错误：请求未送达服务端，可安全重试
  if (
    (typeof normalizedCode === 'string' &&
      (DNS_PATTERN.test(normalizedCode) ||
        SOCKET_OPEN_PATTERN.test(normalizedCode) ||
        REFUSED_PATTERN.test(normalizedCode) ||
        UNREACHABLE_PATTERN.test(normalizedCode))) ||
    DNS_PATTERN.test(message) ||
    SOCKET_OPEN_PATTERN.test(message) ||
    REFUSED_PATTERN.test(message) ||
    UNREACHABLE_PATTERN.test(message)
  ) {
    return buildInfo('connect', true, stage, code);
  }

  // info 连接重置：请求可能已发出
  if (
    (typeof normalizedCode === 'string' && RESET_PATTERN.test(normalizedCode)) ||
    RESET_PATTERN.test(message)
  ) {
    return buildInfo('reset', true, stage, code);
  }

  // info 连接关闭/EOF
  if (
    (typeof normalizedCode === 'string' && EOF_PATTERN.test(normalizedCode)) ||
    EOF_PATTERN.test(message)
  ) {
    return buildInfo('eof', true, stage, code);
  }

  // info 超时：调用方需人工介入，不自动重试
  if (TIMEOUT_PATTERN.test(message)) {
    return buildInfo('timeout', false, stage, code);
  }

  // info SSE 文案状态码：与 HTTP 状态同等分类，401 等鉴权拒绝不得归入可重试建连
  const sseStatusMatch = SSE_HTTP_STATUS_PATTERN.exec(message);
  if (sseStatusMatch) {
    const status = Number(sseStatusMatch[1]);
    return buildInfo('http-status', RETRYABLE_HTTP_STATUS.has(status), stage, status);
  }

  // info SSE 无状态码的建连失败：EventSource 会丢失底层原因，按建连类可重试处理
  if (SSE_ERROR_PATTERN.test(message) && !PERMANENT_HTTP_TEXT_PATTERN.test(message)) {
    return buildInfo('connect', true, stage, code);
  }

  // info HTTP 状态：仅陈旧的 404/502/503 允许重试
  const statusMatch = HTTP_STATUS_PATTERN.exec(message);
  if (statusMatch) {
    const status = Number(statusMatch[1]);
    return buildInfo('http-status', RETRYABLE_HTTP_STATUS.has(status), stage, status);
  }
  if (typeof normalizedCode === 'number' && normalizedCode >= 100 && normalizedCode <= 599) {
    return buildInfo(
      'http-status',
      RETRYABLE_HTTP_STATUS.has(normalizedCode),
      stage,
      normalizedCode,
    );
  }

  // info 通用网络建连文案（无结构化错误码时兜底）
  // info 明确鉴权/资源拒绝不得归入可重试建连类
  if (
    !PERMANENT_HTTP_TEXT_PATTERN.test(message) &&
    /\b(?:FETCH FAILED|NOT CONNECTED|CONNECTION FAILED)\b/i.test(message)
  ) {
    return buildInfo('connect', true, stage, code);
  }

  return buildInfo('unknown', false, stage, code);
}

/** 是否属于可自动重试的建连失败（DNS/socket-open/拒绝/不可达） */
export function isRetryableMcpConnectFailure(error: unknown): boolean {
  const info = classifyMcpTransportFailure(error, 'connect');
  return info.kind === 'connect' && info.retryable;
}
