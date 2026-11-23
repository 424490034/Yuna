/**
 * MCP OAuth 刷新失败分类与凭据脱敏纯核心。
 *
 * 口径：
 * - 凭据已失效（invalid_grant/invalid_token/revoked/token 端点 401/403）不再重试；
 * - 网络/限流/服务端瞬态保留 token，允许以原身份重试一次；
 * - 静默路径无法交互授权时单独分类，401 下清理失效 token；
 * - 诊断文本复用 host 传输错误脱敏，不把凭据写进日志。
 */

import { mcpIdentity, mcpPublicIdentity, type McpRemoteSpec } from './host/contract';
import { sanitizeDiagnosticText } from './host/errors';

// info 刷新失败分类
export type McpOAuthRefreshFailureKind =
  | 'definitive'
  | 'transient'
  | 'interaction-required'
  | 'cancelled';

// info 刷新失败信息
export interface McpOAuthRefreshFailure {
  // info 失败类别
  kind: McpOAuthRefreshFailureKind;
  // info 是否值得用原 token 再试一次
  retryable: boolean;
  // info 已脱敏的说明
  reason: string;
  // info token 端点返回的 HTTP 状态（存在时）
  status?: number;
}

// info 取消特征
const CANCELLED_PATTERN = /\b(?:abort(?:ed)?|cancelled|canceled)\b/i;
// info 凭据已失效特征
const DEFINITIVE_PATTERN =
  /invalid_grant|invalid_token|unauthorized_client|\brevoked\b|refresh[\s_]?token.*(?:expired|invalid|revoked)|token.*revoked/i;
// info 静默路径无法完成交互授权
const INTERACTION_PATTERN = /requires interactive authorization|silent OAuth provider|需要交互授权/i;
// info 暂时性失败特征（网络/限流/服务端瞬态）
const TRANSIENT_PATTERN =
  /timeout|timed out|network|fetch failed|ECONN(?:REFUSED|RESET|ABORTED)|ETIMEDOUT|ETIMEOUT|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|FAILED[\s_-]*TO[\s_-]*OPEN[\s_-]*SOCKET|EAI_AGAIN|socket hang up|\b(?:408|425|429|5\d{2})\b|rate.?limit|too many requests|temporar|unavailable/i;
// info 鉴权状态码特征
const AUTH_STATUS_PATTERN = /\b(?:401|403)\b/;

// info 读取错误链文本
function readErrorText(error: unknown, depth = 0): string {
  if (depth > 5) return '';
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object') return String(error ?? '');
  const record = error as Record<string, unknown>;
  const own = typeof record.message === 'string' ? record.message : '';
  const nested = record.cause === undefined ? '' : readErrorText(record.cause, depth + 1);
  return `${own} ${nested}`.trim();
}

// info 读取错误链上的 HTTP 状态
function readErrorStatus(error: unknown, depth = 0): number | undefined {
  if (depth > 5 || !error || typeof error !== 'object') return undefined;
  const record = error as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'code'] as const) {
    const value = record[key];
    if (typeof value === 'number' && value >= 100 && value <= 599) return value;
  }
  return readErrorStatus(record.cause, depth + 1);
}

// info 判断是否主动取消
function isCancelledError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as Record<string, unknown>;
  if (record.name === 'AbortError' || record.code === 'ABORT_ERR') return true;
  return CANCELLED_PATTERN.test(readErrorText(error));
}

// info 从错误文本兜底读取 HTTP 状态
function readHttpStatusFromText(text: string): number | undefined {
  const match =
    /\bHTTP\s+(\d{3})\b/i.exec(text) ??
    /\bstatus code\s*\(?(\d{3})\)?/i.exec(text) ??
    /\b(400|401|403|429|5\d{2})\b/.exec(text);
  if (!match) return undefined;
  return Number(match[1]);
}

/**
 * 分类一次 OAuth 刷新失败。
 *
 * @param error 刷新抛出的错误
 * @returns 失败分类与脱敏说明
 */
