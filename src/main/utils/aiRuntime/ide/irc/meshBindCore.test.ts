import type { ModuleTunnel, ModuleUnit } from '../services/daemon/unified/module';
import { IrcBridgeCore, type IrcBridgeHost, type IrcQueuedRecord } from './ircBridgeCore';
import { IrcBus } from './ircBusCore';
import { bindAgentMesh } from './meshBindCore';
import { AgentMesh } from './meshCore';
import type { MeshDaemonClient, MeshOpenRequest, MeshTunnel } from './meshCore';
import { AgentMeshRoom } from './meshAgentsModuleCore';
import type { MeshState } from './meshProtocolCore';

// info 空状态
function emptyState(): MeshState {
  return { sessionFile: '/s/root.jsonl', status: 'running', agents: [] };
}

// info 建立一对连通的隧道
function createPair(pid: number, connectionId: string): { client: MeshTunnel; server: ModuleTunnel } {
  // info 双端接收/关闭回调
  let toClient: ((chunk: Uint8Array) => void) | undefined;
  let toServer: ((chunk: Uint8Array) => void) | undefined;
  let closeClient: ((reason: string | null) => void) | undefined;
  let closeServer: (() => void) | undefined;
  let closed = false;
  const bytes = (data: string | Uint8Array): Uint8Array =>
    typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  const closeBoth = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    closeClient?.(null);
    closeServer?.();
  };
  return {
    client: {
      send: (data) => {
        if (closed) {
          return false;
        }
        toServer?.(bytes(data));
        return true;
      },
      start: (onData, onClose) => {
        toClient = onData;
        closeClient = onClose;
      },
      close: closeBoth,
    },
    server: {
      client: { connectionId, pid, build: 'test' },
      send: (data) => {
        if (closed) {
          return false;
        }
        toClient?.(bytes(data));
        return true;
      },
      drained: async () => undefined,
      start: (onData, onClose) => {
        toServer = onData;
        closeServer = onClose;
      },
      close: closeBoth,
    },
  };
}

// info 测试守护进程
function createDaemon() {
  const rooms = new Map<string, ModuleUnit>();
  let sequence = 0;
  class Client implements MeshDaemonClient {
    readonly welcome = { caps: { agents: 2 } };
    constructor(private readonly pid: number) {}
    async open(request: MeshOpenRequest): Promise<{ unit: { id: string }; lease: string }> {
      const id = `room:${request.scope.dir}`;
      if (!rooms.has(id)) {
        rooms.set(id, new AgentMeshRoom());
      }
      return { unit: { id }, lease: `lease-${this.pid}` };
    }
    async attach(unit: string): Promise<MeshTunnel> {
      const room = rooms.get(unit);
      if (!room) {
        throw new Error('room not found');
      }
      sequence += 1;
      const pair = createPair(this.pid, `c-${this.pid}-${sequence}`);
      await Promise.resolve(room.attach(pair.server, undefined));
      return pair.client;
    }
    async release(): Promise<void> {
      return undefined;
    }
    onReconnect(): () => void {
      return () => undefined;
    }
  }
  return (pid: number): MeshDaemonClient => new Client(pid);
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

describe('bindAgentMesh', () => {
  it('远端地址经总线走 mesh，本地地址保持单实例投递', async () => {
    const daemon = createDaemon();
    const busA = new IrcBus();
    const local: string[] = [];
    busA.setDeliveryTarget({
      resolve: (id) => (id === 'local' ? { deliverable: true } : undefined),
      deliver: async (id, message) => {
        local.push(`${id}:${message.body}`);
        return 'injected';
      },
    });
    const a = bindAgentMesh({
      projectDir: '/proj',
      client: daemon(1001),
      source: { mainAgentId: () => 'main', state: emptyState },
      bus: busA,
      pid: 1001,
    });

    const busB = new IrcBus();
    busB.setDeliveryTarget({ resolve: () => ({ deliverable: true }), deliver: async () => 'injected' });
    const b = bindAgentMesh({
      projectDir: '/proj',
      client: daemon(1002),
      source: { mainAgentId: () => 'main', state: emptyState },
      bus: busB,
      pid: 1002,
    });
    await waitFor(() => a.mesh.peers().length === 1);

    expect((await busA.send({ from: 'main', to: '1002/sub-1', body: 'remote' })).outcome).toBe('injected');
    expect(local).toEqual([]);
    expect((await busA.send({ from: 'main', to: 'local', body: 'local' })).outcome).toBe('injected');
    expect(local).toEqual(['local:local']);

    a.dispose();
    b.dispose();
  });

  it('远端来件经本地总线进入 IrcBridgeCore（空闲唤醒新轮）', async () => {
    const daemon = createDaemon();
    const busA = new IrcBus();
    busA.setDeliveryTarget({ resolve: () => undefined, deliver: async () => 'injected' });
    const a = bindAgentMesh({
      projectDir: '/proj',
      client: daemon(1001),
      source: { mainAgentId: () => 'main', state: emptyState },
      bus: busA,
      pid: 1001,
    });

    const woken: string[] = [];
    const host: IrcBridgeHost = {
      isDisposed: () => false,
      isStreaming: () => false,
      planModeEnabled: () => false,
      steer: (record: IrcQueuedRecord) => woken.push(`steer:${record.body}`),
      appendMessage: (record: IrcQueuedRecord) => woken.push(`append:${record.body}`),
      wakeForIrc: (records: IrcQueuedRecord[]) => woken.push(...records.map((record) => `wake:${record.body}`)),
      relay: () => undefined,
    };
    const bridge = new IrcBridgeCore(host);
    const busB = new IrcBus();
    busB.setDeliveryTarget({
      resolve: () => ({ deliverable: true }),
      deliver: (id, message) =>
        bridge.deliver({ id: message.id, from: message.from, to: message.to, body: message.body, ts: message.ts }),
    });
    const b = bindAgentMesh({
      projectDir: '/proj',
      client: daemon(1002),
      source: { mainAgentId: () => 'main', state: emptyState },
      bus: busB,
      pid: 1002,
    });
    await waitFor(() => a.mesh.peers().length === 1);

    const receipt = await busA.send({ from: 'main', to: '1002/main', body: 'wake up' });
    expect(receipt.outcome).toBe('woken');
    expect(woken).toEqual(['wake:wake up']);

    a.dispose();
    b.dispose();
  });

  it('dispose 解除路由后回到纯本地总线', async () => {
    const daemon = createDaemon();
    const bus = new IrcBus();
    bus.setDeliveryTarget({
      resolve: (id) => (id === 'local' ? { deliverable: true } : undefined),
      deliver: async () => 'injected',
    });
    const binding = bindAgentMesh({
      projectDir: '/proj',
      client: daemon(1001),
      source: { mainAgentId: () => 'main', state: emptyState },
      bus,
      pid: 1001,
    });
    await waitFor(() => binding.mesh.isConnected());
    binding.dispose();
    expect(binding.mesh).toBeInstanceOf(AgentMesh);
    expect(binding.mesh.isConnected()).toBe(false);
    expect((await bus.send({ from: 'main', to: '1002/x', body: 'x' })).outcome).toBe('failed');
    expect((await bus.send({ from: 'main', to: 'local', body: 'x' })).outcome).toBe('injected');
  });
});



