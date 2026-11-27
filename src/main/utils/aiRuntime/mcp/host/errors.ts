// info MCP host 传输错误：保留失败分类，供会话区分“可重试”与“可能已到达服务端”
// info 错误消息与 data 都做凭据脱敏，避免进入日志或 UI

import { isRecord, type JsonRpcError, type McpHostErrorLike } from './contract';
import { classifyMcpTransportFailure, type McpTransportFailureKind } from '../mcpTransportFailureCore';
import { serializeMcpErrorData } from '../mcpErrorDataSanitizeCore';

// info 传输类型
export type MCPTransportKind = 'http' | 'stdio' | 'unknown';

// info 失败阶段
export type MCPFailureStage = 'connect' | 'send' | 'receive' | 'decode' | 'protocol';

// info 稳定失败分类
export type MCPFailureClass =
  | 'connect'
  | 'timeout'
  | 'eof'
  | 'reset'
  | 'malformed_response'
  | 'json_rpc'
  | 'http_status'
  | 'closed'
  | 'unknown';

// info 构造参数
export interface MCPTransportErrorOptions {
  transport: MCPTransportKind;
  stage: MCPFailureStage;
  failure: MCPFailureClass;
  message: string;
  retryable: boolean;
  code?: string | number;
  data?: string;
  traceId?: string;
  rpc?: JsonRpcError;
  cause?: unknown;
}

