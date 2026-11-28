import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { AgentMeshRoom } from './meshAgentsModuleCore';
import {
  AgentMesh,
  type AgentMeshOptions,
  type MeshDaemonClient,
  type MeshLocalDelivery,
  type MeshOpenRequest,
  type MeshTunnel,
} from './meshCore';
import type { ModuleUnit, ModuleTunnel } from '../services/daemon/unified/module';
import type { IrcDeliveryReceipt } from './ircBusCore';
import type { MeshState } from './meshProtocolCore';
import { writeSidecar } from './sidecarCore';

// info 空名单状态
function emptyState(): MeshState {
  return { sessionFile: '/s/root.jsonl', status: 'running', agents: [] };
}

// info 把发送数据统一为字节
function toBytes(data: string | Uint8Array): Uint8Array {
  return typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
}

// info 建立一对连通的客户端/守护进程隧道
function createPair(pid: number, connectionId: string): { client: MeshTunnel; server: ModuleTunnel } {
  // info 客户端接收回调
  let toClient: ((chunk: Uint8Array) => void) | undefined;
  // info 守护进程接收回调
  let toServer: ((chunk: Uint8Array) => void) | undefined;
  // info 客户端关闭回调
  let closeClient: ((reason: string | null) => void) | undefined;
  // info 守护进程关闭回调
  let closeServer: (() => void) | undefined;
  // info 关闭标记
  let closed = false;
  const closeBoth = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    closeClient?.(null);
    closeServer?.();
  };
  const client: MeshTunnel = {
    send: (data) => {
      if (closed) {
        return false;
      }
      toServer?.(toBytes(data));
      return true;
    },
    start: (onData, onClose) => {
      toClient = onData;
      closeClient = onClose;
    },
    close: closeBoth,
  };
  const server: ModuleTunnel = {
    client: { connectionId, pid, build: 'test' },
    send: (data) => {
      if (closed) {
        return false;
      }
      toClient?.(toBytes(data));
      return true;
    },
    drained: async () => undefined,
    start: (onData, onClose) => {
      toServer = onData;
      closeServer = onClose;
    },
    close: closeBoth,
  };
  return { client, server };
}

// info 测试守护进程：按项目目录管理 room 单位
function createDaemon(options?: { caps?: Record<string, number> }) {
  // info 项目目录 -> room 单位
  const rooms = new Map<string, ModuleUnit>();
  // info 已创建客户端
  const clients = new Set<FakeClient>();
  // info 连接序号
  let sequence = 0;
  // info 单个实例客户端
  class FakeClient implements MeshDaemonClient {
    readonly welcome = { caps: options?.caps ?? { agents: 2 } };
    private readonly reconnect = new Set<() => void>();
    released: string[] = [];
    constructor(private readonly pid: number) {}
    async open(request: MeshOpenRequest): Promise<{ unit: { id: string }; lease: string }> {
      const id = `room:${request.scope.dir}`;
      if (!rooms.has(request.scope.dir)) {
        rooms.set(request.scope.dir, new AgentMeshRoom());
      }
      return { unit: { id }, lease: `lease-${this.pid}` };
    }
    async attach(unit: string): Promise<MeshTunnel> {
      const room = rooms.get(unit.slice('room:'.length));
      if (!room) {
        throw new Error('room not found');
      }
      sequence += 1;
      const pair = createPair(this.pid, `c-${this.pid}-${sequence}`);
      await Promise.resolve(room.attach(pair.server, undefined));
      return pair.client;
    }
    async release(lease: string): Promise<void> {
      this.released.push(lease);
    }
    onReconnect(sink: () => void): () => void {
      this.reconnect.add(sink);
      return () => this.reconnect.delete(sink);
    }
    fireReconnect(): void {
      for (const sink of this.reconnect) {
        sink();
      }
    }
  }
  return {
    clientFor(pid: number): FakeClient {
      const client = new FakeClient(pid);
      clients.add(client);
      return client;
    },
    reconnectAll(): void {
      for (const client of clients) {
        client.fireReconnect();
      }
    },
  };
}

