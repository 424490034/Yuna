// info 与 P8-04 daemon 的接口预留：mcp 是 daemon 的一个 module
// info `call("mcp", "resolve", spec)` 返回 era；attach 由 daemon 打开 unit 隧道
// info P8-04 尚未合并时，工厂明确返回 in-process host；不伪造 daemon 行为

import {
  decodeHostError,
  MCP_MODULE_KIND,
  type JsonRpcError,
  type McpAttachment,
  type McpAttachRequest,
  type McpEra,
  type McpHostAccess,
  type McpResolveReply,
  type McpResolveResult,
  type McpServerSpec,
  type McpTunnel,
  type McpUnitParams,
} from './contract';
import { MCPTransportError } from './errors';
import { localMcpHost } from './local';

// info P8-04 daemon module client 的契约
export interface McpDaemonClient {
  // info 调用 mcp 模块方法
  call<T>(
    module: typeof MCP_MODULE_KIND,
    method: string,
    params?: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<T>;
  // info 打开一个 mcp unit 的隧道（daemon 侧创建或复用 unit）
  open(unit: McpUnitParams, options?: { signal?: AbortSignal }): Promise<McpTunnel>;
  // info daemon 重启后通知所有 attachment 失效
  onReconnect(sink: () => void): () => void;
}

// info daemon 模式 host access
export class DaemonMcpHostAccess implements McpHostAccess {
  readonly shared = true;
  readonly #client: McpDaemonClient;

  constructor(client: McpDaemonClient) {
    this.#client = client;
  }

  // info 通过 daemon call resolve；失败按值返回
  async resolve(spec: McpServerSpec, signal?: AbortSignal): Promise<McpResolveResult> {
    const reply = await this.#client.call<McpResolveReply>(
      MCP_MODULE_KIND,
      'resolve',
      spec,
      { signal },
    );
    if (isResolveError(reply)) throw toTransportError(reply.error);
    return reply;
  }

  // info 通过 daemon 打开 unit 隧道；release 关闭隧道即释放租约
  async attach(request: McpAttachRequest, signal?: AbortSignal): Promise<McpAttachment> {
    const tunnel = await this.#client.open(
      {
        spec: request.spec,
        era: request.era,
        name: request.name,
        idleMs: request.idleMs,
      },
      { signal },
    );
    let released = false;
    return {
      tunnel,
      release: () => {
        if (released) return;
        released = true;
        tunnel.close();
      },
    };
  }

  // info daemon 重启通知
  onReconnect(sink: () => void): () => void {
    return this.#client.onReconnect(sink);
  }
}

// info host 来源模式
export type McpHostMode = 'daemon' | 'local-fallback';

// info host access 与其模式
export interface McpHostSelection {
  access: McpHostAccess;
  mode: McpHostMode;
}

// info 根据 daemon 是否存在选择 host；缺失时明确回退到 in-process
export function createMcpHostAccess(daemon?: McpDaemonClient | null): McpHostSelection {
  if (daemon) return { access: new DaemonMcpHostAccess(daemon), mode: 'daemon' };
  return { access: localMcpHost(), mode: 'local-fallback' };
}

// info resolve 返回是否为错误值
function isResolveError(value: McpResolveReply): value is { error: JsonRpcError } {
  return typeof value === 'object' && value !== null && 'error' in value;
}

// info 把 daemon 错误值还原为传输错误
function toTransportError(error: JsonRpcError): MCPTransportError {
  const host = decodeHostError(error);
  if (!host) {
    return new MCPTransportError({
      transport: 'unknown',
      stage: 'protocol',
      failure: 'json_rpc',
      message: error.message,
      retryable: false,
      code: error.code,
      rpc: error,
    });
  }
  return new MCPTransportError({
    transport: host.transport,
    stage: host.stage,
    failure: host.failure,
    message: error.message,
    retryable: host.retryable,
    code: host.code,
    data: host.data,
    traceId: host.traceId,
    rpc: error,
  });
}

// info 探测 P8-04 daemon 是否可用；未合并且无客户端时返回 undefined
// info 该函数保持纯探测，不创建或启动 daemon
export function detectMcpDaemon(): McpDaemonClient | undefined {
  return undefined;
}

// info 默认 host 选择：daemon 可用则用 daemon，否则 in-process
export function resolveMcpHostAccess(): McpHostSelection {
  return createMcpHostAccess(detectMcpDaemon());
}

// info era 记录辅助：daemon 模式下 era 由 daemon 统一维护
export function isDaemonBacked(access: McpHostAccess): access is DaemonMcpHostAccess {
  return access instanceof DaemonMcpHostAccess;
}

// info 说明当前 host 生命周期归属，便于日志与 UI
export function describeMcpHostMode(mode: McpHostMode, era: McpEra): string {
  return mode === 'daemon'
    ? `daemon mcp host (${era})`
    : `in-process mcp host (${era}); P8-04 daemon 未接入，unit 随会话进程退出`;
}
