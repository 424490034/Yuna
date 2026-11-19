/**
 * connectionErrorClassifyCore — 连接/诊断错误的归因与脱敏纯核心。
 *
 * 口径：
 * - 失败按「表面 + 错误类别」归因，结果稳定且与具体文案解耦；
 * - 脱敏覆盖授权头、键值口令、URI userinfo、私钥块与已知 token 形态；
 * - 只输出可公开的分类结果与有界摘要，不回传原始错误对象。
 */

import { redactCredentials } from '../../core/credentialPatternsCore';

/** 连接表面 */
export type ConnectionSurface = 'lsp' | 'ssh' | 'dap';

/** 连接错误类别 */
export type ConnectionErrorKind =
  | 'spawn-missing'
  | 'permission-denied'
  | 'auth'
  | 'timeout'
  | 'network'
  | 'protocol'
  | 'crash'
  | 'cancelled'
  | 'unknown';

/** 单次失败归因 */
export interface ConnectionErrorClassification {
  /** 连接表面 */
  surface: ConnectionSurface;
  /** 错误类别 */
  kind: ConnectionErrorKind;
  /** 是否值得自动重连 */
  reconnectable: boolean;
  /** 是否应视为能力降级 */
  degraded: boolean;
  /** 可公开的错误码（来自 error.code 或识别出的编码） */
  code?: string;
}

/** 脱敏摘要最大字符数 */
export const CONNECTION_ERROR_TEXT_MAX_CHARS = 240;

/** 读取 error.code（字符串） */
function readErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.trim() ? code.trim() : undefined;
}

/** 读取错误文本（仅用于分类，不持久化原文） */
function readErrorText(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name} ${error.message}`;
  }
  return typeof error === 'string' ? error : String(error ?? '');
}

/** 网络类错误码 */
const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
]);

/** 按错误文本兜底分类 */
function classifyByText(text: string): ConnectionErrorKind {
  const lower = text.toLowerCase();
  if (lower.includes('aborterror') || lower.includes('aborted') || text.includes('取消')) {
    return 'cancelled';
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('network is unreachable') ||
    lower.includes('socket hang up')
  ) {
    return 'network';
  }
  if (
    lower.includes('permission denied (publickey') ||
    lower.includes('authentication failed') ||
    lower.includes('unauthorized') ||
    lower.includes('invalid credentials') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return 'auth';
  }
  if (lower.includes('eacces') || lower.includes('eperm') || lower.includes('permission denied')) {
    return 'permission-denied';
  }
  if (lower.includes('enoent') || lower.includes('command not found') || lower.includes('not found')) {
    return 'spawn-missing';
  }
  if (lower.includes('timeout') || lower.includes('timed out') || text.includes('超时')) {
    return 'timeout';
  }
  if (
    lower.includes('json-rpc') ||
    lower.includes('parse error') ||
    lower.includes('invalid response') ||
    lower.includes('protocol error') ||
    lower.includes('unexpected token')
  ) {
    return 'protocol';
  }
  if (lower.includes('exited') || lower.includes('crashed') || text.includes('退出')) {
    return 'crash';
  }
  return 'unknown';
}

/** 类别对应的重连与降级语义 */
function policyOf(kind: ConnectionErrorKind): { reconnectable: boolean; degraded: boolean } {
  switch (kind) {
    case 'network':
    case 'timeout':
    case 'crash':
      return { reconnectable: true, degraded: false };
    case 'spawn-missing':
    case 'permission-denied':
    case 'auth':
    case 'protocol':
      return { reconnectable: false, degraded: true };
    case 'cancelled':
    case 'unknown':
    default:
      return { reconnectable: false, degraded: false };
  }
}

/**
 * 归因连接/诊断错误。
 * @param input 连接表面与错误
 * @returns 稳定归因（不含原文）
 */
export function classifyConnectionError(input: {
  /** 连接表面 */
  surface: ConnectionSurface;
  /** 错误值 */
  error: unknown;
}): ConnectionErrorClassification {
  const code = readErrorCode(input.error);
  const text = readErrorText(input.error);
  let kind: ConnectionErrorKind;
  if (input.error instanceof Error && input.error.name === 'AbortError') {
    kind = 'cancelled';
  } else if (code === 'ABORT_ERR') {
    kind = 'cancelled';
  } else if (code === 'ENOENT') {
    kind = 'spawn-missing';
  } else if (code === 'EACCES' || code === 'EPERM') {
    kind = 'permission-denied';
  } else if (code && NETWORK_CODES.has(code)) {
    kind = 'network';
  } else {
    kind = classifyByText(text);
  }
  const policy = policyOf(kind);
  return {
    surface: input.surface,
    kind,
    ...policy,
    ...(code ? { code } : {}),
  };
}

/** 去掉控制字符并折叠空白 */
function normalizeText(text: string): string {
  let output = '';
  for (const char of text) {
    const code = char.charCodeAt(0);
    output += code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : char;
  }
  return output.replace(/\s+/g, ' ').trim();
}

/**
 * 脱敏连接错误文本：凭据形态、授权头、URI userinfo、私钥块全部替换为占位符。
 * @param text 原始错误文本
 * @param maxChars 最大字符数
 * @returns 可写日志的脱敏有界文本
 */
export function redactConnectionErrorText(
  text: string,
  maxChars: number = CONNECTION_ERROR_TEXT_MAX_CHARS,
): string {
  if (!text) {
    return '';
  }
  let output = text;
  // info 私钥块整体替换
  output = output.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    '[redacted-private-key]',
  );
  // info URI userinfo 中的密码
  output = output.replace(
    /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
    '$1$2:***@',
  );
  // info Bearer/Basic 授权头
  output = output.replace(
    /\b(authorization|proxy-authorization)\s*[:=]\s*(bearer|basic)?\s*[^\s,;]+/gi,
    '$1: ***',
  );
  // info 键值形态口令/密钥
  output = output.replace(
    /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    '$1=***',
  );
  // info 已知 token 形态二次兜底
  output = redactCredentials(output).text;
  const normalized = normalizeText(output);
  const bounded = Math.max(1, maxChars);
  return normalized.length > bounded ? `${normalized.slice(0, bounded - 1)}…` : normalized;
}