export function classifyMcpOAuthRefreshFailure(error: unknown): McpOAuthRefreshFailure {
  const text = readErrorText(error);
  const status = readErrorStatus(error) ?? readHttpStatusFromText(text);
  if (isCancelledError(error)) {
    return { kind: 'cancelled', retryable: false, reason: 'OAuth 刷新已取消' };
  }
  if (INTERACTION_PATTERN.test(text)) {
    return {
      kind: 'interaction-required',
      retryable: false,
      reason: 'OAuth 需要重新交互授权',
      ...(status === undefined ? {} : { status }),
    };
  }
  if (DEFINITIVE_PATTERN.test(text)) {
    return {
      kind: 'definitive',
      retryable: false,
      reason: `OAuth 凭据已失效：${sanitizeDiagnosticText(text)}`,
      ...(status === undefined ? {} : { status }),
    };
  }
  // info token 端点返回 4xx 鉴权拒绝时，刷新已无恢复空间
  if (status === 400 || status === 401 || status === 403) {
    return {
      kind: 'definitive',
      retryable: false,
      reason: `OAuth 刷新被拒绝（HTTP ${status}）：${sanitizeDiagnosticText(text)}`,
      status,
    };
  }
  if (status !== undefined && (status === 429 || status >= 500)) {
    return {
      kind: 'transient',
      retryable: true,
      reason: `OAuth 刷新暂时失败（HTTP ${status}）：${sanitizeDiagnosticText(text)}`,
      status,
    };
  }
  if (TRANSIENT_PATTERN.test(text)) {
    return {
      kind: 'transient',
      retryable: true,
      reason: `OAuth 刷新暂时失败：${sanitizeDiagnosticText(text)}`,
      ...(status === undefined ? {} : { status }),
    };
  }
  // info 未知失败按暂时失败处理：保留 token 并仅重试一次
  return {
    kind: 'transient',
    retryable: true,
    reason: `OAuth 刷新未确定失败：${sanitizeDiagnosticText(text)}`,
    ...(status === undefined ? {} : { status }),
  };
}

/**
 * 从工具/连接错误中提取 401/403。
 *
 * @param error 捕获到的错误
 * @returns HTTP 状态；非鉴权失败返回 undefined
 */
export function extractMcpAuthStatus(error: unknown): number | undefined {
  const status = readErrorStatus(error);
  if (status === 401 || status === 403) return status;
  const text = readErrorText(error);
  if (AUTH_STATUS_PATTERN.test(text)) {
    return text.includes('403') || /\bForbidden\b/i.test(text) ? 403 : 401;
  }
  if (/\bUnauthorized\b/i.test(text)) return 401;
  if (/\bForbidden\b/i.test(text)) return 403;
  return undefined;
}

// info 判断是否为需要刷新凭据的鉴权状态
export function isMcpAuthFailureStatus(status: number | undefined): status is 401 | 403 {
  return status === 401 || status === 403;
}

// info 判断失败后是否清理已存 token
export function shouldClearMcpOAuthTokens(
  failure: McpOAuthRefreshFailure,
  status: number | undefined,
): boolean {
  if (failure.kind === 'definitive') return true;
  // info 无 refresh_token 且服务端 401，旧 access token 已无价值，清理以避免持续重放
  return failure.kind === 'interaction-required' && status === 401;
}

/**
 * 判断一次刷新是否更换了 server 身份。
 *
 * @param before 刷新前 spec
 * @param after 刷新后 spec
 * @returns 公共身份不变但凭据身份变化时为 true
 */
export function didMcpAuthIdentityRotate(before: McpRemoteSpec, after: McpRemoteSpec): boolean {
  return mcpPublicIdentity(before) === mcpPublicIdentity(after) && mcpIdentity(before) !== mcpIdentity(after);
}

/**
 * 生成携带新 access token 的远程 spec。
 *
 * @param spec 原远程 spec
 * @param accessToken 新 access token
 * @returns 替换 Authorization 后的 spec
 */
export function withMcpAccessToken(spec: McpRemoteSpec, accessToken: string): McpRemoteSpec {
  return {
    ...spec,
    headers: { ...spec.headers, Authorization: `Bearer ${accessToken}` },
  };
}

// info 复用 host 诊断脱敏，供会话层日志与 UI 使用
export function sanitizeMcpOAuthDiagnostic(value: string): string {
  return sanitizeDiagnosticText(value);
}