// info 消息最大长度
const MAX_MESSAGE_CHARS = 1000;
// info 错误 data 单个字符串值最大长度
const MAX_DATA_STRING_CHARS = 256;
// info 脱敏模式：Bearer/Basic 凭据、JSON 凭据、查询串凭据、键值凭据
const BEARER = /\b(Bearer|Basic)\s+(?![\w.~+/-]+\s*=\s*")[^\s,;]+/gi;
const JSON_SECRET =
  /("(?:access_token|refresh_token|id_token|token|client_secret|authorization|api_key|secret|password|authorization_code|code_verifier)"\s*:\s*")[^"]*(")/gi;
const QUERY_SECRET =
  /([?&](?:access[-_]?token|refresh[-_]?token|id[-_]?token|token|api[-_]?key|key|secret|client[-_]?secret|password|code|code[-_]?verifier|state)=)[^&#\s]+/gi;
const KEY_VALUE_SECRET =
  /((?:authorization|access[-_]?token|refresh[-_]?token|id[-_]?token|token|api[-_]?key|private[-_]?key|access[-_]?key|client[-_]?secret|secret|passw(?:or)?d|pwd|credential|authorization[-_]?code|code[-_]?verifier)\s*[:=]\s*)[^\s,;}]+/gi;

// info 文本脱敏并截断
export function sanitizeDiagnosticText(value: string, maxChars = MAX_MESSAGE_CHARS): string {
  return value
    .replace(JSON_SECRET, '$1[redacted]$2')
    .replace(BEARER, '$1 [redacted]')
    .replace(QUERY_SECRET, '$1[redacted]')
    .replace(KEY_VALUE_SECRET, '$1[redacted]')
    .slice(0, maxChars)
    .trim();
}

// info 传输错误类型
export class MCPTransportError extends Error implements McpHostErrorLike {
  readonly transport: MCPTransportKind;
  readonly stage: MCPFailureStage;
  readonly failure: MCPFailureClass;
  readonly retryable: boolean;
  readonly code: string | number | undefined;
  readonly data: string | undefined;
  readonly traceId: string | undefined;
  // info server 原始 JSON-RPC 错误：host 原样转发给会话
  readonly rpc: JsonRpcError | undefined;

  constructor(options: MCPTransportErrorOptions) {
    super(
      sanitizeDiagnosticText(options.message),
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = 'MCPTransportError';
    this.transport = options.transport;
    this.stage = options.stage;
    this.failure = options.failure;
    this.retryable = options.retryable;
    this.code = options.code;
    this.data = options.data;
    this.traceId = options.traceId;
    this.rpc = options.rpc;
  }
}

// info 把 server 的 JSON-RPC 错误包装为 transport error
export function createMCPJsonRpcError(transport: MCPTransportKind, error: JsonRpcError): MCPTransportError {
  return new MCPTransportError({
    transport,
    stage: 'protocol',
    failure: 'json_rpc',
    message: `MCP error ${error.code}: ${error.message}`,
    retryable: false,
    code: error.code,
    data: serializeData(error.data),
    rpc: error,
  });
}

// info JSON-RPC data 按键名递归脱敏后序列化（保留结构）
function serializeData(value: unknown): string | undefined {
  return serializeMcpErrorData(value, {
    sanitizeText: (text) => sanitizeDiagnosticText(text, MAX_DATA_STRING_CHARS),
  });
}

// info 任意异常归一化为 MCPTransportError
export function normalizeMCPTransportError(
  error: unknown,
  context: { transport: MCPTransportKind; stage: MCPFailureStage },
): MCPTransportError {
  if (error instanceof MCPTransportError) return error;
  if (isRecord(error) && typeof error.code === 'number' && typeof error.message === 'string') {
    return createMCPJsonRpcError(context.transport, {
      code: error.code,
      message: error.message,
      data: error.data,
    });
  }
  const message = error instanceof Error ? error.message : String(error);
  return new MCPTransportError({
    transport: context.transport,
    stage: context.stage,
    failure: 'unknown',
    message,
    retryable: true,
    cause: error,
  });
}

// info 解析 JSON-RPC 错误对象；非法结构返回 undefined
export function jsonRpcErrorOf(value: unknown): JsonRpcError | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.code !== 'number' || typeof value.message !== 'string') return undefined;
  return { code: value.code, message: value.message, data: value.data };
}

// info 传输失败类别映射到 host 的稳定失败分类
function hostFailureOf(kind: McpTransportFailureKind): MCPFailureClass {
  switch (kind) {
    case 'connect':
      return 'connect';
    case 'reset':
      return 'reset';
    case 'eof':
      return 'eof';
    case 'timeout':
      return 'timeout';
    case 'aborted':
      return 'closed';
    case 'http-status':
      return 'http_status';
    default:
      return 'unknown';
  }
}

// info 用既有失败分类核心归一化任意异常，保留可重试性与错误码
export function classifyTransportError(
  error: unknown,
  context: { transport: MCPTransportKind; stage: MCPFailureStage },
): MCPTransportError {
  if (error instanceof MCPTransportError) return error;
  const message = error instanceof Error ? error.message : String(error);
  // info 解码失败意味着响应已到达但格式非法，不允许自动重放
  if (context.stage === 'decode' || error instanceof SyntaxError) {
    return new MCPTransportError({
      transport: context.transport,
      stage: 'decode',
      failure: 'malformed_response',
      message,
      retryable: false,
      cause: error,
    });
  }
  const info = classifyMcpTransportFailure(error, context.stage === 'connect' ? 'connect' : 'send');
  return new MCPTransportError({
    transport: context.transport,
    stage: context.stage,
    failure: hostFailureOf(info.kind),
    message,
    retryable: info.retryable,
    code: info.code,
    cause: error,
  });
}

// info 标记为不可重试：请求已被服务端接收后失败，自动重放可能重复执行
export function nonRetryableMCPTransportError(error: MCPTransportError): MCPTransportError {
  if (!error.retryable) return error;
  return new MCPTransportError({
    transport: error.transport,
    stage: error.stage,
    failure: error.failure,
    message: error.message,
    retryable: false,
    code: error.code,
    data: error.data,
    traceId: error.traceId,
    rpc: error.rpc,
    cause: error,
  });
}

// info 中止原因转为 Error
export function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('Aborted');
}

// info 上游已消失的错误
export function lostUpstreamError(kind: MCPTransportKind): MCPTransportError {
  return new MCPTransportError({
    transport: kind,
    stage: 'receive',
    failure: 'closed',
    message: 'MCP upstream went away',
    retryable: false,
  });
}
