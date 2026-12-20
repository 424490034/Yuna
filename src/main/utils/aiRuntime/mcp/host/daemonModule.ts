// info 守护进程 mcp 模块：把 MCP host 的每个上游 server 注册为独立 daemon unit
// info 模块只做接入与编排，连接、缓存、崩溃保护由既有 McpEndpoint 承担

import type {
  DaemonModule,
  ModuleClient,
  ModuleContext,
  ModuleExit,
  ModuleOpen,
  ModuleTunnel,
  ModuleUnit,
} from '../../ide/services/daemon/unified/module';
import type { ModuleLogger } from '../../ide/services/daemon/unified/moduleLogCore';
import type { UnitPolicy } from '../../ide/services/daemon/unified/protocol';
import {
  encodeHostError,
  MCP_MODULE_KIND,
  MCP_MODULE_VERSION,
  MCP_RESOLVE_METHOD,
  mcpIdentity,
  mcpPublicIdentity,
  type McpResolveReply,
  type McpResolveResult,
  type McpServerSpec,
  type McpTunnel,
  type McpUnitParams,
} from './contract';
import { readSpec, readUnitParams } from './daemonModuleParams';
import { McpEndpoint } from './endpoint';
import { normalizeMCPTransportError } from './errors';
import type { McpPeerDeps } from './peer';
import { mcpUpstreams } from './peers';
import { spawnNodeChild } from './stdio';
import { MCP_ERA_RECHECK_MS, McpStore } from './store';

// info 模块级共享 store：era 记录与缓存跨 unit 共享
let store: McpStore | undefined;

// info 上游依赖：daemon 进程内直接管理子进程
function peerDeps(): McpPeerDeps {
  return { spawn: spawnNodeChild, roots: () => [] };
}

// info 读取 discover 结果的 TTL
function ttlOf(discover: Record<string, unknown>): number {
  const ttl = discover.ttlMs;
  return typeof ttl === 'number' && Number.isFinite(ttl) ? ttl : 0;
}

// info 解析 server era，命中 store 时直接返回；era 键使用 public identity
async function resolveEra(spec: McpServerSpec): Promise<McpResolveResult> {
  if (!store) throw new Error('mcp module is not initialized');
  const publicIdentity = mcpPublicIdentity(spec);
  const cached = await store.era(publicIdentity);
  if (cached && (cached.era === 'modern' || Date.now() - cached.probedAt < MCP_ERA_RECHECK_MS)) {
    return { era: cached.era };
  }
  const result = await mcpUpstreams.probe(spec, peerDeps());
  await store.setEra(publicIdentity, result.era);
  if (result.discover) {
    const cacheKey = result.discover.cacheScope === 'public' ? publicIdentity : mcpIdentity(spec);
    await store.put(cacheKey, 'server/discover', '{}', result.discover, ttlOf(result.discover));
  }
  return { era: result.era };
}

// info 把模块隧道适配为 MCP 隧道：关闭原因统一为 null
function mcpTunnelOf(tunnel: ModuleTunnel): McpTunnel {
  return {
    send: (data) => tunnel.send(data),
    drained: () => tunnel.drained(),
    start: (onData, onClose) => tunnel.start(onData, () => onClose(null)),
    close: () => tunnel.close(),
  };
}

// info 一个上游 server 的 daemon unit
class McpDaemonUnit implements ModuleUnit {
  // info 展示标签
  readonly label: string;
  // info 模型：打开即就绪，需要时惰性启动上游
  readonly ready = Promise.resolve();
  // info 退出承诺
  readonly exited: Promise<ModuleExit>;
  // info 实际 host
  readonly #endpoint: McpEndpoint;
  // info 参数快照，供换届重建
  readonly #state: McpUnitParams;
  // info 退出结算器
  #settleExit: (exit: ModuleExit) => void = () => undefined;
  // info 是否已停止
  #stopped = false;
  // info 统一日志写入器
  #log: ModuleLogger | undefined;

