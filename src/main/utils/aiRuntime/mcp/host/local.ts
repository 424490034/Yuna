// info 进程内 MCP host：无 daemon 时由会话进程自己托管 unit
// info 与 daemon 模式共用 McpEndpoint；按 unit key 查找或创建，用租约计数持有
// info 本进程退出后无人能接管，因此最后一个租约释放时立即停止 unit，避免遗留子进程

import os from 'node:os';
import path from 'node:path';
import {
  MCP_MODULE_KIND,
  mcpIdentity,
  mcpPublicIdentity,
  mcpUnitKey,
  type McpAttachment,
  type McpAttachRequest,
  type McpHostAccess,
  type McpResolveResult,
  type McpServerSpec,
  type McpTunnel,
} from './contract';
import { McpEndpoint } from './endpoint';
import type { McpPeerDeps } from './peer';
import { mcpUpstreams } from './peers';
import { MCP_ERA_RECHECK_MS, McpStore } from './store';
import { spawnNodeChild } from './stdio';

// info 释放后仍忙碌的 unit 轮询间隔
const RELEASE_POLL_MS = 50;

const encoder = new TextEncoder();

// info 内存隧道一端：字节与关闭在后续 microtask 到达另一端
class PipeEnd implements McpTunnel {
  #other: PipeEnd | undefined;
  #onData: ((chunk: Uint8Array) => void) | undefined;
  #onClose: ((reason: string | null) => void) | undefined;
  #buffered: Uint8Array[] = [];
  #closing = false;
  #ended = false;

  // info 创建成对的两端
  static pair(): [PipeEnd, PipeEnd] {
    const a = new PipeEnd();
    const b = new PipeEnd();
    a.#other = b;
    b.#other = a;
    return [a, b];
  }

