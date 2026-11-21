// info MCP host 传输错误：保留失败分类，供会话区分“可重试”与“可能已到达服务端”
// info 错误消息与 data 都做凭据脱敏，避免进入日志或 UI

import { isRecord, type JsonRpcError, type McpHostErrorLike } from './contract';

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
// info 脱敏模式：Bearer/Basic 凭据、查询串凭据、键值凭据
const BEARER = /\b(Bearer|Basic)\s+(?![\w.~+/-]+\s*=\s*")[^\s,;]+/gi;
const QUERY_SECRET = /([?&](?:access[-_]?token|api[-_]?key|key|token|secret|password)=)[^&#\s]+/gi;
const KEY_VALUE_SECRET =
  /((?:authorization|api[-_]?key|private[-_]?key|access[-_]?key|token|secret|passw(?:or)?d|pwd|credential)\s*[:=]\s*)[^\s,;}]+/gi;

// info 文本脱敏并截断
export function sanitizeDiagnosticText(value: string, maxChars = MAX_MESSAGE_CHARS): string {
  return value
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

// info JSON-RPC data 脱敏序列化
function serializeData(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  try {
    const text = JSON.stringify(value);
    return text.length <= 2000 ? text : `${text.slice(0, 1936)}...`;
  } catch {
    return undefined;
  }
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