// info 等待条件成立
async function waitFor(predicate: () => boolean, timeoutMs = 1_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error('waitFor timeout');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

// info 构造实例 mesh
function makeMesh(
  pid: number,
  client: MeshDaemonClient,
  deliverLocal: (message: MeshLocalDelivery) => Promise<IrcDeliveryReceipt>,
  overrides?: Partial<AgentMeshOptions>,
): AgentMesh {
  return new AgentMesh({
    projectDir: '/proj',
    client,
    pid,
    source: { mainAgentId: () => 'main', state: emptyState },
    deliverLocal,
    onError: () => undefined,
    ...overrides,
  });
}

// info 记录投递并回执
function recordingDeliver(): { calls: MeshLocalDelivery[]; deliver: (m: MeshLocalDelivery) => Promise<IrcDeliveryReceipt> } {
  const calls: MeshLocalDelivery[] = [];
  return {
    calls,
    deliver: async (message) => {
      calls.push(message);
      return { to: message.to, outcome: 'injected' };
    },
  };
}

describe('AgentMesh', () => {
  it('握手：同项目实例互相进入名单', async () => {
    const daemon = createDaemon();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
    const b = makeMesh(1002, daemon.clientFor(1002), recordingDeliver().deliver);
    await a.start();
    await b.start();
    await waitFor(() => a.peers().length === 1 && b.peers().length === 1);
    expect(a.peer(1002)?.pid).toBe(1002);
    expect(b.peer(1001)?.pid).toBe(1001);
    a.stop();
    b.stop();
  });

  it('路由：向远端主代理发送并等待回执', async () => {
    const daemon = createDaemon();
    const received = recordingDeliver();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
    const b = makeMesh(1002, daemon.clientFor(1002), received.deliver);
    await a.start();
    await b.start();
    await waitFor(() => a.peers().length === 1);

    const receipt = await a.send({ pid: 1002 }, 'main', 'hello');
    expect(receipt).toEqual({ to: '1002', outcome: 'injected' });
    expect(received.calls).toEqual([{ from: '1001', to: 'main', body: 'hello' }]);
    a.stop();
    b.stop();
  });

  it('路由：主代理 id 因实例而异时仍送达并以 pid 归属', async () => {
    const daemon = createDaemon();
    const received = recordingDeliver();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver, {
      source: { mainAgentId: () => 'thread-a', state: emptyState },
    });
    const b = makeMesh(1002, daemon.clientFor(1002), received.deliver, {
      source: { mainAgentId: () => 'thread-b', state: emptyState },
    });
    await a.start();
    await b.start();
    await waitFor(() => a.peers().length === 1);

    const receipt = await a.send({ pid: 1002 }, 'thread-a', 'hello');
    expect(receipt).toEqual({ to: '1002', outcome: 'injected' });
    expect(received.calls).toEqual([{ from: '1001', to: 'thread-b', body: 'hello' }]);
    a.stop();
    b.stop();
  });

  it('路由：<pid>/<id> 直达子代理，非主代理发送方带 pid/id 前缀', async () => {
    const daemon = createDaemon();
    const received = recordingDeliver();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
    const b = makeMesh(1002, daemon.clientFor(1002), received.deliver);
    await a.start();
    await b.start();
    await waitFor(() => a.peers().length === 1);

    const receipt = await a.send({ pid: 1002, id: 'sub-1' }, 'sub-x', 'reply');
    expect(receipt.outcome).toBe('injected');
    expect(received.calls[0]).toEqual({ from: '1001/sub-x', to: 'sub-1', body: 'reply' });
    a.stop();
    b.stop();
  });

  it('路由：未知实例与自身实例返回失败', async () => {
    const daemon = createDaemon();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
    await a.start();
    expect((await a.send({ pid: 9999 }, 'main', 'x')).outcome).toBe('failed');
    expect((await a.send({ pid: 1001 }, 'main', 'x')).outcome).toBe('failed');
    a.stop();
  });

  it('回执超时后返回失败', async () => {
    const daemon = createDaemon();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver, { receiptTimeoutMs: 20 });
    const b = makeMesh(
      1002,
      daemon.clientFor(1002),
      () => new Promise<IrcDeliveryReceipt>(() => undefined),
    );
    await a.start();
    await b.start();
    await waitFor(() => a.peers().length === 1);
    const receipt = await a.send({ pid: 1002 }, 'main', 'stuck');
    expect(receipt.outcome).toBe('failed');
    expect(receipt.error).toContain('超时');
    a.stop();
    b.stop();
  });

  it('实例隔离：不同项目 room 互不可见', async () => {
    const daemon = createDaemon();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
    const c = makeMesh(2001, daemon.clientFor(2001), recordingDeliver().deliver, { projectDir: '/other' });
    await a.start();
    await c.start();
    await waitFor(() => c.isConnected());
    expect(a.peers()).toEqual([]);
    expect((await a.send({ pid: 2001 }, 'main', 'x')).outcome).toBe('failed');
    a.stop();
    c.stop();
  });

  it('唤醒预算：同一来源超出窗口上限后拒绝', async () => {
    const daemon = createDaemon();
    const received = recordingDeliver();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
    const b = makeMesh(1002, daemon.clientFor(1002), received.deliver, { wakeBudget: 1 });
    await a.start();
    await b.start();
    await waitFor(() => a.peers().length === 1);

    expect((await a.send({ pid: 1002 }, 'main', 'first')).outcome).toBe('injected');
    const second = await a.send({ pid: 1002 }, 'main', 'second');
    expect(second.outcome).toBe('failed');
    expect(second.error).toContain('已拒绝');
    a.stop();
    b.stop();
  });

  it('协议版本不匹配时不连接，发送失败且不影响本地总线', async () => {
    const daemon = createDaemon({ caps: { agents: 1 } });
    const local = recordingDeliver();
    const a = makeMesh(1001, daemon.clientFor(1001), local.deliver);
    expect(await a.start()).toBe(false);
    expect(a.isConnected()).toBe(false);
    expect(a.routeRemote({ to: '1002/x', from: 'main', body: 'x' })).toBeUndefined();
    expect(local.calls).toEqual([]);
    a.stop();
  });

  it('routeRemote：仅已知远端返回承诺，本地/自身/未知返回 undefined', async () => {
    const daemon = createDaemon();
    const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
    const b = makeMesh(1002, daemon.clientFor(1002), recordingDeliver().deliver);
    await a.start();
    await b.start();
    await waitFor(() => a.peers().length === 1);

    expect(a.routeRemote({ to: 'main', from: 'x', body: 'x' })).toBeUndefined();
    expect(a.routeRemote({ to: '1001', from: 'x', body: 'x' })).toBeUndefined();
    expect(a.routeRemote({ to: '9999', from: 'x', body: 'x' })).toBeUndefined();
    const remote = a.routeRemote({ to: '1002/main', from: 'x', body: 'x' });
    expect(remote).toBeInstanceOf(Promise);
    expect((await remote)?.outcome).toBe('injected');
    a.stop();
  });

  it('跨实例产物读取：按远端 peer 的 artifactsDir 读 sidecar', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesh-output-'));
    try {
      await writeSidecar(dir, 'sub-1', { md: '# 结果', json: { ok: true } });
      const daemon = createDaemon();
      const a = makeMesh(1001, daemon.clientFor(1001), recordingDeliver().deliver);
      const b = makeMesh(1002, daemon.clientFor(1002), recordingDeliver().deliver, {
        source: {
          mainAgentId: () => 'main',
          state: () => ({
            sessionFile: '/s/root.jsonl',
            status: 'running',
            agents: [{ id: 'sub-1', status: 'idle', sessionFile: '/s/sub-1.md', artifactsDir: dir }],
          }),
        },
      });
      await a.start();
      await b.start();
      await waitFor(() => a.peers().length === 1);

      const output = await a.readPeerOutput(1002, 'sub-1');
      expect(output?.md).toBe('# 结果');
      expect(output?.json).toEqual({ ok: true });
      expect(await a.readPeerOutput(1002, 'ghost')).toBeUndefined();
      a.stop();
      b.stop();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('重连：守护进程重连后重新加入名单', async () => {
    const daemon = createDaemon();
    const client = daemon.clientFor(1001);
    const a = makeMesh(1001, client, recordingDeliver().deliver);
    await a.start();
    expect(a.isConnected()).toBe(true);
    daemon.reconnectAll();
    await waitFor(() => a.isConnected());
    expect(a.isConnected()).toBe(true);
    a.stop();
  });

  it('stop 后释放租约且发送失败', async () => {
    const daemon = createDaemon();
    const client = daemon.clientFor(1001);
    const a = makeMesh(1001, client, recordingDeliver().deliver);
    await a.start();
    a.stop();
    expect(a.isConnected()).toBe(false);
    expect((await a.send({ pid: 1002 }, 'main', 'x')).outcome).toBe('failed');
    await waitFor(() => client.released.length === 1);
    expect(client.released).toEqual(['lease-1001']);
  });
});