  // info 写入另一端
  send(data: string | Uint8Array): boolean {
    if (this.#closing) return true;
    const chunk = typeof data === 'string' ? encoder.encode(data) : data;
    const other = this.#other;
    if (other) queueMicrotask(() => other.#receive(chunk));
    return true;
  }

  // info 内存隧道不阻塞
  drained(): Promise<void> {
    return Promise.resolve();
  }

  // info 开始接收；此前缓冲的数据先交付
  start(onData: (chunk: Uint8Array) => void, onClose: (reason: string | null) => void): void {
    if (this.#onData) throw new Error('MCP pipe already started');
    this.#onData = onData;
    this.#onClose = onClose;
    const buffered = this.#buffered;
    this.#buffered = [];
    for (const chunk of buffered) onData(chunk);
    if (this.#ended) onClose(null);
  }

  // info 关闭两端
  close(): void {
    if (this.#closing) return;
    this.#closing = true;
    const other = this.#other;
    queueMicrotask(() => {
      if (other) other.#end();
      this.#end();
    });
  }

  // info 接收数据
  #receive(chunk: Uint8Array): void {
    if (this.#ended) return;
    if (this.#onData) this.#onData(chunk);
    else this.#buffered.push(chunk);
  }

  // info 标记结束
  #end(): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#closing = true;
    this.#onClose?.(null);
  }
}

// info 一个 local unit
interface LocalUnit {
  endpoint: McpEndpoint;
  leases: number;
}

// info LocalMcpHost 构造参数
export interface LocalMcpHostOptions {
  // info 由 host 接管，dispose 时关闭
  store: McpStore;
  // info 上游实现（测试可替换）
  upstreams?: typeof mcpUpstreams;
  // info 子进程启动器（daemon 模式可替换）
  spawn?: McpPeerDeps['spawn'];
  // info 崩溃保护参数（测试可注入更短窗口）
  crashLimit?: number;
  crashWindowMs?: number;
  crashRefusalMs?: number;
}

// info 进程内 MCP host
export class LocalMcpHost implements McpHostAccess {
  readonly shared = false;
  readonly #store: McpStore;
  readonly #upstreams: typeof mcpUpstreams;
  readonly #spawn: McpPeerDeps['spawn'];
  readonly #units = new Map<string, LocalUnit>();
  readonly #stopping = new Set<Promise<void>>();
  readonly #crash: Pick<LocalMcpHostOptions, 'crashLimit' | 'crashWindowMs' | 'crashRefusalMs'>;
  #disposed = false;

  constructor(options: LocalMcpHostOptions) {
    this.#store = options.store;
    this.#upstreams = options.upstreams ?? mcpUpstreams;
    this.#spawn = options.spawn ?? spawnNodeChild;
    this.#crash = {
      crashLimit: options.crashLimit,
      crashWindowMs: options.crashWindowMs,
      crashRefusalMs: options.crashRefusalMs,
    };
  }

  // info 解析 server era：era 记录使用不含凭据的 public identity
  // info modern 永久命中；legacy 超过 7 天复探，server 升级后能重新变为共享
  async resolve(spec: McpServerSpec, signal?: AbortSignal): Promise<McpResolveResult> {
    if (this.#disposed) throw new Error('MCP host is disposed');
    const publicIdentity = mcpPublicIdentity(spec);
    const cached = await this.#store.era(publicIdentity);
    if (cached && (cached.era === 'modern' || Date.now() - cached.probedAt < MCP_ERA_RECHECK_MS)) {
      return { era: cached.era };
    }
    const deps: McpPeerDeps = { spawn: this.#spawn, roots: () => [] };
    const result = await this.#upstreams.probe(spec, deps, signal);
    await this.#store.setEra(publicIdentity, result.era);
    if (result.discover) {
      const ttl = typeof result.discover.ttlMs === 'number' ? result.discover.ttlMs : 0;
      // info public 结果可跨凭据复用；private 结果按带凭据身份隔离
      const cacheKey = result.discover.cacheScope === 'public' ? publicIdentity : mcpIdentity(spec);
      await this.#store.put(cacheKey, 'server/discover', '{}', result.discover, ttl);
    }
    return { era: result.era };
  }

  // info 查找或创建 unit 并 attach
  async attach(request: McpAttachRequest, signal?: AbortSignal): Promise<McpAttachment> {
    signal?.throwIfAborted();
    if (this.#disposed) throw new Error('MCP host is disposed');
    const key = mcpUnitKey(request.spec, request.era, request.instance);
    let unit = this.#units.get(key);
    if (!unit) {
      // info 用可变引用解开 endpoint 与 roots 回调的构造循环
      const holder: { endpoint?: McpEndpoint } = {};
      const deps: McpPeerDeps = {
        spawn: this.#spawn,
        roots: () => holder.endpoint?.roots() ?? [],
      };
      const endpoint = new McpEndpoint({
        unitId: `local:${key}`,
        spec: request.spec,
        era: request.era,
        name: request.name,
        store: this.#store,
        upstreams: this.#upstreams,
        deps,
        idleMs: request.idleMs,
        crashLimit: this.#crash.crashLimit,
        crashWindowMs: this.#crash.crashWindowMs,
        crashRefusalMs: this.#crash.crashRefusalMs,
      });
      holder.endpoint = endpoint;
      unit = { endpoint, leases: 0 };
      this.#units.set(key, unit);
    }
    unit.leases++;
    const [sessionEnd, unitEnd] = PipeEnd.pair();
    unit.endpoint.attach(unitEnd);
    const held = unit;
    let released = false;
    return {
      tunnel: sessionEnd,
      release: () => {
        if (released) return;
        released = true;
        held.leases--;
        this.#collect(key, held);
      },
    };
  }

  // info 进程内 host 不会被替换
  onReconnect(): () => void {
    return () => {};
  }

  // info 停止所有 unit 并关闭 store
  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    const stops = Array.from(this.#units.values(), (unit) => unit.endpoint.stop('host disposed'));
    this.#units.clear();
    await Promise.all([...stops, ...this.#stopping]);
    this.#store.close();
  }

  // info 最后一个租约释放后停止 unit；忙碌时轮询
  #collect(key: string, unit: LocalUnit): void {
    if (unit.leases > 0 || this.#units.get(key) !== unit) return;
    if (unit.endpoint.busy()) {
      const timer = setTimeout(() => this.#collect(key, unit), RELEASE_POLL_MS);
      timer.unref?.();
      return;
    }
    this.#units.delete(key);
    const stopping = unit.endpoint
      .stop('released')
      .catch(() => {})
      .finally(() => this.#stopping.delete(stopping));
    this.#stopping.add(stopping);
  }
}

let host: LocalMcpHost | undefined;

// info 测试环境判定：测试 store 用内存，避免读写用户缓存
function isTestRuntime(): boolean {
  return process.env.JEST_WORKER_ID !== undefined || process.env.NODE_ENV === 'test';
}

// info 进程级 in-process host
export function localMcpHost(): LocalMcpHost {
  if (!host) {
    host = new LocalMcpHost({
      store: isTestRuntime()
        ? McpStore.memory()
        : McpStore.open(path.join(os.homedir(), '.yuna', MCP_MODULE_KIND)),
    });
  }
  return host;
}

// info 停止进程级 host；下一次使用重新创建
export async function disposeLocalMcpHost(): Promise<void> {
  const current = host;
  host = undefined;
  await current?.dispose();
}