  constructor(endpoint: McpEndpoint, state: McpUnitParams) {
    this.#endpoint = endpoint;
    this.#state = state;
    this.label = `mcp ${state.name}`;
    this.exited = new Promise<ModuleExit>((resolve) => {
      this.#settleExit = resolve;
    });
  }

  // info 绑定统一日志
  bindLogger(logger: ModuleLogger): void {
    this.#log = logger;
  }

  // info 当前上游进程
  pids(): number[] {
    const pid = this.#endpoint.status().pid;
    return typeof pid === 'number' && pid > 0 ? [pid] : [];
  }

  // info 是否有在途请求
  busy(): boolean {
    return this.#endpoint.busy();
  }

  // info 挂载会话隧道
  attach(tunnel: ModuleTunnel): void {
    this.#endpoint.attach(mcpTunnelOf(tunnel));
  }

  // info 停止 unit 并关闭上游
  async stop(reason: string): Promise<void> {
    if (this.#stopped) return;
    this.#stopped = true;
    await this.#endpoint.stop(reason);
    this.#log?.info(`upstream stopped: ${reason}`);
    this.#settleExit({ exitCode: 0, reason });
  }

  // info 换届快照
  snapshot(): unknown {
    return { ...this.#state };
  }
}

// info 守护进程 mcp 模块
export const mcpDaemonModule: DaemonModule = {
  kind: MCP_MODULE_KIND,
  version: MCP_MODULE_VERSION,
  // info 未被租用时按 idleMs 停止；上游崩溃由 endpoint 自身保护
  policy(params: unknown): UnitPolicy {
    const unit = readUnitParams(params);
    return {
      hold: 'leases',
      idleMs: Math.max(0, unit.idleMs),
      onIdle: 'stop',
      restart: 'no',
      survive: 'none',
    };
  },
  // info 打开共享 store
  init(context: ModuleContext): void {
    store = McpStore.open(context.stateDir);
  },
  // info 新建一个上游 unit
  open(context: ModuleContext, request: ModuleOpen): ModuleUnit {
    if (!store) throw new Error('mcp module is not initialized');
    const params = readUnitParams(request.params);
    context.log?.info(`upstream ${params.name} transport=${params.spec.transport}`);
    const endpoint = new McpEndpoint({
      unitId: request.unitId,
      spec: params.spec,
      era: params.era,
      name: params.name,
      store,
      upstreams: mcpUpstreams,
      deps: peerDeps(),
      idleMs: params.idleMs,
    });
    return new McpDaemonUnit(endpoint, params);
  },
  // info resolve 保持错误按值返回，供客户端还原结构化失败
  async call(
    _context: ModuleContext,
    method: string,
    params: unknown,
    _client: ModuleClient,
  ): Promise<unknown> {
    if (method !== MCP_RESOLVE_METHOD) throw new Error(`unknown mcp method: ${method}`);
    const spec = readSpec(params);
    let reply: McpResolveReply;
    try {
      reply = { era: (await resolveEra(spec)).era };
    } catch (error) {
      const failure = normalizeMCPTransportError(error, {
        transport: spec.transport === 'stdio' ? 'stdio' : 'http',
        stage: 'connect',
      });
      reply = { error: encodeHostError(failure) };
    }
    return reply;
  },
  // info 换届后重建 unit；上游按需重新启动
  async restore(
    _context: ModuleContext,
    request: Omit<ModuleOpen, 'client' | 'params'>,
    state: unknown,
  ): Promise<ModuleUnit | undefined> {
    if (!store) return undefined;
    let params: McpUnitParams;
    try {
      params = readUnitParams(state);
    } catch {
      return undefined;
    }
    const endpoint = new McpEndpoint({
      unitId: request.unitId,
      spec: params.spec,
      era: params.era,
      name: params.name,
      store,
      upstreams: mcpUpstreams,
      deps: peerDeps(),
      idleMs: params.idleMs,
    });
    return new McpDaemonUnit(endpoint, params);
  },
  // info 关闭共享 store
  async dispose(): Promise<void> {
    store?.close();
    store = undefined;
  },
};
