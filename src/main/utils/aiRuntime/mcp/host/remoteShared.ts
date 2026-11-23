// info 远程上游共用工具：延迟对象、失败构造、参数进度标记、状态错误解析
// info 所有失败都保留失败阶段与可重试性，供会话区分“可重试”与“可能已执行”

import { isRecord } from './contract';
import {
  abortReason,
  classifyTransportError,
  createMCPJsonRpcError,
  jsonRpcErrorOf,
  MCPTransportError,
} from './errors';

// info 参数名映射：现代流式 HTTP 把这些参数镜像到 `Mcp-Name`
export const NAME_PARAM: Record<string, 'name' | 'uri'> = {
  'tools/call': 'name',
  'prompts/get': 'name',
  'resources/read': 'uri',
};

// info 简单延迟对象
export function deferred<T>(): { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// info 取消原因转错误
export function abortError(signal: AbortSignal): Error {
  return abortReason(signal);
}

// info 响应格式错误
export function malformedResponse(message: string): MCPTransportError {
  return new MCPTransportError({
    transport: 'http',
    stage: 'decode',
    failure: 'malformed_response',
    message,
    retryable: false,
  });
}

// info 请求未收到响应
export function missingResponse(id: string | number): MCPTransportError {
  return new MCPTransportError({
    transport: 'http',
    stage: 'receive',
    failure: 'eof',
    message: `No response received for request ID ${id}`,
    retryable: false,
  });
}

// info 未连接
export function notConnected(): MCPTransportError {
  return new MCPTransportError({
    transport: 'http',
    stage: 'connect',
    failure: 'closed',
    message: 'Transport not connected',
    retryable: true,
  });
}

// info 连接已关闭
export function closedError(message: string): MCPTransportError {
  return new MCPTransportError({
    transport: 'http',
    stage: 'receive',
    failure: 'closed',
    message,
    retryable: false,
  });
}

// info 归一化远程失败
export function remoteFailure(
  error: unknown,
  stage: 'connect' | 'send' | 'receive' | 'decode',
): MCPTransportError {
  return classifyTransportError(error, { transport: 'http', stage });
}

// info 给请求参数加进度标记（保留调用方 `_meta`）
export function withProgressToken(
  params: Record<string, unknown> | undefined,
  token: string | number,
): Record<string, unknown> {
  const meta = isRecord(params?._meta) ? params._meta : {};
  return { ...(params ?? {}), _meta: { ...meta, progressToken: token } };
}

// info 把任意结果归一为对象
export function recordResult(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : { value };
}

// info 编码 `Mcp-Name` 头：非可见 ASCII 用 base64 哨兵包裹
export function encodeMcpHeaderValue(value: string): string {
  if (/^(?:[\x21-\x7e](?:[\x20-\x7e\t]*[\x21-\x7e])?)?$/.test(value) && !/^=\?base64\?.*\?=$/.test(value)) {
    return value;
  }
  return `=?base64?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

// info 从 JSON-RPC 响应中取结果；batch 时按期望 id 匹配
export function resultRecord(value: unknown, expectedId?: string | number): Record<string, unknown> {
  const messages = Array.isArray(value) ? value : [value];
  for (const message of messages) {
    if (!isRecord(message)) continue;
    if (expectedId !== undefined && message.id !== expectedId) continue;
    if (!('result' in message) && !('error' in message)) continue;
    if (message.error !== undefined) {
      const rpc = jsonRpcErrorOf(message.error);
      if (!rpc) throw malformedResponse('Malformed JSON-RPC error response');
      throw createMCPJsonRpcError('http', rpc);
    }
    return recordResult(message.result);
  }
  throw malformedResponse('Malformed JSON-RPC response');
}

// info 非 2xx 响应的错误：保留状态码与 WWW-Authenticate，现代模式下优先还原 server 自身错误
export async function statusErrorOf(
  response: Response,
  mode: 'modern' | 'legacy',
): Promise<MCPTransportError> {
  const status = response.status;
  const text = await response.text().catch(() => '');
  const www = response.headers.get('WWW-Authenticate');
  const authServer = response.headers.get('Mcp-Auth-Server');
  const hints = [www ? `WWW-Authenticate: ${www}` : '', authServer ? `Mcp-Auth-Server: ${authServer}` : '']
    .filter((part) => part.length > 0)
    .join('; ');
  const statusFailure = new MCPTransportError({
    transport: 'http',
    stage: 'receive',
    failure: 'http_status',
    message: `HTTP ${status}: ${text}${hints ? ` [${hints}]` : ''}`,
    retryable: status === 404 || status === 502 || status === 503,
    code: status,
    data: www ? JSON.stringify({ wwwAuthenticate: www }) : undefined,
  });
  if (mode === 'legacy' || status === 401 || status === 403) return statusFailure;
  try {
    const parsed: unknown = JSON.parse(text);
    const rpc = isRecord(parsed) ? jsonRpcErrorOf(parsed.error) : undefined;
    if (!rpc) return statusFailure;
    const rpcFailure = createMCPJsonRpcError('http', rpc);
    return new MCPTransportError({
      transport: rpcFailure.transport,
      stage: rpcFailure.stage,
      failure: rpcFailure.failure,
      message: rpcFailure.message,
      retryable: false,
      code: rpcFailure.code,
      data: rpcFailure.data,
      traceId: rpcFailure.traceId,
      rpc: rpcFailure.rpc,
      cause: statusFailure,
    });
  } catch {
    return statusFailure;
  }
}
